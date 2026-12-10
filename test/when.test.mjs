// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_RANGES,
  UNIT_MS,
  bestWindows,
  buildGrid,
  cleanRanges,
  clock,
  createMark,
  createRange,
  dayOffsets,
  daysFor,
  formatOffset,
  heat,
  initialState,
  isMine,
  myRanges,
  parseIsoDate,
  plannerFromSetup,
  reduce,
  withCells,
} from "../yapps/when/logic.js";
import { loadApp, nodeText } from "./dom.mjs";
import { FakePeer, Network, makeUpdate } from "./host.mjs";

const SENDER = "sender";
const SETUP = { title: "Game night", start: "2026-12-10", end: "3", from_hour: 17, to_hour: 21, slot: "h1" };

function shuffled(items, seed) {
  const out = items.slice();
  let value = seed;
  for (let index = out.length - 1; index > 0; index -= 1) {
    value = (value * 1103515245 + 12345) & 0x7fffffff;
    const other = value % (index + 1);
    [out[index], out[other]] = [out[other], out[index]];
  }
  return out;
}

function views(network, deployer = SENDER) {
  return network.peers.map((peer) => {
    const view = { peer, state: initialState() };
    peer.setUpdateListener((update) => {
      view.state = reduce(view.state, update, deployer);
    });
    return view;
  });
}

function setupState(extra = SETUP, range = { v: 1, kind: "range", off: 0, start: "2026-12-10" }) {
  let state = initialState();
  state = reduce(state, makeUpdate({ yappersSetup: extra }, { addr: SENDER }, 1), SENDER);
  if (range) state = reduce(state, makeUpdate(range, { addr: SENDER }, 2), SENDER);
  return state;
}

const unitOf = (iso, hour) => Date.parse(`${iso}T${String(hour).padStart(2, "0")}:00:00Z`) / UNIT_MS;

test("dates, day counts and the setup values are read strictly", () => {
  assert.deepEqual(parseIsoDate("2026-12-10"), [2026, 12, 10]);
  assert.equal(parseIsoDate("2026-02-30"), null);
  assert.equal(parseIsoDate("10/12/2026"), null);
  assert.equal(daysFor("2026-12-10", "2026-12-16"), 7);
  assert.equal(daysFor("2026-12-10", "2026-12-09"), 1);
  assert.equal(daysFor("2026-12-10", "2030-01-01"), 31);
  assert.equal(daysFor("2026-12-10", "5"), 5);
  assert.equal(daysFor("2026-12-10", "500"), 31);
  assert.equal(daysFor("2026-12-10", "soon"), 7);
  assert.equal(plannerFromSetup({ title: "  " }), null);
  assert.equal(plannerFromSetup(null), null);
  const planner = plannerFromSetup({ title: "T", from_hour: 20, to_hour: 8, slot: "m30", start: "nope" });
  assert.equal(planner.fromHour, 20);
  assert.equal(planner.toHour, 21);
  assert.equal(planner.slotMinutes, 30);
  assert.equal(planner.start, "");
});

test("only the deployer sets up and fixes the zone; the first range wins; bad offsets are refused", () => {
  let state = initialState();
  state = reduce(state, makeUpdate({ yappersSetup: SETUP }, { addr: "mallory" }, 1), SENDER);
  assert.equal(state.planner, null);
  state = reduce(state, makeUpdate({ yappersSetup: SETUP }, { addr: SENDER }, 4), SENDER);
  assert.equal(state.planner.title, "Game night");
  state = reduce(state, makeUpdate({ v: 1, kind: "range", off: 120, start: "2026-12-10" }, { addr: "mallory" }, 1), SENDER);
  assert.equal(state.range, null);
  state = reduce(state, makeUpdate({ v: 1, kind: "range", off: 125, start: "" }, { addr: SENDER }, 2), SENDER);
  assert.equal(state.range, null, "an offset that is not a half hour is refused");
  state = reduce(state, makeUpdate({ v: 1, kind: "range", off: 99999, start: "" }, { addr: SENDER }, 2), SENDER);
  assert.equal(state.range, null);
  state = reduce(state, makeUpdate({ v: 1, kind: "range", off: 180, start: "2026-12-10" }, { addr: SENDER }, 6), SENDER);
  state = reduce(state, makeUpdate({ v: 1, kind: "range", off: 60, start: "2026-12-11" }, { addr: SENDER }, 5), SENDER);
  assert.deepEqual(state.range, { start: "2026-12-11", off: 60, offs: [] });
  state = reduce(state, makeUpdate({ v: 1, kind: "range", off: 0, start: "2026-12-12" }, { addr: SENDER }, 9), SENDER);
  assert.equal(state.range.off, 60);
  assert.deepEqual(createRange(190, "2026-12-10"), { v: 1, kind: "range", off: 180, start: "2026-12-10" });
});

