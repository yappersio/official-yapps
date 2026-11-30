// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  createCancel,
  createEdit,
  createEvent,
  createRsvp,
  eventView,
  initialState,
  localInputToUtc,
  reduce,
  reminderAt,
  REMINDER_ID,
  REMINDER_LEAD_MS,
  summaryText,
  toIcs,
  utcToLocalInput,
} from "../yapps/events/logic.js";
import { loadApp, nodeText } from "./dom.mjs";
import { applyDeliveries, FakePeer, reverse } from "./host.mjs";

const ada = { addr: "ada", name: "Ada" };
const emre = { addr: "emre", name: "Emre" };
const kenji = { addr: "kenji", name: "Kenji" };
const START = Date.UTC(2026, 11, 5, 14, 0); // Sat 5 Dec 2026, 17:00 in Istanbul
const COPY = { goingCount: (count) => `${count} going`, cancelledShort: "Cancelled" };

function event(at = 1_000, fields = {}) {
  return createEvent({ title: "Board games", startsAt: START, timeZone: "Europe/Istanbul", place: "Moda", ...fields }, ada, at);
}

function shuffled(list, seed) {
  const out = [...list];
  let value = seed;
  for (let index = out.length - 1; index > 0; index -= 1) {
    value = (value * 1103515245 + 12345) % 2147483648;
    const swap = value % (index + 1);
    [out[index], out[swap]] = [out[swap], out[index]];
  }
  return out;
}

test("RSVPs converge whatever the order, duplicates and concurrent changes", () => {
  const deliveries = [
    { payload: event(), from: ada },
    { payload: createRsvp("going", emre, 2_000), from: emre },
    { payload: createRsvp("maybe", kenji, 2_001), from: kenji },
    // Emre changes his mind twice, and two of his devices answer at the same moment.
    { payload: createRsvp("no", emre, 2_005), from: emre },
    { payload: createRsvp("going", emre, 2_009), from: emre },
    { payload: createRsvp("maybe", emre, 2_009), from: emre },
    { payload: createRsvp("going", kenji, 2_003), from: kenji },
    { payload: createRsvp("going", ada, 2_004), from: ada },
  ].map((delivery, index) => ({ ...delivery, index: index + 1 })); // each author's verified sequence
  const expected = eventView(applyDeliveries(reduce, initialState("ada"), deliveries), "emre");
  for (let seed = 1; seed <= 25; seed += 1) {
    const order = shuffled([...deliveries, ...deliveries.slice(0, 3)], seed);
    assert.deepEqual(eventView(applyDeliveries(reduce, initialState("ada"), order), "emre"), expected);
  }
  assert.deepEqual(eventView(applyDeliveries(reduce, initialState("ada"), [...deliveries].reverse()), "emre"), expected);
  const going = expected.lists.going.map((person) => person.addr);
  assert.ok(going.includes("ada") && going.includes("kenji"));
  // Emre's two answers at the same moment settle on the same one everywhere.
  assert.equal(expected.lists.maybe.length + expected.lists.going.length + expected.lists.no.length, 3);
  assert.ok(["going", "maybe"].includes(expected.mine));
});

test("only the organizer creates, edits and cancels; an RSVP is only its sender's", () => {
  const forged = createEdit({ title: "Hijacked", startsAt: START + 1 }, emre, 9_000);
  const forgedCancel = createCancel(true, emre, 9_001);
  // Emre claims to answer for Ada: the host-verified sender is Emre, so it is Emre's answer.
  const claimed = { ...createRsvp("no", ada, 9_002), by: "ada" };
  const state = applyDeliveries(reduce, initialState("ada"), [
    { payload: createEvent({ title: "Emre's party", startsAt: START }, emre, 500), from: emre },
    { payload: event(), from: ada },
    { payload: forged, from: emre },
    { payload: forgedCancel, from: emre },
    { payload: claimed, from: emre },
  ]);
  // Nothing of Emre's organizer writes is even kept: they cannot grow the state.
  assert.equal(state.creates.length, 1);
  assert.equal(state.edits.length, 0);
  assert.equal(state.cancels.length, 0);
  const view = eventView(state, "ada");
  assert.equal(view.event.title, "Board games");
  assert.equal(view.event.startsAt, START);
  assert.equal(view.event.cancelled, false);
  assert.equal(view.isOrganizer, true);
  assert.deepEqual(view.lists.no.map((person) => person.addr), ["emre"]);
  assert.equal(view.mine, null);
});

