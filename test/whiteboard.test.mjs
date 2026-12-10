// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  GRID,
  LIVE_MAX_POINTS,
  LIVE_MAX_STROKES,
  LIVE_TTL_MS,
  MAX_BATCH_BYTES,
  MAX_POINTS,
  MAX_STROKES,
  applyLive,
  byteLength,
  canClear,
  cleanStroke,
  createClear,
  createUndo,
  decodeLive,
  encodeLive,
  expireLive,
  initialLive,
  initialState,
  liveFrame,
  packBatches,
  reduce,
  settleLive,
  simplify,
  strokesFromPath,
  visibleStrokes,
} from "../yapps/whiteboard/logic.js";
import { loadApp, nodeText } from "./dom.mjs";
import { FakeClock, FakePeer, Network, RealtimeHub } from "./host.mjs";

const OWNER = "owner";

function stroke(id, t, extra = {}) {
  return { i: id, c: 1, w: 1, e: 0, p: [10, 10, 40, 40, 80, 20], t, k: 0, ...extra };
}

function boards(network, deployer = OWNER) {
  return network.peers.map((peer) => {
    const board = { peer, state: initialState() };
    peer.setUpdateListener((update) => {
      board.state = reduce(board.state, update, deployer);
    });
    return board;
  });
}

function picture(state) {
  return JSON.stringify(visibleStrokes(state).map((s) => [s.author, s.i, s.c, s.w, s.e, s.t, s.p]));
}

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

test("many members draw at once and every arrival order paints one picture", () => {
  const network = new Network();
  const members = Array.from({ length: 8 }, (_, index) => network.peer(index === 0 ? OWNER : `m${index}`, `M${index}`));
  const views = boards(network);
  members.forEach((member, index) => {
    for (let n = 0; n < 6; n += 1) {
      member.sendUpdate({
        v: 1,
        kind: "strokes",
        strokes: [stroke(`s${n}`, 1000 + ((index * 7 + n * 3) % 11), { c: index % 8 })],
      });
    }
  });
  network.deliver(views[0].peer, "log");
  network.deliver(views[1].peer, "reverse");
  views.slice(2).forEach((view, index) => network.deliver(view.peer, (pending) => shuffled(pending, 17 + index)));
  const reference = picture(views[0].state);
  assert.equal(visibleStrokes(views[0].state).length, 48);
  for (const view of views) assert.equal(picture(view.state), reference);
});

test("two copies of a stroke are one, and one id from two authors is two strokes", () => {
  const state = initialState();
  const update = (sender, id) => ({
    payload: { v: 1, kind: "strokes", strokes: [stroke(id, 5)] },
    yappers: { sender: { addr: sender }, sequence: 1 },
  });
  reduce(state, update("a", "x"));
  reduce(state, update("a", "x"));
  reduce(state, update("b", "x"));
  assert.equal(visibleStrokes(state).length, 2);
});

test("the eraser removes what is under it at its place in the order, not by arrival", () => {
  const order = [
    { id: "ink", t: 10, e: 0 },
    { id: "rub", t: 20, e: 1 },
    { id: "late", t: 30, e: 0 },
  ];
  const results = [order, [...order].reverse(), [order[1], order[2], order[0]]].map((arrival) => {
    const state = initialState();
    for (const item of arrival) {
      reduce(state, {
        payload: { v: 1, kind: "strokes", strokes: [stroke(item.id, item.t, { e: item.e })] },
        yappers: { sender: { addr: "a" } },
      });
    }
    return visibleStrokes(state).map((s) => `${s.i}:${s.e}`).join(",");
  });
  assert.deepEqual(new Set(results).size, 1);
  assert.equal(results[0], "ink:0,rub:1,late:0");
});

