// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import test from "node:test";

import {
  MAX_DICE,
  MAX_PENDING,
  MAX_PENDING_PER_MEMBER,
  MAX_SIDES,
  cleanOptions,
  cleanResult,
  createRequest,
  describe,
  hostDrain,
  hostFold,
  hostInitial,
  initialState,
  makeRandom,
  parseDice,
  reduce,
} from "../yapps/dice/logic.js";
import { loadApp, nodeText } from "./dom.mjs";
import { FakePeer, Network, makeUpdate } from "./host.mjs";

const HOST = "host";
const labels = { heads: "Heads", tails: "Tails", nobody: "Nobody", team: (n) => `Team ${n}` };
const cryptoBytes = (length) => webcrypto.getRandomValues(new Uint8Array(length));
const randomBelow = makeRandom(cryptoBytes);

function sequenceRandom(values) {
  let index = 0;
  return (max) => {
    const value = values[index % values.length] % max;
    index += 1;
    return value;
  };
}

function req(sender, rid, op = "dice", args = {}, name = sender) {
  return makeUpdate(createRequest(op, op === "dice" ? { n: 2, m: 6, ...args } : args, rid, name), { addr: sender }, 1);
}

function resultUpdate(payload, sender = HOST, sequence = 1) {
  return makeUpdate(payload, { addr: sender }, sequence);
}

test("rejection sampling is unbiased and in range", () => {
  const counts = new Array(6).fill(0);
  const rolls = 120_000;
  for (let index = 0; index < rolls; index += 1) counts[randomBelow(6)] += 1;
  for (const count of counts) assert.ok(Math.abs(count / rolls - 1 / 6) < 0.01, `face share ${count / rolls}`);
});

test("makeRandom retries a value in the biased tail", () => {
  const bytes = [
    [255, 255, 255, 255],
    [0, 0, 0, 7],
  ];
  let call = 0;
  const random = makeRandom(() => bytes[Math.min(call++, 1)]);
  assert.equal(random(6), 1);
  assert.throws(() => random(0), RangeError);
  assert.equal(random(1), 0);
});

test("a member accepts results only from the deployer, and only well-formed ones", () => {
  let state = initialState();
  const good = { v: 1, kind: "result", to: "ada", rid: "r1", name: "Ada", op: "dice", n: 2, m: 6, values: [3, 4] };
  state = reduce(state, resultUpdate(good, "mallory"), HOST);
  assert.equal(state.results.length, 0);
  state = reduce(state, resultUpdate(good), HOST);
  assert.equal(state.results.length, 1);
  assert.equal(state.results[0].total, 7);
  // The same result twice is shown once.
  state = reduce(state, resultUpdate(good), HOST);
  assert.equal(state.results.length, 1);
  const bad = [
    { ...good, rid: "b1", values: [3] },
    { ...good, rid: "b2", values: [3, 9] },
    { ...good, rid: "b3", n: 21, values: new Array(21).fill(1) },
    { ...good, rid: "b4", m: 1, values: [1, 1] },
    { ...good, rid: "b5", op: "coin", side: "edge" },
    { ...good, rid: "b6", op: "pick", winner: "" },
    { ...good, rid: "b7", op: "teams", teams: [] },
    { ...good, rid: "b8", to: "" },
    { ...good, rid: "b9", v: 2 },
  ];
  for (const payload of bad) state = reduce(state, resultUpdate(payload), HOST);
  assert.equal(state.results.length, 1);
  assert.equal(cleanResult({ v: 1, kind: "result", to: "a", rid: "x", op: "pick", none: true }).none, true);
});

