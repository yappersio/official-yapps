// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Meet time planner. The sender sets a title, a date range and a daily hours
// window when sending (setup fields, ADR 0069). Members mark the half hours
// they are free; every mark is an absolute instant (a 30-minute unit counted
// from the epoch), so what a mark means never depends on a time zone or on
// the window. Each member's latest mark replaces their earlier ones: the
// newest by (clock, author sequence, device) wins, the same on every peer in
// any arrival order.
//
// The window is in the sender's time. The sender's page publishes its offset
// (and the start date, when the sender left it empty) once, as the deployer's
// `range` update, with the offset of each day so a window that crosses a
// daylight saving change keeps its wall-clock hours; until then every viewer
// plans in their own offset, and the marks stay right either way.

import { newestPerKey } from "./checkpoint.js";
export const VERSION = 1;
const MAX_DAYS_FOR_RANGES = 31;
export const UNIT_MS = 30 * 60_000;
export const MAX_DAYS = 31;
/// One range per hour of a 31-day grid: alternate half hours, the most ranges a
/// grid can make, still fit one update (about 12 kB).
export const MAX_RANGES = MAX_DAYS_FOR_RANGES * 24;
export const MAX_NAME = 40;
export const MAX_TITLE = 80;
export const DEFAULT_DAYS = 7;

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function cleanText(value, max) {
  return stringOrEmpty(value).replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, "").trim().slice(0, max);
}

export function updateSender(update) {
  const verified = update?.yappers?.sender?.addr;
  return typeof verified === "string" ? verified : "";
}

function sequenceOf(update) {
  const sequence = update?.yappers?.sequence;
  return typeof sequence === "number" && Number.isFinite(sequence) ? sequence : 0;
}

function deviceOf(update) {
  return stringOrEmpty(update?.yappers?.sender?.device);
}

// Dates ------------------------------------------------------------------------

/// "YYYY-MM-DD" to [y, m, d] when it is a real calendar date, else null.
export function parseIsoDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(stringOrEmpty(text).trim());
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return [year, month, day];
}

export function formatIso(ms) {
  const date = new Date(ms);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function dayNumber(ymd) {
  return Date.UTC(ymd[0], ymd[1] - 1, ymd[2]) / 86_400_000;
}

/// The planner's days from the sender's `end` text: a date counts up to and
/// including it, a number is a number of days; anything else is a week.
export function daysFor(start, endText) {
  const text = stringOrEmpty(endText).trim();
  const startYmd = parseIsoDate(start);
  const endYmd = parseIsoDate(text);
  if (startYmd && endYmd) {
    const days = dayNumber(endYmd) - dayNumber(startYmd) + 1;
    return Math.max(1, Math.min(MAX_DAYS, days));
  }
  if (/^\d{1,3}$/.test(text)) return Math.max(1, Math.min(MAX_DAYS, Number(text)));
  return DEFAULT_DAYS;
}

function hourIn(value, low, high, fallback) {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return Number.isInteger(number) && number >= low && number <= high ? number : fallback;
}

/// The planner the sender set up, or null when it has no title.
export function plannerFromSetup(values) {
  if (!values || typeof values !== "object") return null;
  const title = cleanText(values.title, MAX_TITLE);
  if (!title) return null;
  const from = hourIn(values.from_hour, 0, 23, 9);
  let to = hourIn(values.to_hour, 1, 24, 21);
  if (to <= from) to = Math.min(24, from + 1);
  const start = parseIsoDate(values.start) ? stringOrEmpty(values.start).trim() : "";
  return {
    title,
    start,
    endText: stringOrEmpty(values.end).trim().slice(0, 16),
    fromHour: from,
    toHour: to,
    slotMinutes: values.slot === "m30" ? 30 : 60,
  };
}

// State ------------------------------------------------------------------------

export function initialState() {
  return { planner: null, setupSequence: null, range: null, rangeSequence: null, marks: new Map() };
}

/// Across a member's devices the newest clock wins, then the device id.
function newerAcross(left, right) {
  if (left.at !== right.at) return left.at > right.at;
  return left.device > right.device;
}

function validOffset(value) {
  return Number.isInteger(value) && value >= -14 * 60 && value <= 14 * 60 && value % 30 === 0;
}

/// Clean, sorted, merged [start, end] unit ranges (inclusive), at most MAX_RANGES.
export function cleanRanges(value) {
  if (!Array.isArray(value)) return [];
  const pairs = [];
  for (let index = 0; index + 1 < value.length && pairs.length < MAX_RANGES * 2; index += 2) {
    const [a, b] = [value[index], value[index + 1]];
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < a || b > 1e9) continue;
    if (b - a >= MAX_DAYS * 48) continue;
    pairs.push([a, b]);
  }
  pairs.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const merged = [];
  for (const [a, b] of pairs) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged.slice(0, MAX_RANGES);
}

