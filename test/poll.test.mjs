// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  canVote,
  createVote,
  initialState,
  myChoices,
  pollFromSetup,
  reduce,
  results,
  voterCount,
  withChoice,
} from "../yapps/poll/logic.js";
import { loadApp, nodeText } from "./dom.mjs";
import { FakePeer } from "./host.mjs";

const BOT = "bot";
const SENDER = "sender";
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

function setupUpdate(mode = "single", from = SENDER, sequence = 1) {
  return {
    payload: { yappersSetup: { question: "Lunch?", options: ["Pizza", "Salad", "Soup"], mode } },
    yappers: { sender: { addr: from, device: "d1" }, sequence },
  };
}

function vote(from, choices, at, sequence = 1, device = "d1") {
  return {
    payload: { v: 1, kind: "vote", choices, at },
    yappers: { sender: { addr: from, device }, sequence },
  };
}

test("only the deployer's setup update sets the poll up", () => {
  const forged = reduce(initialState(), setupUpdate("single", MEMBER), SENDER);
  assert.equal(forged.ready, false);
  const state = reduce(initialState(), setupUpdate(), SENDER);
  assert.equal(state.mode, "setup");
  assert.equal(state.question, "Lunch?");
  assert.deepEqual(state.options.map((option) => option.id), ["o0", "o1", "o2"]);
  assert.equal(pollFromSetup({ question: "Q", options: ["only one"] }), null);
  assert.equal(pollFromSetup({ question: " ", options: ["a", "b"] }), null);
  // A bot's count update never mixes into a set-up poll.
  assert.equal(reduce(state, pollUpdate(), SENDER).mode, "setup");
});

test("each member's newest vote counts, whatever the arrival order", () => {
  const updates = [
    setupUpdate(),
    vote(MEMBER, ["o0"], 100, 1),
    vote(MEMBER, ["o1"], 200, 2),
    vote("other", ["o1"], 150, 1),
    vote("other", ["o2"], 150, 1, "d2"),
  ];
  const forward = updates.reduce((state, update) => reduce(state, update, SENDER), initialState());
  const backward = [...updates].reverse().reduce((state, update) => reduce(state, update, SENDER), initialState());
  for (const state of [forward, backward]) {
    assert.deepEqual(results(state).map((option) => option.count), [0, 1, 1]);
    assert.equal(voterCount(state), 2);
    assert.deepEqual(myChoices(state, MEMBER), ["o1"]);
    assert.deepEqual(myChoices(state, "other"), ["o2"]);
  }
});

test("a single-answer poll does not count a vote for several, nor an unknown answer", () => {
  let state = reduce(initialState(), setupUpdate("single"), SENDER);
  state = reduce(state, vote(MEMBER, ["o0", "o1"], 1), SENDER);
  state = reduce(state, vote("other", ["o9"], 1), SENDER);
  assert.equal(voterCount(state), 0);
  let multi = reduce(initialState(), setupUpdate("multiple"), SENDER);
  multi = reduce(multi, vote(MEMBER, ["o0", "o1"], 1), SENDER);
  assert.deepEqual(results(multi).map((option) => option.count), [1, 1, 0]);
  assert.equal(results(multi)[0].percent, 100);
});

test("a vote moves, toggles and takes back", () => {
  let state = reduce(initialState(), setupUpdate("single"), SENDER);
  assert.deepEqual(createVote(state, MEMBER, "o1", 5), { v: 1, kind: "vote", choices: ["o1"], at: 5 });
  state = reduce(state, vote(MEMBER, ["o1"], 5), SENDER);
  assert.deepEqual(createVote(state, MEMBER, "o1", 6).choices, []);
  assert.deepEqual(createVote(state, MEMBER, "o2", 6).choices, ["o2"]);
  let multi = reduce(initialState(), setupUpdate("multiple"), SENDER);
  multi = reduce(multi, vote(MEMBER, ["o0"], 5), SENDER);
  assert.deepEqual(createVote(multi, MEMBER, "o2", 6).choices, ["o0", "o2"]);
  assert.equal(createVote(multi, MEMBER, "o7", 6), null);
});

test("a bot poll: only the deployer's poll updates change the state", () => {
  const state = initialState();
  const forged = reduce(state, pollUpdate(), MEMBER, true);
  assert.equal(forged.ready, false);
  const applied = reduce(state, pollUpdate(), BOT, true);
  assert.equal(applied.question, "Lunch?");
  assert.deepEqual(results(applied), [
    { id: "a", text: "Pizza", count: 2, percent: 67 },
    { id: "b", text: "Salad", count: 1, percent: 33 },
  ]);
  const closed = reduce(applied, pollUpdate({ a: 9, b: 1 }, true), BOT, true);
  assert.equal(closed.closed, true);
  assert.equal(closed.total, 10);
  const chosen = withChoice(applied, "b");
  assert.equal(chosen.localVote, "b");
  assert.equal(chosen.total, 3, "the page never counts its own ballot");
  assert.equal(canVote(chosen), true);
});

test("a person who sent the poll cannot publish counts as if a bot ran it", () => {
  // The deployer is a person: the host does not mark it a bot.
  const forged = reduce(initialState(), pollUpdate({ a: 99, b: 0 }), BOT, false);
  assert.equal(forged.ready, false);
  assert.equal(forged.mode, initialState().mode);
  // Set up and voted on, the person's forged counts still change nothing.
  let state = reduce(initialState(), setupUpdate("single", BOT), BOT, false);
  state = reduce(state, vote(MEMBER, ["o1"], 1), BOT, false);
  state = reduce(state, pollUpdate({ a: 99, b: 0 }, true), BOT, false);
  assert.equal(state.mode, "setup");
  assert.equal(state.closed, false);
  assert.equal(voterCount(state), 1);
});

