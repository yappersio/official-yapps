// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  canVote,
  initialState,
  reduce,
  results,
  withChoice,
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

test("a ballot is the caller's own choice and never changes the counts", () => {
  let state = reduce(initialState(), pollUpdate(), BOT);
  assert.equal(canVote(state), true);
  state = withChoice(state, "b");
  assert.equal(state.localVote, "b");
  assert.equal(state.total, 3, "the page never counts its own ballot");
  assert.equal(canVote(state), true, "a choice may be changed until the close");
});

test("the poll app asks the bot privately and publishes no ballot", async () => {
  const host = new FakePeer(MEMBER, "Ada", {
    deployer: BOT,
    host: {
      call: (method, params) => {
        assert.equal(method, "vote");
        assert.deepEqual(params, { option: "a" });
        return Promise.resolve({ option: "a" });
      },
    },
  });
  const app = await loadApp("../yapps/poll/app.js", host);
  host.receive(pollUpdate().payload, { addr: BOT, name: "Bot" }, { sequence: 1 });
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("question")), /Lunch/);
  const firstRow = app.document.getElementById("options").children[0];
  assert.match(nodeText(firstRow), /Pizza/);
  firstRow.children[0].emit("click");
  await Promise.resolve();
  await Promise.resolve();
  app.flushFrames();
  assert.deepEqual(host.sent, [], "no public vote update");
  assert.match(nodeText(app.document.getElementById("status")), /Your vote: Pizza/);
  app.restore();
});