test("clear belongs to the sender and a stroke drawn with a clear is cleared on every peer", () => {
  const network = new Network();
  const owner = network.peer(OWNER, "Owner");
  const ada = network.peer("ada", "Ada");
  const bob = network.peer("bob", "Bob");
  const views = boards(network);
  ada.sendUpdate({ v: 1, kind: "strokes", strokes: [stroke("old", 1)] });
  network.deliverAll();
  assert.equal(visibleStrokes(views[2].state).length, 1);
  // Bob tries to clear: ignored everywhere.
  bob.sendUpdate({ v: 1, kind: "clear", k: 1 });
  network.deliverAll();
  for (const view of views) assert.equal(visibleStrokes(view.state).length, 1);
  assert.equal(canClear("bob", OWNER), false);
  assert.equal(canClear(OWNER, OWNER), true);
  // The sender clears at epoch 1 while Ada, who has not seen it, draws at epoch 0.
  owner.sendUpdate(createClear(views[0].state));
  ada.sendUpdate({ v: 1, kind: "strokes", strokes: [stroke("concurrent", 2, { k: 0 })] });
  // Bob saw the clear and draws at epoch 1.
  bob.sendUpdate({ v: 1, kind: "strokes", strokes: [stroke("fresh", 3, { k: 1 })] });
  network.deliver(views[0].peer, "log");
  network.deliver(views[1].peer, "reverse");
  network.deliver(views[2].peer, (pending) => shuffled(pending, 3));
  for (const view of views) {
    assert.equal(view.state.epoch, 1);
    assert.deepEqual(visibleStrokes(view.state).map((s) => s.i), ["fresh"]);
  }
});

test("a stroke that arrives before the clear it follows is kept; one older is dropped later", () => {
  const state = initialState();
  const send = (payload, sender) => reduce(state, { payload, yappers: { sender: { addr: sender } } }, OWNER);
  send({ v: 1, kind: "strokes", strokes: [stroke("future", 5, { k: 2 })] }, "ada");
  send({ v: 1, kind: "clear", k: 2 }, OWNER);
  send({ v: 1, kind: "clear", k: 1 }, OWNER);
  assert.equal(state.epoch, 2);
  assert.deepEqual(visibleStrokes(state).map((s) => s.i), ["future"]);
  send({ v: 1, kind: "strokes", strokes: [stroke("stale", 9, { k: 1 })] }, "bob");
  assert.deepEqual(visibleStrokes(state).map((s) => s.i), ["future"]);
});

test("undo takes back only the author's own path, in either arrival order", () => {
  const path = Array.from({ length: 1500 }, (_, index) => [index % 1000, (index * 3) % 1000]).flat();
  const strokes = strokesFromPath(path, { id: "abc1", colour: 1, size: 1, erase: false, at: 100, epoch: 0 });
  assert.ok(strokes.length > 1);
  const apply = (state, payload, sender) => reduce(state, { payload, yappers: { sender: { addr: sender } } });
  const draw = { v: 1, kind: "strokes", strokes: strokes.slice(0, 3) };
  const mine = initialState();
  apply(mine, draw, "ada");
  apply(mine, { v: 1, kind: "strokes", strokes: [stroke("bobs", 50)] }, "bob");
  const undo = createUndo(mine, "ada");
  assert.deepEqual(undo.ids, strokes.slice(0, 3).map((s) => s.i));
  assert.equal(createUndo(initialState(), "ada"), null);

  const forwards = initialState();
  apply(forwards, draw, "ada");
  apply(forwards, undo, "ada");
  const backwards = initialState();
  apply(backwards, undo, "ada");
  apply(backwards, draw, "ada");
  assert.equal(visibleStrokes(forwards).length, 0);
  assert.equal(visibleStrokes(backwards).length, 0);

  // Bob cannot undo Ada's stroke: his undo names an id under his own address.
  const other = initialState();
  apply(other, draw, "ada");
  apply(other, { v: 1, kind: "undo", ids: draw.strokes.map((s) => s.i) }, "bob");
  assert.equal(visibleStrokes(other).length, 3);
});

test("malformed, oversized and forged strokes are bounded or refused", () => {
  assert.equal(cleanStroke({ i: "", p: [1, 2, 3, 4] }), null);
  assert.equal(cleanStroke({ i: "a", p: [1] }), null);
  assert.equal(cleanStroke({ i: "a", p: [1, "x", 3, 4] }), null);
  const long = cleanStroke({ i: "a".repeat(100), c: 99, w: -3, p: Array.from({ length: 2000 }, (_, i) => i * 5000) });
  assert.equal(long.i.length, 24);
  assert.equal(long.p.length, MAX_POINTS * 2);
  assert.ok(long.p.every((value) => value >= 0 && value <= GRID));
  assert.equal(long.c, 7);
  assert.equal(long.w, 0);
  const state = initialState();
  const many = Array.from({ length: 100 }, (_, index) => stroke(`s${index}`, index));
  reduce(state, { payload: { v: 1, kind: "strokes", strokes: many }, yappers: { sender: { addr: "a" } } });
  assert.equal(visibleStrokes(state).length, 40);
  // Not from a Yappers host (no verified sender), wrong version, wrong shape.
  assert.equal(reduce(initialState(), { payload: { v: 1, kind: "strokes", strokes: many } }).strokes.size, 0);
  assert.equal(reduce(initialState(), { payload: { v: 2, kind: "strokes", strokes: many }, yappers: { sender: { addr: "a" } } }).strokes.size, 0);
  assert.equal(reduce(initialState(), { payload: "strokes", yappers: { sender: { addr: "a" } } }).strokes.size, 0);
});