test("a Yappers host drops a claimed sender; a standard host keeps the fallback", () => {
  let state = applyDeliveries(reduce, initialState("ada"), [
    { payload: event(), from: ada },
    { payload: createRsvp("going", ada, 2_000), from: ada },
  ]);
  // No yappers.sender means the host verified nothing: payload.by cannot stand in for it.
  const unverified = [
    { payload: { ...createEdit({ title: "Hijacked", startsAt: START + 1 }, ada, 9_000), by: "ada" } },
    { payload: { ...createCancel(true, ada, 9_001), by: "ada" } },
    { payload: { ...createRsvp("no", ada, 9_002), by: "ada" } },
  ];
  for (const update of unverified) state = reduce(state, update);
  const view = eventView(state, "ada");
  assert.equal(view.event.title, "Board games");
  assert.equal(view.event.startsAt, START);
  assert.equal(view.event.cancelled, false);
  assert.equal(view.mine, "going");
  assert.deepEqual(view.lists.going.map((person) => person.addr), ["ada"]);
  // Without a deployer there is no host-verified sender to use, so the claim remains the fallback.
  const standard = reduce(initialState(null), { payload: event() });
  assert.equal(eventView(standard, "ada").event.organizer, "ada");
});

test("the organizer's newest edit wins per field and cancel can be undone", () => {
  // Ada's own author sequence orders her writes, whatever order they arrive in.
  const deliveries = [
    { payload: event(1_000), from: ada, index: 1 },
    { payload: createEdit({ place: "Kadıköy" }, ada, 3_000), from: ada, index: 3 },
    { payload: createEdit({ place: "Moda pier", startsAt: START + 3_600_000 }, ada, 2_000), from: ada, index: 2 },
    { payload: createCancel(true, ada, 4_000), from: ada, index: 4 },
    { payload: createCancel(false, ada, 5_000), from: ada, index: 5 },
  ];
  for (const order of [deliveries, [...deliveries].reverse(), shuffled(deliveries, 7)]) {
    const view = eventView(applyDeliveries(reduce, initialState("ada"), order), "emre");
    assert.equal(view.event.place, "Kadıköy");
    assert.equal(view.event.startsAt, START + 3_600_000);
    assert.equal(view.event.cancelled, false);
  }
});

test("an author's write after a far-ahead one still wins", () => {
  const future = Date.UTC(2050, 0, 1);
  let state = applyDeliveries(reduce, initialState("ada"), [
    { payload: event(), from: ada },
    { payload: createEdit({ title: "From 2050" }, ada, future), from: ada },
    { payload: createCancel(true, ada, future), from: ada },
    { payload: createRsvp("going", emre, future), from: emre },
  ]);
  assert.equal(eventView(state, "emre").event.title, "From 2050");
  assert.equal(eventView(state, "emre").event.cancelled, true);
  assert.equal(eventView(state, "emre").mine, "going");

  // The author's clock never falls behind their own newest write, whatever a device claimed.
  const nextEdit = createEdit({ title: "Today" }, ada, state);
  state = reduce(state, { payload: nextEdit, yappers: { sender: { addr: "ada" } } });
  const nextCancel = createCancel(false, ada, state);
  state = reduce(state, { payload: nextCancel, yappers: { sender: { addr: "ada" } } });
  const nextRsvp = createRsvp("no", emre, state);
  state = reduce(state, { payload: nextRsvp, yappers: { sender: { addr: "emre" } } });

  assert.ok(nextEdit.at > future);
  assert.ok(nextCancel.at > nextEdit.at);
  assert.ok(nextRsvp.at > future);
  const view = eventView(state, "emre");
  assert.equal(view.event.title, "Today");
  assert.equal(view.event.cancelled, false);
  assert.equal(view.mine, "no");
});

