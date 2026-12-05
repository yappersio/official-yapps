// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  boardPayload,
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
  assert.equal(sender.sent.length, 1, "the referee opens the board after its replay");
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
  assert.match(nodeText(app.document.getElementById("status")), /zu/);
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
