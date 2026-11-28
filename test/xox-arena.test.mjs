// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  createMove,
  initialState,
  playable,
  reduce,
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