test("the sender's setup gives the options; only the deployer's first one counts", () => {
  let state = initialState();
  const setup = (options, sequence, sender = HOST) =>
    makeUpdate({ yappersSetup: { title: "Lunch", options } }, { addr: sender }, sequence);
  state = reduce(state, setup(["Pizza", "Sushi"], 2, "mallory"), HOST);
  assert.equal(state.ready, false);
  state = reduce(state, setup(["Pizza", "Sushi", "Pizza", " "], 5), HOST);
  assert.deepEqual(state.options, ["Pizza", "Sushi"]);
  state = reduce(state, setup(["Later"], 9), HOST);
  assert.deepEqual(state.options, ["Pizza", "Sushi"]);
  state = reduce(state, setup(["Earlier"], 3), HOST);
  assert.deepEqual(state.options, ["Earlier"]);
  assert.deepEqual(cleanOptions(new Array(100).fill(0).map((_, i) => `o${i}`)).length, 30);
});

test("a host answers many members once each, and every member sees the same results", () => {
  const network = new Network();
  const host = network.peer(HOST, "Host", { deployer: HOST, isHost: true });
  const members = Array.from({ length: 12 }, (_, index) => network.peer(`m${index}`, `M${index}`, { deployer: HOST }));
  const states = new Map();
  for (const peer of [host, ...members]) {
    states.set(peer, initialState());
    peer.setUpdateListener((update) => states.set(peer, reduce(states.get(peer), update, HOST)));
  }
  const keeper = hostInitial();
  members.forEach((member, index) => {
    member.sendUpdate({ v: 1, kind: "hi", name: `M${index}` });
    member.sendUpdate(createRequest("dice", { n: 3, m: 6 }, `r${index}`, `M${index}`));
    member.sendUpdate(createRequest("coin", {}, `c${index}`, `M${index}`));
  });
  members[0].sendUpdate(createRequest("pick", { members: true }, "pm", "M0"));
  members[1].sendUpdate(createRequest("teams", { members: true, count: 3 }, "tm", "M1"));
  network.deliver(host, "log");
  for (const entry of network.log) hostFold(keeper, makeUpdate(entry.payload, entry.from, entry.sequence), HOST);
  const results = hostDrain(keeper, randomBelow);
  assert.equal(results.length, 12 * 2 + 2);
  for (const result of results) host.sendUpdate(result);
  assert.equal(hostDrain(keeper, randomBelow).length, 0, "nothing is rolled twice");
  const reference = new Set();
  network.deliver(members[0].peer ?? members[0], "log");
  for (const [index, peer] of [host, ...members].entries()) {
    network.deliver(peer, index % 2 ? "reverse" : "log");
    const keys = states.get(peer).results.map((r) => `${r.to}|${r.rid}`).sort().join(",");
    if (index === 0) for (const key of keys.split(",")) reference.add(key);
    assert.equal(keys, [...reference].sort().join(","));
  }
  const teams = states.get(members[2]).results.find((r) => r.op === "teams");
  assert.equal(teams.teams.length, 3);
  assert.equal(teams.teams.flat().length, 12);
  assert.equal(new Set(teams.teams.flat()).size, 12);
  const mine = states.get(members[3]).results.find((r) => r.rid === "r3");
  assert.equal(mine.to, "m3");
  assert.equal(mine.values.length, 3);
});

test("a request names its asker by the verified address, not by anything it claims", () => {
  const keeper = hostInitial();
  hostFold(keeper, makeUpdate({ ...createRequest("coin", {}, "x", "Admin"), to: "boss" }, { addr: "mallory" }, 1), HOST);
  const [result] = hostDrain(keeper, randomBelow);
  assert.equal(result.to, "mallory");
});