test("app: a person's forged poll update is ignored; members vote in the open", async () => {
  const host = new FakePeer(MEMBER, "Ada", { deployer: SENDER, deployerName: "Deniz", deployerIsBot: false });
  const app = await loadApp("../yapps/poll/app.js", host);
  host.receive({ ...pollUpdate({ a: 99, b: 0 }, true).payload }, { addr: SENDER, name: "Deniz" }, { sequence: 1 });
  app.flushFrames();
  assert.doesNotMatch(nodeText(app.document.getElementById("question")), /Lunch/);
  host.receive(setupUpdate().payload, { addr: SENDER, name: "Deniz" }, { sequence: 2 });
  app.flushFrames();
  app.document.getElementById("options").children[0].children[0].emit("click");
  assert.equal(host.sent.at(-1).kind, "vote", "a public vote, not a host call");
  app.restore();
});

test("before its setup the poll names the sender whose host is away", async () => {
  const host = new FakePeer(MEMBER, "Ada", { deployer: SENDER, deployerName: "Deniz" });
  const app = await loadApp("../yapps/poll/app.js", host);
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("empty")), /Deniz's Yapp host is offline/);
  app.restore();
  const turkish = await loadApp("../yapps/poll/app.js", host, "tr-TR");
  assert.match(nodeText(turkish.document.getElementById("empty")), /Deniz adlı kişinin Yapp sunucusu çevrimdışı/);
  turkish.restore();
});

test("a set-up poll sends a shared vote", async () => {
  const host = new FakePeer(MEMBER, "Ada", { deployer: SENDER });
  const app = await loadApp("../yapps/poll/app.js", host);
  host.receive(setupUpdate().payload, { addr: SENDER, name: "Deniz" }, { sequence: 1 });
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("question")), /Lunch/);
  app.document.getElementById("options").children[1].children[0].emit("click");
  assert.equal(host.sent.length, 1);
  assert.equal(host.sent[0].kind, "vote");
  assert.deepEqual(host.sent[0].choices, ["o1"]);
  host.receive(host.sent[0], { addr: MEMBER, name: "Ada" });
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /Your vote: Salad · 1 vote/);
  app.restore();
});

test("a bot poll asks the bot privately and publishes no ballot", async () => {
  const host = new FakePeer(MEMBER, "Ada", {
    deployer: BOT,
    deployerIsBot: true,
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

function voteFrom(addr, device, sequence, at, choices) {
  return {
    payload: { v: 1, kind: "vote", choices, at },
    yappers: { sender: { addr, device }, sequence },
  };
}

test("a member's later vote from the same device wins even when its clock went back", () => {
  const setup = {
    payload: { yappersSetup: { question: "Lunch?", options: ["Pizza", "Salad"], mode: "single" } },
    yappers: { sender: { addr: SENDER, device: "s" }, sequence: 1 },
  };
  const first = voteFrom(MEMBER, "d1", 2, 9_000, ["o0"]);
  const second = voteFrom(MEMBER, "d1", 3, 1_000, ["o1"]);
  for (const order of [[setup, first, second], [second, setup, first], [first, second, setup]]) {
    const state = order.reduce((held, update) => reduce(held, update, SENDER), initialState());
    assert.deepEqual(myChoices(state, MEMBER), ["o1"]);
    assert.equal(voterCount(state), 1);
  }
});

test("votes from two devices of one member settle the same in every arrival order", () => {
  const setup = {
    payload: { yappersSetup: { question: "Lunch?", options: ["Pizza", "Salad", "Soup"], mode: "single" } },
    yappers: { sender: { addr: SENDER, device: "s" }, sequence: 1 },
  };
  const updates = [
    setup,
    voteFrom(MEMBER, "phone", 2, 5_000, ["o0"]),
    voteFrom(MEMBER, "desk", 7, 4_000, ["o1"]),
    voteFrom(MEMBER, "phone", 3, 1_000, ["o2"]),
    voteFrom(MEMBER, "desk", 8, 6_000, ["o1"]),
  ];
  const outcomes = new Set();
  const permute = (items) =>
    items.length <= 1 ? [items] : items.flatMap((item, index) => permute([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]));
  for (const order of permute(updates)) {
    const state = order.reduce((held, update) => reduce(held, update, SENDER), initialState());
    outcomes.add(JSON.stringify(myChoices(state, MEMBER)));
  }
  assert.deepEqual([...outcomes], ['["o1"]']);
});

test("hostile votes and setups never throw or count", () => {
  let state = reduce(initialState(), {
    payload: { yappersSetup: { question: "Q", options: ["A", "B"] } },
    yappers: { sender: { addr: SENDER }, sequence: 1 },
  }, SENDER);
  for (const payload of [null, 5, { v: 1, kind: "vote", choices: "o0" }, { v: 1, kind: "vote", choices: [{}, "o9", "__proto__"], at: "x" }, { v: 1, kind: "vote", choices: ["o0", "o1"], at: NaN }]) {
    state = reduce(state, { payload, yappers: { sender: { addr: "x" }, sequence: 2 } }, SENDER);
  }
  assert.equal(voterCount(state), 0);
  assert.deepEqual(results(state).map((row) => row.count), [0, 0]);
  const forged = reduce(state, { payload: { yappersSetup: { question: "Forged", options: ["X", "Y"] } }, yappers: { sender: { addr: MEMBER }, sequence: 0 } }, SENDER);
  assert.equal(forged.question, "Q");
});