export function reduce(state, update, deployer) {
  const payload = update?.payload ?? update;
  if (!payload || typeof payload !== "object") return state;
  const sender = updateSender(update);

  if (payload.yappersSetup !== undefined) {
    if (!deployer || sender !== deployer) return state;
    const sequence = sequenceOf(update);
    if (state.setupSequence !== null && state.setupSequence <= sequence) return state;
    const planner = plannerFromSetup(payload.yappersSetup);
    if (!planner) return state;
    return { ...state, planner, setupSequence: sequence };
  }
  if (payload.v !== VERSION || !sender) return state;

  if (payload.kind === "range") {
    if (!deployer || sender !== deployer) return state;
    const sequence = sequenceOf(update);
    if (state.rangeSequence !== null && state.rangeSequence <= sequence) return state;
    const offset = payload.off;
    if (!validOffset(offset)) return state;
    const start = parseIsoDate(payload.start) ? payload.start : "";
    const offs =
      Array.isArray(payload.offs) && payload.offs.length <= MAX_DAYS && payload.offs.every(validOffset)
        ? payload.offs.slice()
        : [];
    return { ...state, range: { start, off: offset, offs }, rangeSequence: sequence };
  }

  if (payload.kind === "mark") {
    // One device's marks follow its author sequence, whatever its clock says;
    // across a member's devices the newest clock wins. Both depend only on the
    // set of marks, so arrival order never matters.
    const mark = {
      at: typeof payload.at === "number" && Number.isFinite(payload.at) ? payload.at : 0,
      sequence: sequenceOf(update),
      device: deviceOf(update),
      ranges: cleanRanges(payload.r),
      name: cleanText(payload.n, MAX_NAME),
    };
    let held = state.marks.get(sender);
    if (!held) {
      held = { ranges: [], name: "", devices: new Map() };
      // The map is the engine's own; changing an entry keeps a long replay linear.
      state.marks.set(sender, held);
    }
    const before = held.devices.get(mark.device);
    if (before && before.sequence >= mark.sequence) return state;
    held.devices.set(mark.device, mark);
    let current = null;
    for (const candidate of held.devices.values()) {
      if (current === null || newerAcross(candidate, current)) current = candidate;
    }
    held.ranges = current.ranges;
    held.name = current.name;
    return { ...state };
  }
  return state;
}

// The grid -------------------------------------------------------------------

/// The days and cells to show. `today` is an ISO date used when the sender left
/// the start empty and has not published one yet; `viewerOffset` (minutes east
/// of UTC) is used until the sender's offset is known.
export function buildGrid(state, { today, viewerOffset }) {
  const planner = state.planner;
  if (!planner) return null;
  const known = state.range !== null;
  const offset = known ? state.range.off : viewerOffset;
  const startText = planner.start || state.range?.start || today;
  const start = parseIsoDate(startText) ?? parseIsoDate(today);
  const days = daysFor(startText, planner.endText);
  const unitsPerCell = planner.slotMinutes / 30;
  const cellsPerDay = Math.floor(((planner.toHour - planner.fromHour) * 60) / planner.slotMinutes);
  const base = Date.UTC(start[0], start[1] - 1, start[2]);
  const grid = [];
  for (let day = 0; day < days; day += 1) {
    const dayMs = base + day * 86_400_000;
    const dayOffset = known ? (state.range.offs[day] ?? offset) : offset;
    const cells = [];
    for (let slot = 0; slot < cellsPerDay; slot += 1) {
      const wall = dayMs + (planner.fromHour * 60 + slot * planner.slotMinutes) * 60_000;
      const startMs = wall - dayOffset * 60_000;
      const first = Math.floor(startMs / UNIT_MS);
      cells.push({ startMs, endMs: startMs + planner.slotMinutes * 60_000, first, units: unitsPerCell });
    }
    grid.push({ iso: formatIso(dayMs), cells });
  }
  return { days: grid, offset, provisional: !known, slotMinutes: planner.slotMinutes };
}

function coverage(ranges) {
  return (unit) => {
    let low = 0;
    let high = ranges.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const [a, b] = ranges[mid];
      if (unit < a) high = mid - 1;
      else if (unit > b) low = mid + 1;
      else return true;
    }
    return false;
  };
}

function covers(has, cell) {
  for (let unit = 0; unit < cell.units; unit += 1) if (!has(cell.first + unit)) return false;
  return true;
}