test("batches stay under the update size, a long path splits, and a fast scribble fits the pace", () => {
  const scribble = Array.from({ length: 6000 }, (_, index) => [(index * 7) % 1000, (index * 13) % 1000]).flat();
  const strokes = strokesFromPath(scribble, { id: "z", colour: 2, size: 3, erase: false, at: 1, epoch: 0 });
  assert.ok(strokes.every((s) => s.p.length <= MAX_POINTS * 2));
  const batches = packBatches(strokes);
  for (const batch of batches) {
    assert.ok(byteLength(batch) <= MAX_BATCH_BYTES, `batch of ${byteLength(batch)} bytes`);
    assert.ok(batch.strokes.length <= 40);
  }
  assert.equal(batches.flatMap((batch) => batch.strokes).length, strokes.length);
  // Sixteen thousand bytes is the host's limit; ours is below it with room to spare.
  assert.ok(MAX_BATCH_BYTES < 16000);
  assert.ok(batches.length < 20, "a scribble does not exceed the host's burst of updates");
  // A stroke split by length stays connected.
  for (let index = 1; index < strokes.length; index += 1) {
    const before = strokes[index - 1].p;
    assert.deepEqual(strokes[index].p.slice(0, 2), before.slice(-2));
  }
  assert.deepEqual(simplify([5, 5]), [5, 5, 5, 5]);
});

test("the newest strokes are kept and the same ones whatever the order", () => {
  const total = MAX_STROKES + 500;
  const all = Array.from({ length: total }, (_, index) => stroke(`s${index}`, index));
  const run = (order) => {
    const state = initialState();
    for (let index = 0; index < order.length; index += 30) {
      reduce(state, { payload: { v: 1, kind: "strokes", strokes: order.slice(index, index + 30) }, yappers: { sender: { addr: "a" } } });
    }
    return visibleStrokes(state).map((s) => s.i).join(",");
  };
  const forward = run(all);
  assert.equal(forward.split(",").length, MAX_STROKES);
  assert.equal(run([...all].reverse()), forward);
  assert.equal(run(shuffled(all, 5)), forward);
});

test("live strokes: bounded frames, previews expire, a saved stroke replaces them", () => {
  const frame = liveFrame({ id: "q1", name: "Ada", colour: 3, size: 2, erase: false, points: [1, 2, 3, 4] });
  const bytes = encodeLive(frame);
  const decoded = decodeLive(bytes);
  assert.deepEqual(decoded.p, [1, 2, 3, 4]);
  assert.equal(decoded.n, "Ada");
  assert.equal(decodeLive(new TextEncoder().encode("not json")), null);
  assert.equal(decodeLive(new Uint8Array(7000)), null);
  assert.equal(decodeLive("text"), null);
  assert.equal(decodeLive(new TextEncoder().encode(JSON.stringify({ v: 2, t: "p", i: "a", p: [1, 2] }))), null);
  assert.equal(decodeLive(new TextEncoder().encode(JSON.stringify({ v: 1, t: "p", i: "a", p: [1, "x"] }))), null);
  assert.equal(encodeLive(liveFrame({ id: "big", name: "", colour: 0, size: 0, erase: false, points: new Array(5000).fill(900) })), null);

  const live = initialLive();
  applyLive(live, decoded, 1000);
  applyLive(live, { ...decoded, p: [5, 6] }, 1100);
  assert.equal(live.get("q1").p.length, 6);
  expireLive(live, 1000 + LIVE_TTL_MS - 1);
  assert.equal(live.size, 1);
  expireLive(live, 1100 + LIVE_TTL_MS + 1);
  assert.equal(live.size, 0);
  applyLive(live, decoded, 0);
  settleLive(live, ["q1"]);
  assert.equal(live.size, 0);
  for (let index = 0; index < LIVE_MAX_STROKES + 20; index += 1) applyLive(live, { ...decoded, i: `p${index}` }, 0);
  assert.equal(live.size, LIVE_MAX_STROKES);
  applyLive(live, { ...decoded, i: "p0", p: new Array(LIVE_MAX_POINTS * 2).fill(1) }, 1);
  assert.ok(live.get("p0").p.length <= LIVE_MAX_POINTS * 2);
});

