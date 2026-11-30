// MIT License. Copyright (c) 2026 Yappers contributors.
//
// The Events update engine. One Yapp instance is one event. Every update is an operation, never
// a snapshot, and every field is last-writer-wins on a total order that every peer computes the
// same way, so peers that receive the operations in any order, twice, or long after (a late
// joiner replays them all) converge on the same event and the same RSVP lists.
//
// - The organizer is the person who sent the Yapp into the chat (`webxdc.yappers.deployer`, the
//   host-verified deployer address). Only the organizer's `create`, `edit` and `cancel` count. A
//   standard webxdc host has no deployer; there the sender of the earliest `create` organizes.
// - Each member's RSVP is theirs alone: only an `rsvp` the host verified as theirs changes it.
// - Order: `at` (the author's clock), then the operation id. An author's clock only orders that
//   author's own writes: nobody can push an older or newer value over someone else's.
// - The start time is stored as Unix milliseconds (UTC); the organizer's time zone is kept only
//   to say "organizer's time" when it differs from the reader's.
// The DOM lives in app.js; this file is also what the Node tests drive.

export const VERSION = 1;
export const RSVP = ["going", "maybe", "no"];
export const MAX_TITLE = 120;
export const MAX_PLACE = 120;
export const MAX_DESCRIPTION = 2000;
export const MAX_NAME = 80;
const MAX_ID = 128;
const MAX_TZ = 64;
const EDIT_FIELDS = ["title", "startsAt", "timeZone", "place", "description"];

function text(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function finiteTime(value) {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value) && value > 0
    ? value
    : null;
}

// The order of one author's writes: the author's `at`, then the operation id, a total order every
// peer computes the same way. The host's verified `update.yappers.sequence` is per sending
// *device* (two devices of one account each count their own), so it cannot order one account's
// writes from two devices; mixing it with the clock would not be a total order and peers could
// disagree. An author's clock only ever orders that author's own answer or edits.
function stamp(payload) {
  const at = typeof payload.at === "number" && Number.isFinite(payload.at) ? payload.at : 0;
  const op = text(payload.op, MAX_ID);
  return op ? { at, op } : null;
}

/** Whether stamp `left` comes after `right` in the one order every peer uses. */
export function later(left, right) {
  if (!right) return true;
  if (left.at !== right.at) return left.at > right.at;
  return left.op > right.op;
}

/** The newest `at` this author already wrote in any operation, or null before their first one. */
function newestOwnAt(state, addr) {
  let newest = null;
  if (!state) return newest;
  for (const write of [...(state.creates ?? []), ...(state.edits ?? []), ...(state.cancels ?? [])]) {
    if (write.by === addr && (newest === null || write.stamp.at > newest)) newest = write.stamp.at;
  }
  const rsvp = state.rsvps?.[addr];
  if (rsvp && (newest === null || rsvp.stamp.at > newest)) newest = rsvp.stamp.at;
  return newest;
}

/** The author's next `at`: their clock, but never behind their own newest write. */
export function authorAt(state, addr, now = Date.now()) {
  const newest = newestOwnAt(state, addr);
  const wall = typeof now === "number" && Number.isFinite(now) ? now : Date.now();
  return newest === null ? wall : Math.max(wall, newest + 1);
}

/** With a known deployer, only the deployer organizes: anyone else's organizer writes are not even kept. */
function mayOrganize(state, addr) {
  return !state.deployer || state.deployer === addr;
}

// The host-verified sender when a Yappers host delivered the update, else the standard webxdc
// fallback the sender wrote into the payload. A Yappers host always has a deployer, and there a
// claimed address is never a sender. A claimed name is only shown beside the address.
export function updateSender(update, requireVerified = false) {
  const verified = update?.yappers?.sender?.addr;
  const payload = update?.payload ?? {};
  return {
    addr: typeof verified === "string" && verified ? verified
      : requireVerified ? "" : text(payload.by, MAX_ID),
    name: text(payload.byName, MAX_NAME),
  };
}

export function displayName(name, addr) {
  const short = typeof addr === "string" ? addr.slice(0, 8) : "";
  if (name && short) return `${name} (${short})`;
  return name || short;
}

/** `deployer`: the host-verified address of whoever sent the Yapp, or null in a standard host. */
export function initialState(deployer = null) {
  return {
    deployer: typeof deployer === "string" && deployer ? deployer : null,
    creates: [],
    edits: [],
    cancels: [],
    fields: {},
    rsvps: {},
  };
}

/** The earliest create by (at, op), whatever order the creates arrived in. */
function earliestCreate(state) {
  let first = null;
  for (const create of state.creates) {
    if (!first || later(first.stamp, create.stamp)) first = create;
  }
  return first;
}

/** The organizer: the deployer, else the sender of the earliest create. */
export function organizer(state) {
  if (state.deployer) return state.deployer;
  const first = earliestCreate(state);
  return first ? first.by : null;
}

/** The event's stable id in the .ics file: the earliest create's operation id. */
export function eventUid(state) {
  return earliestCreate(state)?.stamp.op ?? "event";
}