test("a standard host de-duplicates a create on its author and operation id", () => {
  const later = createEvent({ title: "Later", startsAt: START }, emre, 300);
  const earlier = { ...createEvent({ title: "Earlier", startsAt: START }, ada, 200), op: later.op };
  const state = applyDeliveries(reduce, initialState(null), [
    { payload: later, from: emre },
    { payload: earlier, from: ada },
    // The same author's exact operation is still a duplicate.
    { payload: earlier, from: ada },
  ]);
  assert.equal(state.creates.length, 2);
  const view = eventView(state, "emre");
  assert.equal(view.event.organizer, "ada");
  assert.equal(view.event.title, "Earlier");
});

test("a standard host without a deployer: the earliest create organizes, whatever arrives first", () => {
  const first = createEvent({ title: "Picnic", startsAt: START }, emre, 100);
  const second = createEvent({ title: "Board games", startsAt: START }, ada, 200);
  const edit = createEdit({ title: "Picnic at noon" }, emre, 300);
  const forged = createEdit({ title: "Taken over" }, ada, 400);
  const deliveries = [
    // Each author's own verified sequence: Emre created first, then edited.
    { payload: second, from: ada, index: 1 },
    { payload: forged, from: ada, index: 2 },
    { payload: edit, from: emre, index: 2 },
    { payload: first, from: emre, index: 1 },
  ];
  for (const order of [deliveries, [...deliveries].reverse()]) {
    const view = eventView(applyDeliveries(reduce, initialState(null), order), "ada");
    assert.equal(view.event.organizer, "emre");
    assert.equal(view.event.title, "Picnic at noon");
  }
});

test("two devices of one account converge on one RSVP although each counts its own sequence", () => {
  // The host's sequence is per device: device A's 5th write and device B's 1st write of Emre.
  const fromA = createRsvp("going", emre, 2_000);
  const fromB = createRsvp("no", emre, 3_000);
  const host = (payload, device, sequence) => ({ payload, yappers: { sender: { addr: "emre", device }, sequence } });
  const views = [
    [host(fromA, "A", 5), host(fromB, "B", 1)],
    [host(fromB, "B", 1), host(fromA, "A", 5)],
  ].map((order) => {
    let state = initialState("ada");
    for (const update of order) state = reduce(state, update);
    return eventView(state, "emre").mine;
  });
  assert.deepEqual(views, ["no", "no"]);
});

test("a late joiner replays everything to the same event", () => {
  const history = [{ payload: event(), from: ada }];
  for (let index = 0; index < 500; index += 1) {
    const person = { addr: `p${index}`, name: `P${index}` };
    history.push({ payload: createRsvp(index % 3 === 0 ? "maybe" : "going", person, 2_000 + index), from: person });
  }
  const early = eventView(applyDeliveries(reduce, initialState("ada"), history), "p1");
  const late = eventView(applyDeliveries(reduce, initialState("ada"), reverse(history)), "p1");
  assert.deepEqual(late, early);
  assert.equal(early.counts.going, 333);
  assert.equal(early.counts.maybe, 167);
});

test("the summary reads like the card: day and time, place, how many go", () => {
  const view = eventView(applyDeliveries(reduce, initialState("ada"), [
    { payload: event(), from: ada },
    ...Array.from({ length: 12 }, (_, index) => ({ payload: createRsvp("going", { addr: `g${index}`, name: "G" }, 2_000 + index), from: { addr: `g${index}` } })),
  ]), "ada");
  assert.equal(summaryText(view, COPY, "en-GB", "Europe/Istanbul"), "Sat 17:00 · Moda · 12 going");
  view.event.cancelled = true;
  assert.equal(summaryText(view, COPY, "en-GB", "Europe/Istanbul"), "Cancelled · Sat 17:00 · Moda · 12 going");
  assert.equal(summaryText(eventView(initialState("ada"), "ada"), COPY, "en", ""), "");
});