test("realtime previews cross the channel with latency and survive drops", () => {
  const clock = new FakeClock();
  const hub = new RealtimeHub(clock, { latencyMs: 60, drop: (_data, to) => to === "lossy" });
  const drawer = hub.join("drawer");
  const watcher = hub.join("watcher");
  const lossy = hub.join("lossy");
  const seen = [];
  watcher.setListener((bytes) => seen.push(decodeLive(bytes)));
  lossy.setListener(() => assert.fail("a dropped frame arrived"));
  drawer.send(encodeLive(liveFrame({ id: "a", name: "D", colour: 0, size: 1, erase: false, points: [1, 1, 9, 9] })));
  assert.equal(seen.length, 0);
  clock.advance(100);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].p, [1, 1, 9, 9]);
  const refused = new RealtimeHub(clock, { refuse: true }).join("x");
  return refused.joined.then(
    () => assert.fail("refused channel resolved"),
    (error) => assert.equal(error.reason, "unavailable"),
  );
});

// The page ---------------------------------------------------------------------

function drawOn(app, points) {
  const canvas = app.document.getElementById("board").children[0];
  const [first, ...rest] = points;
  canvas.emit("pointerdown", { clientX: first[0], clientY: first[1], pointerId: 1 });
  for (const [x, y] of rest) canvas.emit("pointermove", { clientX: x, clientY: y });
  canvas.emit("pointerup", {});
}

const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("the page draws, streams a live preview, saves one batched stroke and undoes it", async () => {
  const clock = new FakeClock();
  const hub = new RealtimeHub(clock);
  const watcher = hub.join("watcher");
  const seen = [];
  watcher.setListener((bytes) => seen.push(decodeLive(bytes)));
  const peer = new FakePeer("ada", "Ada", { deployer: OWNER });
  peer.joinRealtimeChannel = () => hub.join("ada");
  const app = await loadApp("../yapps/whiteboard/app.js", peer);
  app.flushFrames();
  drawOn(app, [[100, 100], [200, 220], [300, 150], [400, 400]]);
  clock.advance(100);
  assert.ok(seen.length >= 1, "the live preview crossed the channel");
  assert.ok(seen.every((frame) => frame && frame.p.length >= 2));
  await later(850);
  const batches = peer.sent.filter((payload) => payload.kind === "strokes");
  assert.equal(batches.length, 1);
  assert.equal(batches[0].strokes.length, 1);
  assert.ok(byteLength(batches[0]) < 16000);
  // The host hands the page its own update back; then undo takes that stroke back.
  peer.receive(batches[0], { addr: "ada", name: "Ada" });
  app.flushFrames();
  const tools = app.document.getElementById("tools").children;
  const labels = tools.map((node) => nodeText(node));
  assert.equal(labels.includes("Clear"), false, "a member has no clear button");
  tools[2].emit("click");
  const undo = peer.sent.find((payload) => payload.kind === "undo");
  assert.deepEqual(undo.ids, [batches[0].strokes[0].i]);
  app.restore();
});

test("the sender's page can clear; a read-only member cannot draw or clear", async () => {
  const sender = new FakePeer(OWNER, "Owner", { deployer: OWNER });
  const app = await loadApp("../yapps/whiteboard/app.js", sender);
  const clear = app.document.getElementById("tools").children.find((node) => nodeText(node) === "Clear");
  assert.ok(clear);
  clear.emit("click");
  assert.deepEqual(sender.sent.at(-1), { v: 1, kind: "clear", k: 1 });
  app.restore();

  const viewer = new FakePeer("view", "View", { deployer: OWNER, canWrite: false });
  const second = await loadApp("../yapps/whiteboard/app.js", viewer);
  drawOn(second, [[1, 1], [50, 50]]);
  await later(800);
  assert.equal(viewer.sent.length, 0);
  assert.match(nodeText(second.document.getElementById("status")), /read only/);
  second.restore();
});

test("the page keeps drawing when live drawing is refused, and speaks the six languages", async () => {
  const clock = new FakeClock();
  const refused = new RealtimeHub(clock, { refuse: true });
  const peer = new FakePeer("ada", "Ada", { deployer: OWNER });
  peer.joinRealtimeChannel = () => refused.join("ada");
  const app = await loadApp("../yapps/whiteboard/app.js", peer);
  await later(5);
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /Live drawing is off/);
  drawOn(app, [[10, 10], [90, 90]]);
  await later(850);
  assert.equal(peer.sent.filter((payload) => payload.kind === "strokes").length, 1);
  app.restore();
  for (const [language, word] of [["tr", "Beyaz Tahta"], ["de", "Whiteboard"], ["es", "Pizarra"], ["fr", "Tableau"], ["pt-BR", "Quadro"]]) {
    const other = await loadApp("../yapps/whiteboard/app.js", new FakePeer("ada", "Ada", { deployer: OWNER }), language);
    assert.match(nodeText(other.document.getElementById("title")), new RegExp(word));
    other.restore();
  }
});

