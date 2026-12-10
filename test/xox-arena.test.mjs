// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  boardPayload,
  createAgain,
  createJoin,
  createMove,
  initialState,
  playable,
  reduce,
  refereeApply,
  refereeInitial,
  selfSeat,
  winnerOf,
} from "../yapps/xox-arena/logic.js";
import { loadApp, nodeText } from "./dom.mjs";
import { FakePeer } from "./host.mjs";

const BOT = "bot";
const MEMBER = "member";

function boardUpdate(board, extra = {}) {
  return {
    payload: {
      v: 1,
      kind: "board",
      board,
      seats: { x: MEMBER, o: BOT },
      turn: "x",
      round: 0,
      ...extra,
    },
    yappers: { sender: { addr: BOT } },
  };
}

test("only the referee bot's board update changes the game", () => {
  const state = initialState();
  const forged = reduce(
    state,
    {
      payload: {
        v: 1,
        kind: "board",
        board: ["x", "x", "x", null, null, null, null, null, null],
        seats: { x: MEMBER, o: BOT },
      },
      yappers: { sender: { addr: MEMBER } },
    },
    BOT
  );
  assert.equal(forged.ready, false);
  const applied = reduce(state, boardUpdate([null, null, null, null, null, null, null, null, null]), BOT);
  assert.equal(applied.ready, true);
  assert.equal(selfSeat(applied, MEMBER), "x");
  assert.equal(playable(applied, MEMBER), true);
  assert.equal(playable(applied, BOT), false);
});

test("a move outside the turn or on a taken cell is not offered", () => {
  let state = reduce(initialState(), boardUpdate(["x", null, null, null, null, null, null, null, null]), BOT);
  assert.equal(createMove(state, 0), null);
  assert.deepEqual(createMove(state, 4), { v: 1, type: "move", kind: "move", cell: 4, round: 0 });
  state = reduce(state, boardUpdate(["x", "o", "x", "x", "o", "o", "o", "x", "x"]), BOT);
  assert.equal(winnerOf(state.board), "draw");
  assert.equal(createMove(state, 0), null);
});

test("the arena app renders the referee board and sends a move", async () => {
  const host = new FakePeer(MEMBER, "Ada", { deployer: BOT });
  const app = await loadApp("../yapps/xox-arena/app.js", host);
  host.receive(boardUpdate([null, null, null, null, null, null, null, null, null]).payload, { addr: BOT, name: "Bot" }, { sequence: 1 });
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /Your turn: x/);
  const cell = app.document.getElementById("board").children[4];
  cell.emit("click");
  assert.deepEqual(host.sent, [{ v: 1, type: "move", kind: "move", cell: 4, round: 0 }]);
  app.restore();
});

test("the referee seats the first two joiners and plays only legal moves", () => {
  let referee = refereeInitial();
  referee = refereeApply(referee, createJoin(), "ada");
  referee = refereeApply(referee, createJoin(), "ada");
  referee = refereeApply(referee, createJoin(), "deniz");
  referee = refereeApply(referee, createJoin(), "late");
  assert.deepEqual(referee.seats, { x: "ada", o: "deniz" });
  const before = referee;
  referee = refereeApply(referee, { v: 1, kind: "move", cell: 0, round: 0 }, "deniz");
  assert.equal(referee, before, "out of turn");
  referee = refereeApply(referee, { v: 1, kind: "move", cell: 0, round: 0 }, "late");
  assert.equal(referee, before, "a spectator never moves");
  for (const [cell, who] of [[0, "ada"], [3, "deniz"], [1, "ada"], [4, "deniz"], [2, "ada"]]) {
    referee = refereeApply(referee, { v: 1, kind: "move", cell, round: 0 }, who);
  }
  assert.equal(referee.result, "x");
  assert.equal(refereeApply(referee, { v: 1, kind: "move", cell: 8, round: 0 }, "deniz"), referee);
});