test("the .ics file is valid iCalendar in UTC with escaped text", () => {
  const view = eventView(applyDeliveries(reduce, initialState("ada"), [
    { payload: event(1_000, { title: "Games; snacks, fun", description: "Line one\nLine two" }), from: ada },
  ]), "ada");
  const ics = toIcs(view, "op-1", Date.UTC(2026, 10, 29, 12, 0));
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(ics.includes("DTSTART:20261205T140000Z\r\n"));
  assert.ok(ics.includes("DTEND:20261205T150000Z\r\n"));
  assert.ok(ics.includes("SUMMARY:Games\\; snacks\\, fun\r\n"));
  assert.ok(ics.includes("DESCRIPTION:Line one\\nLine two\r\n"));
  assert.ok(ics.includes("LOCATION:Moda\r\n"));
  assert.ok(ics.includes("STATUS:CONFIRMED\r\n"));
  for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  const long = toIcs(eventView(applyDeliveries(reduce, initialState("ada"), [
    { payload: event(1_000, { description: "ü".repeat(300) }), from: ada },
  ]), "ada"), "op-2");
  for (const line of long.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75);
});

test("the .ics file escapes a lone CR and strips every other control character", () => {
  const view = eventView(applyDeliveries(reduce, initialState("ada"), [
    { payload: event(1_000, {
      title: "A\rB\tC\u0000D\u001FE\u007FF",
      place: "X\u000BY",
      description: "one\r\ntwo\rthree\nfour\u0001five",
    }), from: ada },
  ]), "ada");
  const ics = toIcs(view, "op\r\t\u0001z", Date.UTC(2026, 10, 29, 12, 0));
  assert.ok(ics.includes("SUMMARY:A\\nBCDEF\r\n"));
  assert.ok(ics.includes("LOCATION:XY\r\n"));
  assert.ok(ics.includes("DESCRIPTION:one\\ntwo\\nthree\\nfourfive\r\n"));
  assert.ok(ics.includes("UID:op\\nz@events.yapp\r\n"));
  // Apart from the RFC 5545 line breaks, no raw C0 control or DEL survives.
  assert.doesNotMatch(ics.replace(/\r\n/g, ""), /[\u0000-\u0008\u000B-\u001F\u007F]/);
});

test("the .ics UID is the earliest create by (at, op), not arrival order", async () => {
  const host = new FakePeer("ada", "Ada", { deployer: "ada" });
  let sent = null;
  host.sendToChat = async (message) => { sent = message; };
  const app = await loadApp("../yapps/events/app.js", host);
  try {
    const start = Date.now() + 86_400_000;
    const arrivedFirst = createEvent({ title: "Board games", startsAt: start }, ada, 300);
    const earliestAt = { ...createEvent({ title: "Board games", startsAt: start }, ada, 100), op: "z" };
    const earliestOp = { ...createEvent({ title: "Board games", startsAt: start }, ada, 100), op: "a" };
    host.receive(arrivedFirst, ada);
    host.receive(earliestAt, ada);
    host.receive(earliestOp, ada);
    app.flushFrames();
    findButton(app.document.getElementById("content"), "Export .ics").emit("click");
    await settle();
    assert.ok(sent);
    assert.ok(sent.file.plainText.includes("UID:a@events.yapp"));
    assert.ok(!sent.file.plainText.includes(`UID:${arrivedFirst.op}@events.yapp`));
  } finally {
    app.restore();
  }
});