test("an offline host answers the waiting requests once when it is back, in order", () => {
  const keeper = hostInitial();
  const log = [
    req("a", "1", "coin"),
    req("b", "2", "dice"),
    req("a", "3", "dice", { n: 1, m: 20 }),
  ];
  for (const update of log) hostFold(keeper, update, HOST);
  const answers = hostDrain(keeper, sequenceRandom([0, 1, 2, 3, 4]));
  assert.deepEqual(answers.map((r) => `${r.to}${r.rid}`), ["a1", "b2", "a3"]);
  assert.equal(answers[0].side, "heads");
  // A second reopen replays the log with the host's own results: nothing left to do.
  const reopened = hostInitial();
  for (const update of log) hostFold(reopened, update, HOST);
  for (const result of answers) hostFold(reopened, resultUpdate(result), HOST);
  assert.equal(hostDrain(reopened, randomBelow).length, 0);
  // A request that arrives after the last result is answered once.
  hostFold(reopened, req("c", "4", "coin"), HOST);
  hostFold(reopened, req("c", "4", "coin"), HOST);
  assert.equal(hostDrain(reopened, randomBelow).length, 1);
  assert.equal(hostDrain(reopened, randomBelow).length, 0);
});

test("a result forged by a member is not a result the host counts as an answer", () => {
  const keeper = hostInitial();
  hostFold(keeper, req("a", "1", "coin"), HOST);
  hostFold(keeper, resultUpdate({ v: 1, kind: "result", to: "a", rid: "1", op: "coin", side: "heads" }, "mallory"), HOST);
  assert.equal(hostDrain(keeper, randomBelow).length, 1);
});

test("pick and teams use the typed options, then the sender's list, then the members", () => {
  const keeper = hostInitial();
  hostFold(keeper, makeUpdate({ hi: 1, v: 1, kind: "hi", name: "Ada" }, { addr: "ada" }, 1), HOST);
  hostFold(keeper, makeUpdate({ v: 1, kind: "hi", name: "Bob" }, { addr: "bob" }, 1), HOST);
  hostFold(keeper, makeUpdate({ yappersSetup: { options: ["Pizza", "Sushi"] } }, { addr: HOST }, 1), HOST);
  hostFold(keeper, req("ada", "1", "pick", { options: ["Only"] }, "Ada"), HOST);
  hostFold(keeper, req("ada", "2", "pick", {}, "Ada"), HOST);
  hostFold(keeper, req("ada", "3", "pick", { members: true }, "Ada"), HOST);
  const [typed, listed, member] = hostDrain(keeper, randomBelow);
  assert.equal(typed.winner, "Only");
  assert.ok(["Pizza", "Sushi"].includes(listed.winner));
  assert.ok(["Ada", "Bob"].includes(member.winner));
  const empty = hostInitial();
  hostFold(empty, req("ada", "1", "pick", {}, ""), HOST);
  const [nobody] = hostDrain(empty, randomBelow);
  assert.equal(nobody.none, true);
  assert.equal(describe(nobody, labels), "Nobody");
});

test("bounds: pending per member and overall, dice limits, request shape", () => {
  const keeper = hostInitial();
  for (let index = 0; index < 50; index += 1) hostFold(keeper, req("flooder", `f${index}`, "coin"), HOST);
  assert.equal(keeper.pending.length, MAX_PENDING_PER_MEMBER);
  for (let index = 0; index < MAX_PENDING * 2; index += 1) hostFold(keeper, req(`u${index}`, "1", "coin"), HOST);
  assert.equal(keeper.pending.length, MAX_PENDING);
  const oversized = req("a", "z", "dice", {});
  oversized.payload.n = 1_000_000;
  const fresh = hostInitial();
  hostFold(fresh, oversized, HOST);
  assert.equal(hostDrain(fresh, randomBelow).length, 0);
  const clamped = createRequest("dice", { n: 999, m: 99999 }, "q");
  assert.equal(clamped.n, 1);
  assert.equal(clamped.m, 6);
  assert.equal(createRequest("dice", { n: MAX_DICE, m: MAX_SIDES }, "q").n, MAX_DICE);
  assert.deepEqual(parseDice("3d6"), { n: 3, m: 6 });
  assert.deepEqual(parseDice("d20"), { n: 1, m: 20 });
  assert.equal(parseDice("0d6"), null);
  assert.equal(parseDice("2d1"), null);
  assert.equal(parseDice("21d6"), null);
  assert.equal(parseDice("hello"), null);
  const noRid = hostInitial();
  hostFold(noRid, makeUpdate({ v: 1, kind: "req", op: "coin" }, { addr: "a" }, 1), HOST);
  hostFold(noRid, makeUpdate({ v: 1, kind: "req", op: "nuke", rid: "1" }, { addr: "a" }, 1), HOST);
  hostFold(noRid, { payload: { v: 1, kind: "req", op: "coin", rid: "1" } }, HOST);
  assert.equal(noRid.pending.length, 0);
});