test("the sender's own page referees and members accept only its board", async () => {
  const HOST = "deniz";
  const sender = new FakePeer(HOST, "Deniz", { deployer: HOST, isHost: true });
  const app = await loadApp("../yapps/xox-arena/app.js", sender);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sender.sent.length, 0, "the referee waits for a stored log first");
  app.runTimers();
  assert.equal(sender.sent.length, 2, "the referee opens the board after its replay, and joins");
  assert.equal(sender.sent[0].kind, "board");
  const deliver = (payload, addr) => sender.receive(payload, { addr, name: addr });
  deliver(sender.sent[0], HOST);
  deliver(createJoin(), "ada");
  assert.deepEqual(sender.sent.at(-1).seats, { x: "ada", o: null });
  deliver(sender.sent.at(-1), HOST);
  deliver(createJoin(), HOST);
  deliver(sender.sent.at(-1), HOST);
  deliver({ v: 1, kind: "board", board: ["x", "x", "x", null, null, null, null, null, null], seats: { x: "ada", o: HOST }, turn: "o", result: "x", round: 0 }, "ada");
  deliver({ v: 1, kind: "move", cell: 4, round: 0 }, "ada");
  const last = sender.sent.at(-1);
  assert.deepEqual(last.board, [null, null, null, null, "x", null, null, null, null]);
  assert.equal(last.turn, "o");
  const count = sender.sent.length;
  deliver({ v: 1, kind: "move", cell: 4, round: 0 }, "ada");
  assert.equal(sender.sent.length, count, "an unchanged board is not published again");
  app.restore();
});

test("a member whose sender never opened the arena sees that the host is away", async () => {
  const member = new FakePeer("ada", "Ada", { deployer: "deniz", deployerName: "Deniz" });
  const app = await loadApp("../yapps/xox-arena/app.js", member, "de");
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /Der Yapp-Host von Deniz ist offline/);
  member.receive(boardPayload(refereeInitial()), { addr: "deniz", name: "Deniz" });
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /Du bist dabei/, "opening the arena takes a free seat");
  assert.deepEqual(member.sent, [createJoin()]);
  app.restore();
});

test("a sibling device of the sender plays as a member and never referees", async () => {
  const sibling = new FakePeer("deniz", "Deniz", { deployer: "deniz", deployerName: "Deniz", isHost: false });
  const app = await loadApp("../yapps/xox-arena/app.js", sibling);
  await Promise.resolve();
  await Promise.resolve();
  sibling.receive(createJoin(), { addr: "ada", name: "Ada" });
  assert.ok(sibling.sent.every((payload) => payload.kind !== "board"), "no board from a sibling device");
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /Deniz's Yapp host is offline/);
  app.restore();
});

// The real host answers `setUpdateListener` at once and delivers the stored log
// later, each update naming the newest stored serial (`info.max_serial`).
function deliverLogged(peer, payload, addr, serial, max) {
  for (const listener of peer.listeners) {
    listener({
      payload,
      yappers: { sender: { addr }, sequence: serial },
      serial,
      info: { serial, max_serial: max, document: "", summary: "", deletion: false },
    });
  }
}

test("a reopened referee waits for its stored log and publishes no board it already published", async () => {
  const HOST = "deniz";
  let referee = refereeInitial();
  const log = [[boardPayload(referee), HOST]];
  for (const [payload, who] of [
    [createJoin(), "ada"],
    [createJoin(), HOST],
    [{ v: 1, kind: "move", cell: 4, round: 0 }, "ada"],
  ]) {
    referee = refereeApply(referee, payload, who);
    log.push([payload, who], [boardPayload(referee), HOST]);
  }
  const reopened = new FakePeer(HOST, "Deniz", { deployer: HOST, isHost: true });
  const app = await loadApp("../yapps/xox-arena/app.js", reopened);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(reopened.sent.filter((p) => p.kind === "board"), [], "no board before the stored log");
  log.forEach(([payload, addr], index) => deliverLogged(reopened, payload, addr, index + 1, log.length));
  app.runTimers();
  assert.deepEqual(reopened.sent.filter((p) => p.kind === "board"), [], "the replay republishes nothing");
  assert.ok(reopened.sent.every((p) => p.kind !== "join"), "a seated host does not join again");
  deliverLogged(reopened, { v: 1, kind: "move", cell: 0, round: 0 }, HOST, log.length + 1, log.length + 1);
  const boards = reopened.sent.filter((p) => p.kind === "board");
  assert.equal(boards.length, 1);
  assert.deepEqual(boards[0].board, ["o", null, null, null, "x", null, null, null, null]);
  app.restore();
});