/// Per cell, how many members are free for all of it, and who.
export function heat(state, grid) {
  const members = [...state.marks.entries()]
    .map(([addr, mark]) => ({ addr, name: mark.name, has: coverage(mark.ranges), ranges: mark.ranges }))
    .filter((member) => member.ranges.length > 0);
  const counts = grid.days.map((day) =>
    day.cells.map((cell) => {
      const who = members.filter((member) => covers(member.has, cell));
      return { count: who.length, who: who.map((member) => member.addr) };
    }),
  );
  return { counts, voters: members.length, names: new Map(members.map((member) => [member.addr, member.name])) };
}

/// Up to `limit` best windows: runs of neighbouring cells with the same count,
/// highest count first, then earliest.
export function bestWindows(grid, heatmap, limit = 3) {
  const windows = [];
  grid.days.forEach((day, dayIndex) => {
    let run = null;
    day.cells.forEach((cell, cellIndex) => {
      const { count, who } = heatmap.counts[dayIndex][cellIndex];
      if (run && run.count === count) {
        run.endMs = cell.endMs;
        run.cells += 1;
        return;
      }
      if (run) windows.push(run);
      run = count > 0 ? { count, startMs: cell.startMs, endMs: cell.endMs, cells: 1, who } : null;
    });
    if (run) windows.push(run);
  });
  return windows
    .sort((a, b) => b.count - a.count || b.cells - a.cells || a.startMs - b.startMs)
    .slice(0, limit);
}

// What a member sends ------------------------------------------------------------

function expand(ranges) {
  const units = new Set();
  for (const [a, b] of ranges) for (let unit = a; unit <= b; unit += 1) units.add(unit);
  return units;
}

function compress(units) {
  const sorted = [...units].sort((a, b) => a - b);
  const ranges = [];
  for (const unit of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && unit === last[1] + 1) last[1] = unit;
    else ranges.push([unit, unit]);
  }
  return ranges.slice(0, MAX_RANGES);
}

export function myRanges(state, self) {
  return state.marks.get(self)?.ranges ?? [];
}

/// `self`'s ranges with `cells` turned on or off.
export function withCells(ranges, cells, on) {
  const units = expand(ranges);
  for (const cell of cells) {
    for (let unit = 0; unit < cell.units; unit += 1) {
      if (on) units.add(cell.first + unit);
      else units.delete(cell.first + unit);
    }
  }
  return compress(units);
}

export function isMine(ranges, cell) {
  return covers(coverage(ranges), cell);
}

export function createMark(ranges, name, now = Date.now()) {
  return { v: VERSION, kind: "mark", r: ranges.flat(), n: cleanText(name, MAX_NAME), at: now };
}

function roundOffset(minutes) {
  const rounded = Math.round(minutes / 30) * 30;
  return Math.max(-14 * 60, Math.min(14 * 60, rounded));
}

/// The deployer's range update: its own offset rounded to a half hour, and the
/// offset of each day of the window when it knows them.
export function createRange(offsetMinutes, startIso, dayOffsetList = []) {
  const offs = dayOffsetList.slice(0, MAX_DAYS).map(roundOffset);
  return {
    v: VERSION,
    kind: "range",
    off: roundOffset(offsetMinutes),
    start: startIso,
    ...(offs.length > 0 ? { offs } : {}),
  };
}

/// The sender's offset on each day of the window, at the window's first hour,
/// from `offsetAt(ms)` (minutes east of UTC at an instant: the page's own zone).
export function dayOffsets(startIso, days, fromHour, offsetAt) {
  const start = parseIsoDate(startIso);
  if (!start) return [];
  const out = [];
  for (let day = 0; day < Math.min(days, MAX_DAYS); day += 1) {
    const wall = Date.UTC(start[0], start[1] - 1, start[2] + day, fromHour);
    let offset = offsetAt(wall);
    offset = offsetAt(wall - offset * 60_000);
    out.push(roundOffset(offset));
  }
  return out;
}

// Display --------------------------------------------------------------------

export function formatOffset(minutes) {
  const sign = minutes < 0 ? "-" : "+";
  const total = Math.abs(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return `UTC${sign}${hours}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
}

/// "HH:MM" of an instant in a zone `offset` minutes east of UTC.
export function clock(ms, offset) {
  const date = new Date(ms + offset * 60_000);
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

// Checkpoints (`checkpoint.js`) --------------------------------------------------------

/// What this account's checkpoint carries: its setup and range (the deployer's, once each) and
/// each device's newest mark, which replaced its earlier ones.
export function checkpointEntries(own) {
  const once = own
    .filter(({ update }) => update.payload?.yappersSetup !== undefined || update.payload?.kind === "range")
    .map((item) => item.entry);
  const marks = newestPerKey(own, ({ payload }) =>
    payload?.v === VERSION && payload.kind === "mark" ? "mark" : null,
  );
  return [...once, ...marks];
}