// The page ---------------------------------------------------------------------

test("a member's page asks, shows the result with who asked, and says the host is offline", async () => {
  const peer = new FakePeer("ada", "Ada", { deployer: HOST, deployerName: "Host" });
  const app = await loadApp("../yapps/dice/app.js", peer);
  app.flushFrames();
  assert.equal(peer.sent[0].kind, "hi");
  app.document.getElementById("coin").emit("click");
  assert.equal(peer.sent[1].kind, "req");
  assert.equal(peer.sent[1].op, "coin");
  const realNow = Date.now;
  Date.now = () => realNow() + 5000;
  try {
    peer.receive({ v: 1, kind: "hi", name: "Bob" }, { addr: "bob" });
    app.flushFrames();
    assert.match(nodeText(app.document.getElementById("away")), /Host's Yapp host is offline/);
  } finally {
    Date.now = realNow;
  }
  const rid = peer.sent[1].rid;
  // A forged result from a member is ignored; the host's own is shown.
  peer.receive({ v: 1, kind: "result", to: "ada", rid, op: "coin", side: "tails" }, { addr: "mallory", name: "M" });
  app.flushFrames();
  assert.equal(nodeText(app.document.getElementById("log")), "");
  peer.receive({ v: 1, kind: "result", to: "ada", rid, name: "Ada", op: "coin", side: "tails" }, { addr: HOST, name: "Host" });
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("log")), /You askedTails/);
  assert.equal(app.document.getElementById("away").hidden, true);
  app.document.getElementById("dice-custom").value = "nonsense";
  app.document.getElementById("roll").emit("click");
  assert.match(nodeText(app.document.getElementById("status")), /3d6/);
  app.restore();
});

test("the host's page answers each request once, only after the replay, and not twice on reopen", async () => {
  const peer = new FakePeer(HOST, "Host", { deployer: HOST, isHost: true });
  const app = await loadApp("../yapps/dice/app.js", peer);
  const send = (payload, sender, serial, max) => {
    for (const listener of peer.listeners) {
      listener({
        payload,
        yappers: { sender: { addr: sender }, sequence: serial },
        info: { serial, max_serial: max, document: "", summary: "", deletion: false },
      });
    }
  };
  // The log is still replaying: serial 1 of 3.
  send(createRequest("coin", {}, "r1", "Ada"), "ada", 1, 3);
  send(createRequest("dice", { n: 2, m: 6 }, "r2", "Bob"), "bob", 2, 3);
  const results = () => peer.sent.filter((payload) => payload.kind === "result");
  assert.equal(results().length, 0, "nothing is answered while the log replays");
  send(createRequest("coin", {}, "r3", "Cy"), "cy", 3, 3);
  assert.deepEqual(results().map((r) => `${r.to}:${r.rid}`), ["ada:r1", "bob:r2", "cy:r3"]);
  // The host's own results come back through the listener: nothing more is sent.
  for (const [index, result] of results().entries()) send(result, HOST, 4 + index, 6);
  assert.equal(results().length, 3);
  app.restore();

  const reopened = new FakePeer(HOST, "Host", { deployer: HOST, isHost: true });
  await loadApp("../yapps/dice/app.js", reopened);
  const replay = [
    [createRequest("coin", {}, "r1", "Ada"), "ada"],
    ...results().map((result) => [result, HOST]),
  ];
  replay.forEach(([payload, sender], index) => {
    for (const listener of reopened.listeners) {
      listener({
        payload,
        yappers: { sender: { addr: sender }, sequence: index + 1 },
        info: { serial: index + 1, max_serial: replay.length, document: "", summary: "", deletion: false },
      });
    }
  });
  assert.equal(reopened.sent.filter((payload) => payload.kind === "result").length, 0);
});