test("the grid is the sender's window, shown from any viewer's zone, marks unchanged", () => {
  const state = setupState(SETUP, { v: 1, kind: "range", off: 60, start: "2026-12-10" });
  const grid = buildGrid(state, { today: "2026-12-20", viewerOffset: -300 });
  assert.equal(grid.provisional, false);
  assert.equal(grid.offset, 60);
  assert.equal(grid.days.length, 3);
  assert.equal(grid.days[0].cells.length, 4);
  // 17:00 in UTC+1 is 16:00 UTC, 18:00 in UTC+2, 11:00 in UTC-5.
  const first = grid.days[0].cells[0];
  assert.equal(first.startMs, Date.UTC(2026, 11, 10, 16));
  assert.equal(clock(first.startMs, 60), "17:00");
  assert.equal(clock(first.startMs, 120), "18:00");
  assert.equal(clock(first.startMs, -300), "11:00");
  assert.equal(clock(first.startMs, 330), "21:30");
  assert.equal(formatOffset(330), "UTC+5:30");
  assert.equal(formatOffset(-300), "UTC-5");
  // Before the sender's range arrives the viewer's offset is used and it says so.
  const provisional = buildGrid(setupState(SETUP, null), { today: "2026-12-20", viewerOffset: -300 });
  assert.equal(provisional.provisional, true);
  assert.equal(provisional.days[0].cells[0].startMs, Date.UTC(2026, 11, 10, 22));
  // A blank start day falls back to the sender's published one, then to today.
  const blank = { ...SETUP, start: "" };
  assert.equal(buildGrid(setupState(blank, { v: 1, kind: "range", off: 0, start: "2026-12-14" }), { today: "2026-12-20", viewerOffset: 0 }).days[0].iso, "2026-12-14");
  assert.equal(buildGrid(setupState(blank, null), { today: "2026-12-20", viewerOffset: 0 }).days[0].iso, "2026-12-20");
  assert.equal(buildGrid(initialState(), { today: "2026-12-20", viewerOffset: 0 }), null);
});

test("each member's latest mark wins on every peer, whatever the order, for many members", () => {
  const network = new Network();
  const people = Array.from({ length: 25 }, (_, index) => network.peer(`m${index}`, `M${index}`, { deployer: SENDER }));
  const sender = network.peer(SENDER, "Sender", { deployer: SENDER });
  const all = views(network);
  sender.sendUpdate({ yappersSetup: SETUP });
  sender.sendUpdate({ v: 1, kind: "range", off: 0, start: "2026-12-10" });
  const base = unitOf("2026-12-10", 17);
  people.forEach((peer, index) => {
    // An older mark, then a newer one; some devices send them with equal clocks.
    peer.sendUpdate({ v: 1, kind: "mark", r: [base, base + 1], n: `M${index}`, at: 100 });
    peer.sendUpdate({ v: 1, kind: "mark", r: [base + (index % 4) * 2, base + (index % 4) * 2 + 1], n: `M${index}`, at: index % 3 === 0 ? 100 : 200 });
  });
  const reference = (state) =>
    JSON.stringify([...state.marks.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([addr, mark]) => [addr, mark.ranges, mark.name]));
  all.forEach((view, index) => {
    network.deliver(view.peer, index === 0 ? "log" : index === 1 ? "reverse" : (pending) => shuffled(pending, index));
  });
  const expected = reference(all[0].state);
  for (const view of all) assert.equal(reference(view.state), expected);
  // Equal clock: the later author sequence (the second update) wins, in every order.
  assert.deepEqual(myRanges(all[3].state, "m0"), [[base, base + 1]]);
  assert.deepEqual(myRanges(all[3].state, "m3"), [[base + 6, base + 7]]);
});

