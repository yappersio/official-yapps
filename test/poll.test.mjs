// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  canVote,
  createVote,
  initialState,
  markVoted,
  reduce,
  results,
} from "../yapps/poll/logic.js";
import { loadApp, nodeText } from "./dom.mjs";
import { FakePeer } from "./host.mjs";

const BOT = "bot";
const MEMBER = "member";

function pollUpdate(counts = { a: 2, b: 1 }, closed = false) {
  return {
    payload: {
      v: 1,
      kind: "poll",
      question: "Lunch?",
      options: [
        { id: "a", text: "Pizza" },
        { id: "b", text: "Salad" },
      ],
      counts,
      closed,
      ends_at_ms: 1_800_000_060_000,
    },
    yappers: { sender: { addr: BOT } },
  };
}

test("only the deployer's poll updates change the state", () => {
  const state = initialState();
  const forged = reduce(state, pollUpdate(), MEMBER);
  assert.equal(forged.ready, false);
  const applied = reduce(state, pollUpdate(), BOT);
  assert.equal(applied.question, "Lunch?");
  assert.deepEqual(results(applied), [
    { id: "a", text: "Pizza", count: 2, percent: 67 },
    { id: "b", text: "Salad", count: 1, percent: 33 },
  ]);
  const closed = reduce(applied, pollUpdate({ a: 9, b: 1 }, true), BOT);
  assert.equal(closed.closed, true);
  assert.equal(closed.total, 10);
});

test("a vote is a request, and one local vote marks the page", () => {
  let state = reduce(initialState(), pollUpdate(), BOT);
  assert.equal(canVote(state), true);
  assert.deepEqual(createVote("b"), { v: 1, type: "vote", kind: "vote", option: "b" });
  state = markVoted(state, "b");
  assert.equal(canVote(state), false);
  assert.equal(state.total, 3);
});

test("the poll app shows the counts and sends one vote", async () => {
  const host = new FakePeer(MEMBER, "Ada", { deployer: BOT });
  const app = await loadApp("../yapps/poll/app.js", host);
  host.receive(pollUpdate().payload, { addr: BOT, name: "Bot" }, { sequence: 1 });
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("question")), /Lunch/);
  const firstRow = app.document.getElementById("options").children[0];
  assert.match(nodeText(firstRow), /Pizza/);
  firstRow.children[0].emit("click");
  assert.deepEqual(host.sent, [{ v: 1, type: "vote", kind: "vote", option: "a" }]);
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /Your vote: Pizza/);
  app.restore();
});