test("the reminder is an hour before, never in the past, never after a cancel", () => {
  const view = eventView(applyDeliveries(reduce, initialState("ada"), [{ payload: event(), from: ada }]), "ada");
  assert.equal(reminderAt(view, START - 3 * REMINDER_LEAD_MS), START - REMINDER_LEAD_MS);
  assert.equal(reminderAt(view, START - 60_000), START - 60_000 + 1_000);
  assert.equal(reminderAt(view, START + 1), null);
  assert.equal(reminderAt({ ...view, event: { ...view.event, cancelled: true } }, START - 5 * REMINDER_LEAD_MS), null);
  assert.equal(reminderAt(view, START - 400 * 24 * 3_600_000), null);
});

test("a local date and time round-trips through UTC", () => {
  const ms = localInputToUtc("2026-12-05T17:00");
  assert.equal(utcToLocalInput(ms), "2026-12-05T17:00");
  assert.equal(localInputToUtc("tomorrow"), null);
});

function notificationsHost(permission, scheduled = []) {
  return {
    permission,
    scheduled,
    async schedule(options) {
      // The host keeps one notification per id, so a reschedule replaces the old one.
      scheduled.splice(0, scheduled.length, ...scheduled.filter((entry) => entry.id !== options.id), options);
    },
    async cancel(id) {
      const before = scheduled.length;
      scheduled.splice(0, scheduled.length, ...scheduled.filter((entry) => entry.id !== id));
      return before !== scheduled.length;
    },
    async list() {
      return scheduled.map((entry) => ({ ...entry }));
    },
  };
}

function findButton(node, label) {
  if (node.tagName === "button" && node.textContent === label) return node;
  for (const child of node.children ?? []) {
    if (typeof child === "string") continue;
    const found = findButton(child, label);
    if (found) return found;
  }
  return null;
}

async function settle() {
  for (let index = 0; index < 5; index += 1) await new Promise((resolve) => setImmediate(resolve));
}

test("Remind me schedules one reminder through webxdc.notifications and follows a cancel", async () => {
  const host = new FakePeer("emre", "Emre", { deployer: "ada" });
  const notifications = notificationsHost("granted");
  host.notifications = notifications;
  host.sendToChat = async () => {};
  const app = await loadApp("../yapps/events/app.js", host);
  const start = Date.now() + 3 * 24 * 3_600_000;
  host.receive(createEvent({ title: "Board games", startsAt: start, place: "Moda" }, ada, Date.now()), ada);
  app.flushFrames();
  const content = app.document.getElementById("content");
  assert.ok(nodeText(content).includes("Board games"));
  findButton(content, "Remind me").emit("click");
  await settle();
  assert.equal(notifications.scheduled.length, 1);
  assert.equal(notifications.scheduled[0].id, REMINDER_ID);
  assert.equal(notifications.scheduled[0].at, start - REMINDER_LEAD_MS);
  assert.equal(notifications.scheduled[0].title, "Board games");
  app.flushFrames();
  assert.ok(findButton(app.document.getElementById("content"), "Reminder set"));
  // The organizer cancels: the reminder goes with it.
  host.receive(createCancel(true, ada, Date.now() + 1), ada);
  app.flushFrames();
  await settle();
  assert.equal(notifications.scheduled.length, 0);
  app.restore();
});