function setField(state, name, value, by, at) {
  const held = state.fields[name];
  if (!held || later(at, held.stamp)) state.fields[name] = { value, by, stamp: at };
}

function fieldsOf(payload) {
  const fields = {};
  if (payload.title !== undefined) {
    const title = text(payload.title, MAX_TITLE);
    if (title) fields.title = title;
  }
  if (payload.startsAt !== undefined) {
    const startsAt = finiteTime(payload.startsAt);
    if (startsAt !== null) fields.startsAt = startsAt;
  }
  if (payload.timeZone !== undefined) fields.timeZone = text(payload.timeZone, MAX_TZ);
  if (payload.place !== undefined) fields.place = text(payload.place, MAX_PLACE);
  if (payload.description !== undefined) fields.description = text(payload.description, MAX_DESCRIPTION);
  return fields;
}

export function reduce(state, update) {
  const payload = update?.payload ?? update;
  if (!payload || payload.v !== VERSION) return state;
  const sender = updateSender(update, Boolean(state.deployer));
  const at = stamp(payload);
  if (!sender.addr || !at) return state;
  switch (payload.kind) {
    case "create": {
      const fields = fieldsOf(payload);
      if (!fields.title || fields.startsAt === undefined || !mayOrganize(state, sender.addr)) return state;
      // Every create is kept (a standard host picks its organizer from them); only the
      // organizer's write the fields.
      if (!state.creates.some((create) => create.by === sender.addr && create.stamp.op === at.op)) {
        state.creates.push({ by: sender.addr, name: sender.name, stamp: at, fields });
      }
      // A create is the organizer's first edit; later ones are ordered against edits.
      rebuildOrganizerFields(state, sender.addr, fields, at);
      return state;
    }
    case "edit": {
      const fields = fieldsOf(payload);
      if (Object.keys(fields).length === 0 || !mayOrganize(state, sender.addr)) return state;
      if (!state.edits.some((edit) => edit.by === sender.addr && edit.stamp.op === at.op)) {
        state.edits.push({ by: sender.addr, name: sender.name, stamp: at, fields });
      }
      rebuildOrganizerFields(state, sender.addr, fields, at);
      return state;
    }
    case "cancel": {
      if (!mayOrganize(state, sender.addr)) return state;
      const cancelled = payload.cancelled !== false;
      if (!state.cancels.some((cancel) => cancel.by === sender.addr && cancel.stamp.op === at.op)) {
        state.cancels.push({ by: sender.addr, stamp: at, cancelled });
      }
      return state;
    }
    case "rsvp": {
      if (!RSVP.includes(payload.status)) return state;
      const held = state.rsvps[sender.addr];
      if (!held || later(at, held.stamp)) {
        state.rsvps[sender.addr] = { status: payload.status, name: sender.name, stamp: at };
      }
      return state;
    }
    default:
      return state;
  }
}

// The organizer may only be known after a later create arrives (a standard host): every write is
// kept with its author, and the fields are the organizer's newest. With a deployer this is the
// same as applying only the deployer's writes as they come.
function rebuildOrganizerFields(state, by, fields, at) {
  const owner = organizer(state);
  if (state.deployer) {
    if (by !== owner) return;
    for (const [name, value] of Object.entries(fields)) setField(state, name, value, by, at);
    return;
  }
  state.fields = {};
  const writes = [...state.creates, ...state.edits].filter((write) => write.by === owner);
  for (const write of writes) {
    for (const [name, value] of Object.entries(write.fields)) setField(state, name, value, write.by, write.stamp);
  }
}

/** Whether the organizer's newest cancel or restore says the event is cancelled. */
function isCancelled(state) {
  const owner = organizer(state);
  let newest = null;
  for (const cancel of state.cancels) {
    if (cancel.by === owner && (!newest || later(cancel.stamp, newest.stamp))) newest = cancel;
  }
  return Boolean(newest?.cancelled);
}

/** What the screen shows: the event (or null before it is created), the RSVP lists and counts. */
export function eventView(state, selfAddr = "") {
  const owner = organizer(state);
  const field = (name, fallback) => state.fields[name]?.value ?? fallback;
  const title = field("title", "");
  const startsAt = field("startsAt", null);
  const event = owner && title && startsAt !== null
    ? {
        organizer: owner,
        title,
        startsAt,
        timeZone: field("timeZone", ""),
        place: field("place", ""),
        description: field("description", ""),
        cancelled: isCancelled(state),
      }
    : null;
  const lists = { going: [], maybe: [], no: [] };
  for (const [addr, rsvp] of Object.entries(state.rsvps)) {
    lists[rsvp.status].push({ addr, name: rsvp.name });
  }
  for (const list of Object.values(lists)) {
    list.sort((left, right) => (left.name === right.name ? (left.addr < right.addr ? -1 : 1) : left.name < right.name ? -1 : 1));
  }
  return {
    event,
    lists,
    counts: { going: lists.going.length, maybe: lists.maybe.length, no: lists.no.length },
    mine: state.rsvps[selfAddr]?.status ?? null,
    isOrganizer: Boolean(owner) && owner === selfAddr,
  };
}