test("after a result either player may start the next round, with the seats swapped", () => {
  let referee = refereeInitial();
  referee = refereeApply(referee, createJoin(), "ada");
  referee = refereeApply(referee, createJoin(), "deniz");
  assert.equal(refereeApply(referee, createAgain(referee), "ada"), referee, "not before a result");
  for (const [cell, who] of [[0, "ada"], [3, "deniz"], [1, "ada"], [4, "deniz"], [2, "ada"]]) {
    referee = refereeApply(referee, { v: 1, kind: "move", cell, round: 0 }, who);
  }
  assert.equal(referee.result, "x");
  const again = createAgain(referee);
  assert.equal(refereeApply(referee, again, "late"), referee, "a spectator cannot restart");
  const next = refereeApply(referee, again, "deniz");
  assert.equal(next.round, 1);
  assert.equal(next.result, null);
  assert.deepEqual(next.board, Array(9).fill(null));
  assert.deepEqual(next.seats, { x: "deniz", o: "ada" });
  assert.equal(next.turn, "x");
  assert.equal(refereeApply(next, again, "ada"), next, "a second request for the same round changes nothing");
  assert.equal(refereeApply(next, { v: 1, kind: "move", cell: 0, round: 0 }, "deniz"), next, "an old round's move is not played");
  const state = reduce(initialState(), { payload: boardPayload(referee), yappers: { sender: { addr: BOT } } }, BOT);
  assert.deepEqual(createAgain(state), { v: 1, type: "again", kind: "again", round: 0 });
});

test("a seated player sees Play again after a result and sends it", async () => {
  const host = new FakePeer(MEMBER, "Ada", { deployer: BOT });
  const app = await loadApp("../yapps/xox-arena/app.js", host, "tr");
  host.receive(boardUpdate(["x", "x", "x", "o", "o", null, null, null, null], { result: "x" }).payload, { addr: BOT }, { sequence: 1 });
  app.flushFrames();
  const again = app.document.getElementById("again");
  assert.equal(again.hidden, false);
  assert.match(nodeText(again), /Tekrar oyna/);
  again.emit("click");
  assert.deepEqual(host.sent.at(-1), { v: 1, type: "again", kind: "again", round: 0 });
  app.restore();
});

test("hostile requests and boards never throw", () => {
  let referee = refereeInitial();
  for (const junk of [null, 1, "x", [], { v: 1, kind: "move", cell: "4" }, { v: 1, kind: "move", cell: 1e9 }, { v: 1, kind: "again", round: "0" }, { v: 1, kind: "__proto__" }]) {
    referee = refereeApply(referee, junk, "ada");
  }
  assert.deepEqual(referee, refereeInitial());
  let state = initialState();
  for (const junk of [{ v: 1, kind: "board", board: "xxx" }, { v: 1, kind: "board", board: [1, 2, 3, 4, 5, 6, 7, 8, 9], seats: 5, round: -1 }]) {
    state = reduce(state, { payload: junk, yappers: { sender: { addr: BOT } } }, BOT);
  }
  assert.deepEqual(state.board, Array(9).fill(null));
  assert.equal(state.round, 0);
});

test("a page that opens on a full board watches instead of asking for a seat", async () => {
  const member = new FakePeer("late", "Late", { deployer: BOT });
  const app = await loadApp("../yapps/xox-arena/app.js", member);
  member.receive(boardUpdate(Array(9).fill(null)).payload, { addr: BOT });
  app.runTimers();
  app.flushFrames();
  assert.deepEqual(member.sent, []);
  assert.match(nodeText(app.document.getElementById("status")), /You are watching/);
  app.restore();
});