test("a fired reminder is not re-armed until the start moves later, and reschedules are rate-limited", async () => {
  const realNow = Date.now;
  let now = realNow();
  let app = null;
  Date.now = () => now;
  try {
    const host = new FakePeer("ada", "Ada", { deployer: "ada" });
    const notifications = notificationsHost("granted");
    host.notifications = notifications;
    host.sendToChat = async () => {};
    app = await loadApp("../yapps/events/app.js", host);
    const start = now + 3 * 24 * 3_600_000;
    host.receive(createEvent({ title: "Board games", startsAt: start, place: "Moda" }, ada, now), ada);
    app.flushFrames();
    findButton(app.document.getElementById("content"), "Remind me").emit("click");
    await settle();
    assert.equal(notifications.scheduled.length, 1);
    const firedAt = notifications.scheduled[0].at;
    assert.equal(firedAt, start - REMINDER_LEAD_MS);

    // The reminder fired: the host dropped it and its time has passed.
    notifications.scheduled.splice(0);
    now = firedAt + 60_000;
    host.receive(createEdit({ title: "Renamed" }, ada, now), ada);
    app.flushFrames();
    await settle();
    assert.equal(notifications.scheduled.length, 0, "a rename must not re-arm a fired reminder");

    host.receive(createEdit({ place: "Kadıköy" }, ada, now + 1_000), ada);
    app.flushFrames();
    await settle();
    assert.equal(notifications.scheduled.length, 0, "a place change must not re-arm a fired reminder");

    host.receive(createEdit({ startsAt: start + 5 * 60_000 }, ada, now + 2_000), ada);
    app.flushFrames();
    await settle();
    assert.equal(notifications.scheduled.length, 0, "less than ten minutes later must not re-arm");

    host.receive(createEdit({ startsAt: start + 11 * 60_000 }, ada, now + 3_000), ada);
    app.flushFrames();
    await settle();
    assert.equal(notifications.scheduled.length, 1, "ten minutes later and in the future re-arms once");
    assert.equal(notifications.scheduled[0].at, start + 11 * 60_000 - REMINDER_LEAD_MS);

    // Another later start inside the same minute is rate-limited.
    now += 10_000;
    host.receive(createEdit({ startsAt: start + 25 * 60_000 }, ada, now), ada);
    app.flushFrames();
    await settle();
    assert.equal(notifications.scheduled.length, 1);

    // Once the minute has passed it follows another real move.
    now += 60_000;
    host.receive(createEdit({ startsAt: start + 40 * 60_000 }, ada, now), ada);
    app.flushFrames();
    await settle();
    assert.equal(notifications.scheduled.length, 1);
    assert.equal(notifications.scheduled[0].at, start + 40 * 60_000 - REMINDER_LEAD_MS);
  } finally {
    Date.now = realNow;
    app?.restore();
  }
});

test("without the permission Remind me says where to turn it on and schedules nothing", async () => {
  const host = new FakePeer("emre", "Emre", { deployer: "ada" });
  const notifications = notificationsHost("denied");
  host.notifications = notifications;
  const app = await loadApp("../yapps/events/app.js", host);
  host.receive(createEvent({ title: "Board games", startsAt: Date.now() + 86_400_000 }, ada, Date.now()), ada);
  app.flushFrames();
  findButton(app.document.getElementById("content"), "Remind me").emit("click");
  await settle();
  assert.equal(notifications.scheduled.length, 0);
  assert.match(app.document.getElementById("status").textContent, /App info/);
  // Off in Yappers settings: a different hint.
  host.notifications.permission = "off";
  findButton(app.document.getElementById("content"), "Remind me").emit("click");
  await settle();
  assert.match(app.document.getElementById("status").textContent, /settings/);
  app.restore();
});

test("a host without webxdc.notifications shows no Remind me; the organizer can set the event up", async () => {
  const host = new FakePeer("ada", "Ada", { deployer: "ada" });
  const app = await loadApp("../yapps/events/app.js", host, "tr");
  const content = app.document.getElementById("content");
  assert.ok(findButton(content, "Etkinliği oluştur"));
  assert.equal(content.children[0].tagName, "form");
  host.receive(createEvent({ title: "Kahvaltı", startsAt: Date.now() + 86_400_000 }, ada, Date.now()), ada);
  app.flushFrames();
  assert.equal(findButton(app.document.getElementById("content"), "Hatırlat"), null);
  assert.ok(findButton(app.document.getElementById("content"), ".ics olarak dışa aktar"));
  assert.ok(findButton(app.document.getElementById("content"), "Düzenle"));
  app.restore();
});