test("equal clocks fall back to the author's sequence, then the device", () => {
  const mark = (ranges, sequence, device) => ({
    payload: { v: 1, kind: "mark", r: ranges, n: "A", at: 5 },
    yappers: { sender: { addr: "a", device }, sequence },
  });
  const orders = [
    [mark([1, 1], 1, "x"), mark([2, 2], 2, "x"), mark([3, 3], 2, "y")],
    [mark([3, 3], 2, "y"), mark([2, 2], 2, "x"), mark([1, 1], 1, "x")],
    [mark([2, 2], 2, "x"), mark([3, 3], 2, "y"), mark([1, 1], 1, "x")],
  ];
  const outcomes = orders.map((order) => {
    let state = initialState();
    for (const update of order) state = reduce(state, update, SENDER);
    return JSON.stringify(myRanges(state, "a"));
  });
  assert.deepEqual(new Set(outcomes), new Set(["[[3,3]]"]));
});

test("ranges are cleaned, merged and bounded", () => {
  assert.deepEqual(cleanRanges([5, 6, 7, 9, 1, 2, 3, 4]), [[1, 9]]);
  assert.deepEqual(cleanRanges([9, 5, -1, 2, 1.5, 3, "x", 4, 10, 1e12]), []);
  assert.deepEqual(cleanRanges("nope"), []);
  assert.deepEqual(cleanRanges([1, 1, 3]), [[1, 1]]);
  const many = Array.from({ length: 1000 }, (_, index) => [index * 3, index * 3]).flat();
  assert.equal(cleanRanges(many).length, MAX_RANGES);
  const mark = createMark(cleanRanges(many), "Ada");
  assert.ok(JSON.stringify(mark).length < 16000);
  assert.equal(cleanRanges([0, 100000]).length, 0, "a range longer than the window cannot be real");
});

test("the heatmap counts members free for the whole cell; best times rank by count then time", () => {
  let state = setupState({ ...SETUP, to_hour: 21, slot: "h1" });
  const base = unitOf("2026-12-10", 17);
  const mark = (addr, ranges, name) => {
    state = reduce(state, makeUpdate({ v: 1, kind: "mark", r: ranges.flat(), n: name, at: 1 }, { addr }, 1), SENDER);
  };
  // 17:00-19:00 for Ada; 18:00-20:00 for Bo; Cy only the first half hour of 18:00.
  mark("ada", [[base, base + 3]], "Ada");
  mark("bo", [[base + 2, base + 5]], "Bo");
  mark("cy", [[base + 2, base + 2]], "Cy");
  const grid = buildGrid(state, { today: "2026-12-10", viewerOffset: 0 });
  const map = heat(state, grid);
  assert.equal(map.voters, 3);
  assert.deepEqual(map.counts[0].map((cell) => cell.count), [1, 2, 1, 0]);
  const windows = bestWindows(grid, map);
  assert.equal(windows[0].count, 2);
  assert.equal(windows[0].startMs, Date.UTC(2026, 11, 10, 18));
  assert.deepEqual(windows[0].who.sort(), ["ada", "bo"]);
  assert.deepEqual(windows.map((w) => w.count), [2, 1, 1]);
  assert.ok(windows[1].startMs < windows[2].startMs);
  // 30-minute slots: Cy now counts for the first half of 18:00.
  const half = buildGrid(setupState({ ...SETUP, slot: "m30" }), { today: "2026-12-10", viewerOffset: 0 });
  assert.equal(half.days[0].cells.length, 8);
  // Nobody marked: no best times.
  assert.deepEqual(bestWindows(grid, heat(setupState(), grid)), []);
});