export function newOpId(identity, now) {
  const random =
    globalThis.crypto?.randomUUID?.() ??
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  return `${identity.addr.slice(0, 16)}-${now}-${random}`;
}

// `state` (optional) may sit before or after `now`, so callers can keep an author's clock ahead
// of their own writes; the numeric third argument stays the explicit `now` the tests drive.
function writeContext(stateOrNow, maybeNow) {
  if (stateOrNow && typeof stateOrNow === "object") {
    return { state: stateOrNow, now: typeof maybeNow === "number" ? maybeNow : Date.now() };
  }
  if (maybeNow && typeof maybeNow === "object") {
    return { state: maybeNow, now: typeof stateOrNow === "number" ? stateOrNow : Date.now() };
  }
  return { state: null, now: typeof stateOrNow === "number" ? stateOrNow : Date.now() };
}

function base(kind, identity, now, state) {
  return {
    v: VERSION,
    kind,
    by: identity.addr,
    byName: text(identity.name, MAX_NAME),
    at: authorAt(state, identity.addr, now),
    op: newOpId(identity, now),
  };
}

export function createEvent(fields, identity, stateOrNow = Date.now(), maybeNow) {
  const { state, now } = writeContext(stateOrNow, maybeNow);
  return { ...base("create", identity, now, state), ...fieldsOf(fields) };
}

export function createEdit(fields, identity, stateOrNow = Date.now(), maybeNow) {
  const { state, now } = writeContext(stateOrNow, maybeNow);
  const update = { ...base("edit", identity, now, state) };
  for (const name of EDIT_FIELDS) if (fields[name] !== undefined) update[name] = fields[name];
  return update;
}

export function createCancel(cancelled, identity, stateOrNow = Date.now(), maybeNow) {
  const { state, now } = writeContext(stateOrNow, maybeNow);
  return { ...base("cancel", identity, now, state), cancelled: Boolean(cancelled) };
}

export function createRsvp(status, identity, stateOrNow = Date.now(), maybeNow) {
  const { state, now } = writeContext(stateOrNow, maybeNow);
  return { ...base("rsvp", identity, now, state), status };
}

/**
 * The card's summary line: "Sat 17:00 · Moda · 12 going", in the writer's language and time zone;
 * a cancelled event says so first.
 */
export function summaryText(view, copy, locale, timeZone) {
  if (!view.event) return "";
  const when = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(view.event.startsAt));
  const parts = [when];
  if (view.event.place) parts.push(view.event.place);
  parts.push(copy.goingCount(view.counts.going));
  const line = parts.join(" · ");
  return view.event.cancelled ? `${copy.cancelledShort} · ${line}` : line;
}

function icsText(value) {
  return String(value)
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    // A lone CR is a line break above; every other C0 control and DEL cannot appear in text.
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/[,;]/g, (match) => `\\${match}`);
}

function icsTime(ms) {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** RFC 5545 lines folded at 75 octets. */
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let current = "";
  let size = 0;
  for (const character of line) {
    const width = new TextEncoder().encode(character).length;
    if (size + width > (out.length === 0 ? 75 : 74)) {
      out.push(current);
      current = "";
      size = 0;
    }
    current += character;
    size += width;
  }
  out.push(current);
  return out.join("\r\n ");
}

/** The event as an iCalendar file (UTC times, one hour long by default). */
export function toIcs(view, uid, now = Date.now(), durationMs = 60 * 60 * 1000) {
  if (!view.event) return "";
  const event = view.event;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Yappers//Events Yapp//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${icsText(uid)}@events.yapp`,
    `DTSTAMP:${icsTime(now)}`,
    `DTSTART:${icsTime(event.startsAt)}`,
    `DTEND:${icsTime(event.startsAt + durationMs)}`,
    `SUMMARY:${icsText(event.title)}`,
    ...(event.place ? [`LOCATION:${icsText(event.place)}`] : []),
    ...(event.description ? [`DESCRIPTION:${icsText(event.description)}`] : []),
    `STATUS:${event.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

/** The reminder's id in `webxdc.notifications`: one per event, so a new time replaces it. */
export const REMINDER_ID = "event-start";
/** How long before the start the reminder fires. */
export const REMINDER_LEAD_MS = 60 * 60 * 1000;

/**
 * When the reminder fires: an hour before the start, or at the start when that is already past.
 * `null` when there is nothing to remind of (no event, cancelled, already started) or it is
 * further ahead than the host allows (one year).
 */
export function reminderAt(view, now = Date.now()) {
  if (!view.event || view.event.cancelled || view.event.startsAt <= now) return null;
  const at = Math.max(view.event.startsAt - REMINDER_LEAD_MS, now + 1000);
  return at - now > 365 * 24 * 60 * 60 * 1000 ? null : at;
}

/** A `datetime-local` value in the reader's time zone, as UTC milliseconds; null if invalid. */
export function localInputToUtc(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** UTC milliseconds as a `datetime-local` value in the reader's time zone. */
export function utcToLocalInput(ms) {
  const date = new Date(ms);
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