// Final review: forged epochs, one author's two versions of a stroke, failed sends.

test("a stroke that claims a clear nobody made stays hidden, so the sender's clear still empties the board", () => {
  const state = initialState();
  const send = (payload, sender) => reduce(state, { payload, yappers: { sender: { addr: sender } } }, OWNER);
  send({ v: 1, kind: "strokes", strokes: [stroke("graffiti", 5, { k: 1_000_000_000 })] }, "mallory");
  send({ v: 1, kind: "strokes", strokes: [stroke("ink", 6)] }, "ada");
  assert.deepEqual(visibleStrokes(state).map((s) => s.i), ["ink"]);
  send(createClear(state), OWNER);
  assert.deepEqual(visibleStrokes(state), [], "the clear leaves nothing on the board");
  assert.equal(createUndo(state, "mallory"), null);
  // An honest stroke drawn after a clear shows once that clear is here.
  send({ v: 1, kind: "strokes", strokes: [stroke("next", 7, { k: 2 })] }, "ada");
  assert.deepEqual(visibleStrokes(state), []);
  send({ v: 1, kind: "clear", k: 2 }, OWNER);
  assert.deepEqual(visibleStrokes(state).map((s) => s.i), ["next"]);
});

test("two versions of one stroke from its author settle the same in every arrival order", () => {
  const red = { v: 1, kind: "strokes", strokes: [stroke("x", 5, { c: 1 })] };
  const blue = { v: 1, kind: "strokes", strokes: [stroke("x", 5, { c: 4, w: 3, e: 1 })] };
  const pictures = [[red, blue], [blue, red]].map((order) => {
    const state = initialState();
    for (const payload of order) reduce(state, { payload, yappers: { sender: { addr: "ada" } } });
    return picture(state);
  });
  assert.equal(pictures[0], pictures[1]);
});

test("a stroke whose send failed does not stay on this page only", async () => {
  const peer = new FakePeer("ada", "Ada", { deployer: OWNER });
  const deliverUpdate = peer.sendUpdate.bind(peer);
  peer.sendUpdate = () => {
    throw new Error("webxdc sendUpdate queue is full");
  };
  const app = await loadApp("../yapps/whiteboard/app.js", peer);
  drawOn(app, [[10, 10], [90, 90], [150, 40]]);
  await later(850);
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /could not be sent/);
  peer.sendUpdate = deliverUpdate;
  // Nothing of the lost stroke is left to undo.
  app.document.getElementById("tools").children[2].emit("click");
  assert.equal(peer.sent.some((payload) => payload.kind === "undo"), false);
  app.restore();
});

test("hostile strokes, undos and clears never throw or pollute a prototype", () => {
  const state = initialState();
  const send = (payload, sender = "mallory") => reduce(state, { payload, yappers: { sender: { addr: sender } } }, OWNER);
  for (const payload of [
    null, 5, [], { v: 1, kind: "strokes", strokes: "x" },
    { v: 1, kind: "strokes", strokes: [null, 1, { i: "__proto__", p: [Number.NaN, 5, Infinity, -Infinity] }] },
    { v: 1, kind: "strokes", strokes: [{ i: { a: 1 }, p: [1, 2, 3, 4] }, { i: "k", p: [1, 2, 3, 4], k: Number.NaN, t: "soon" }] },
    { v: 1, kind: "undo", ids: "abc" },
    { v: 1, kind: "undo", ids: [null, 7, "__proto__", "x".repeat(500)] },
    { v: 1, kind: "clear", k: Number.NaN },
  ]) {
    send(payload);
  }
  send({ v: 1, kind: "clear", k: 1e30 }, "mallory");
  assert.equal(state.epoch, 0, "only the sender clears");
  const shown = visibleStrokes(state);
  assert.ok(shown.every((s) => s.p.every((value) => Number.isFinite(value) && value >= 0 && value <= GRID)));
  assert.ok(shown.every((s) => Number.isFinite(s.t) && Number.isFinite(s.k)));
  assert.equal({}.p, undefined);
});