test("toggling cells keeps the rest of a member's marks, even outside the window", () => {
  const state = setupState();
  const grid = buildGrid(state, { today: "2026-12-10", viewerOffset: 0 });
  const [a, b, c] = grid.days[0].cells;
  let ranges = [[5, 6]];
  ranges = withCells(ranges, [a, b], true);
  assert.equal(isMine(ranges, a), true);
  assert.equal(isMine(ranges, c), false);
  assert.deepEqual(ranges[0], [5, 6]);
  ranges = withCells(ranges, [a], false);
  assert.equal(isMine(ranges, a), false);
  assert.equal(isMine(ranges, b), true);
  // A 60-minute cell is free only when both of its half hours are.
  assert.equal(isMine([[b.first, b.first]], b), false);
});

test("forged or malformed marks are bounded and a mark without a verified sender is ignored", () => {
  let state = setupState();
  state = reduce(state, { payload: { v: 1, kind: "mark", r: [1, 2], n: "x", at: 1 } }, SENDER);
  assert.equal(state.marks.size, 0);
  state = reduce(state, makeUpdate({ v: 2, kind: "mark", r: [1, 2], at: 1 }, { addr: "a" }, 1), SENDER);
  assert.equal(state.marks.size, 0);
  state = reduce(state, makeUpdate({ v: 1, kind: "mark", r: [1, 2], n: "‮Evil".repeat(30), at: 1 }, { addr: "a" }, 1), SENDER);
  assert.ok(state.marks.get("a").name.length <= 40);
  assert.ok(!state.marks.get("a").name.includes("‮"));
  assert.equal(reduce(state, makeUpdate("junk", { addr: "a" }, 1), SENDER), state);
});

// The page ---------------------------------------------------------------------

test("the sender's page publishes the zone once; a member's page never does", async () => {
  const sender = new FakePeer(SENDER, "Sender", { deployer: SENDER, isHost: true });
  const senderApp = await loadApp("../yapps/when/app.js", sender);
  sender.receive({ yappersSetup: SETUP }, { addr: SENDER, name: "Sender" }, { sequence: 1 });
  senderApp.flushFrames();
  senderApp.runTimers();
  const ranges = sender.sent.filter((payload) => payload.kind === "range");
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].off % 30, 0);
  senderApp.restore();

  const member = new FakePeer("ada", "Ada", { deployer: SENDER, deployerName: "Sam" });
  const app = await loadApp("../yapps/when/app.js", member);
  assert.match(nodeText(app.document.getElementById("status")), /Waiting for Sam/);
  member.receive({ yappersSetup: SETUP }, { addr: SENDER, name: "Sender" }, { sequence: 1 });
  app.flushFrames();
  app.runTimers();
  assert.equal(member.sent.filter((payload) => payload.kind === "range").length, 0);
  assert.match(nodeText(app.document.getElementById("status")), /Game night/);
  const grid = app.document.getElementById("grid");
  // 1 corner + 3 day headers + 4 rows of (time + 3 cells).
  assert.equal(grid.children.length, 1 + 3 + 4 * 4);
  // A tap marks a time and the page sends one mark after a short pause.
  const cell = grid.children[1 + 3 + 1];
  cell.emit("click");
  grid.children[1 + 3 + 1].emit("click");
  await new Promise((resolve) => setTimeout(resolve, 750));
  const marks = member.sent.filter((payload) => payload.kind === "mark");
  assert.equal(marks.length, 1);
  assert.equal(marks[0].r.length, 0, "the second tap took the first back");
  app.restore();
});

test("the page speaks the six languages", async () => {
  for (const [language, word] of [["tr", "Buluşma"], ["de", "Terminfinder"], ["es", "Planificador"], ["fr", "Planificateur"], ["pt-BR", "Planejador"]]) {
    const peer = new FakePeer("ada", "Ada", { deployer: SENDER });
    const app = await loadApp("../yapps/when/app.js", peer, language);
    assert.match(nodeText(app.document.getElementById("title")), new RegExp(word));
    app.restore();
  }
});