test("a sibling device and a read-only member never draw", async () => {
  for (const options of [{ isHost: false }, { isHost: true, canWrite: false }]) {
    const peer = new FakePeer("sib", "Sib", { deployer: "sib", ...options });
    const app = await loadApp("../yapps/dice/app.js", peer);
    app.runTimers();
    for (const listener of peer.listeners) {
      listener({
        payload: createRequest("coin", {}, "r1", "Ada"),
        yappers: { sender: { addr: "ada" }, sequence: 1 },
        info: { serial: 1, max_serial: 1, document: "", summary: "", deletion: false },
      });
    }
    assert.equal(peer.sent.filter((payload) => payload.kind === "result").length, 0);
    app.restore();
  }
});

test("the page speaks the six languages", async () => {
  for (const [language, word] of [["tr", "Zar"], ["de", "Würfel"], ["es", "Dados"], ["fr", "Dés"], ["pt-BR", "Dados"]]) {
    const peer = new FakePeer("ada", "Ada", { deployer: HOST });
    const app = await loadApp("../yapps/dice/app.js", peer, language);
    assert.match(nodeText(app.document.getElementById("dice-title")), new RegExp(word));
    app.restore();
  }
});

test("a stored log that starts after the host's wait still answers nothing twice", async () => {
  const peer = new FakePeer(HOST, "Host", { deployer: HOST, isHost: true });
  const app = await loadApp("../yapps/dice/app.js", peer);
  // The wait for a log ran out before the host delivered it.
  app.runTimers();
  const answered = { v: 1, kind: "result", to: "ada", rid: "r1", name: "Ada", op: "coin", side: "heads" };
  const log = [
    [createRequest("coin", {}, "r1", "Ada"), "ada"],
    [answered, HOST],
    [createRequest("coin", {}, "r2", "Bob"), "bob"],
  ];
  log.forEach(([payload, sender], index) => {
    for (const listener of peer.listeners) {
      listener({
        payload,
        yappers: { sender: { addr: sender }, sequence: index + 1 },
        info: { serial: index + 1, max_serial: log.length, document: "", summary: "", deletion: false },
      });
    }
  });
  const results = peer.sent.filter((payload) => payload.kind === "result");
  assert.deepEqual(results.map((r) => `${r.to}:${r.rid}`), ["bob:r2"]);
  app.restore();
});

test("a member says hi once per device and name, and request ids do not repeat across opens", async () => {
  const stored = new Map();
  globalThis.localStorage = {
    getItem: (key) => (stored.has(key) ? stored.get(key) : null),
    setItem: (key, value) => stored.set(key, String(value)),
  };
  try {
    const rids = new Set();
    for (let open = 0; open < 3; open += 1) {
      const peer = new FakePeer("ada", "Ada", { deployer: HOST });
      const app = await loadApp("../yapps/dice/app.js", peer);
      assert.equal(peer.sent.filter((payload) => payload.kind === "hi").length, open === 0 ? 1 : 0);
      app.document.getElementById("coin").emit("click");
      const rid = peer.sent.at(-1).rid;
      assert.ok(rid.length >= 10 && rid.length <= 24, rid);
      rids.add(rid);
      app.restore();
    }
    assert.equal(rids.size, 3);
    const renamed = new FakePeer("ada", "Ada L.", { deployer: HOST });
    const app = await loadApp("../yapps/dice/app.js", renamed);
    assert.equal(renamed.sent.filter((payload) => payload.kind === "hi").length, 1, "a new name is said again");
    app.restore();
  } finally {
    delete globalThis.localStorage;
  }
});