test("a member's later mark from the same device wins even when its clock went back", () => {
  const mark = (ranges, sequence, at, device = "d1") => ({
    payload: { v: 1, kind: "mark", r: ranges, n: "A", at },
    yappers: { sender: { addr: "a", device }, sequence },
  });
  const first = mark([1, 1], 1, 9_000);
  const second = mark([2, 2], 2, 1_000);
  for (const order of [[first, second], [second, first]]) {
    let state = initialState();
    for (const update of order) state = reduce(state, update, SENDER);
    assert.deepEqual(myRanges(state, "a"), [[2, 2]]);
  }
});

test("every cell of a 31-day half-hour grid can be marked in one update", () => {
  const start = Date.parse("2026-12-10T00:00:00Z") / UNIT_MS;
  // Every other half hour, all day, for 31 days: the most ranges a grid makes.
  const units = Array.from({ length: 31 * 24 }, (_, index) => [start + index * 2, start + index * 2]);
  const ranges = cleanRanges(units.flat());
  assert.equal(ranges.length, 31 * 24, "no mark is dropped");
  const mark = createMark(ranges, "A name that is forty characters long....");
  assert.ok(new TextEncoder().encode(JSON.stringify(mark)).length < 16000);
});

test("a window that crosses the sender's daylight saving change keeps its wall-clock hours", () => {
  // Central Europe: UTC+1 until 2027-03-28 01:00 UTC, then UTC+2.
  const offsetAt = (ms) => (ms >= Date.parse("2027-03-28T01:00:00Z") ? 120 : 60);
  const offs = dayOffsets("2027-03-26", 4, 9, offsetAt);
  assert.deepEqual(offs, [60, 60, 120, 120]);
  const range = createRange(60, "2027-03-26", offs);
  let state = initialState();
  state = reduce(state, makeUpdate({ yappersSetup: { ...SETUP, start: "2027-03-26", end: "4", from_hour: 9, to_hour: 10 } }, { addr: SENDER }, 1), SENDER);
  state = reduce(state, makeUpdate(range, { addr: SENDER }, 2), SENDER);
  const grid = buildGrid(state, { today: "2027-03-26", viewerOffset: -300 });
  assert.deepEqual(
    grid.days.map((day) => new Date(day.cells[0].startMs).toISOString()),
    ["2027-03-26T08:00:00.000Z", "2027-03-27T08:00:00.000Z", "2027-03-28T07:00:00.000Z", "2027-03-29T07:00:00.000Z"],
  );
  // Malformed day offsets fall back to the one offset.
  for (const offsBad of [[61], "x", Array(40).fill(60), [60, 9999]]) {
    let other = initialState();
    other = reduce(other, makeUpdate({ yappersSetup: { ...SETUP, start: "2027-03-26", end: "4", from_hour: 9, to_hour: 10 } }, { addr: SENDER }, 1), SENDER);
    other = reduce(other, makeUpdate({ v: 1, kind: "range", off: 60, start: "2027-03-26", offs: offsBad }, { addr: SENDER }, 2), SENDER);
    const days = buildGrid(other, { today: "2027-03-26", viewerOffset: 0 }).days;
    assert.equal(new Date(days[3].cells[0].startMs).toISOString(), "2027-03-29T08:00:00.000Z");
  }
});

test("a sibling device of the sender never fixes the zone", async () => {
  const sibling = new FakePeer(SENDER, "Sender", { deployer: SENDER, isHost: false });
  const app = await loadApp("../yapps/when/app.js", sibling);
  sibling.receive({ yappersSetup: SETUP }, { addr: SENDER, name: "Sender" }, { sequence: 1 });
  app.runTimers();
  assert.equal(sibling.sent.filter((payload) => payload.kind === "range").length, 0);
  app.restore();
});
