// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  CLAIM_COOLDOWN_MS,
  createClaim,
  initialState,
  keeperAbsorb,
  keeperClaim,
  keeperInitial,
  keeperRevisions,
  LEDGER_CHUNK,
  publicBalance,
  reduce,
  topBalances,
  withBalance,
} from "../yapps/boncuk/logic.js";
import { loadApp, nodeText } from "./dom.mjs";
import { FakePeer } from "./host.mjs";

const BOT = "bot";
const MEMBER = "member";

function ledgerUpdate() {
  return {
    payload: {
      v: 1,
      kind: "ledger",
      total: 5,
      claims: 3,
      balances: { member: 3, other: 2 },
      last: { addr: "member", name: "Ada", amount: 1 },
    },
    yappers: { sender: { addr: BOT } },
  };
}

test("only the deployer's ledger update changes the ledger", () => {
  const state = initialState();
  const forged = reduce(state, ledgerUpdate(), MEMBER);
  assert.equal(forged.ready, false);
  const applied = reduce(state, ledgerUpdate(), BOT);
  assert.equal(applied.total, 5);
  assert.equal(publicBalance(applied, MEMBER), 3);
  assert.deepEqual(topBalances(applied), [
    { addr: "member", count: 3 },
    { addr: "other", count: 2 },
  ]);
  assert.equal(createClaim().kind, "claim");
  assert.equal(createClaim().type, "claim");
  assert.equal(withBalance(applied, { balance: 7 }).balance, 7);
});

test("the app claims a bead and shows the private balance from the bot", async () => {
  const host = new FakePeer(MEMBER, "Ada", {
    deployer: BOT,
    host: { call: (method, params) => {
      assert.equal(method, "balance");
      assert.deepEqual(params, {});
      return Promise.resolve({ balance: 4 });
    } },
  });
  const app = await loadApp("../yapps/boncuk/app.js", host);
  host.receive(ledgerUpdate().payload, { addr: BOT, name: "Bot" }, { sequence: 1 });
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /5 beads claimed/);
  app.document.getElementById("claim").emit("click");
  assert.equal(host.sent[0].kind, "claim");
  app.document.getElementById("show").emit("click");
  await Promise.resolve();
  await Promise.resolve();
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("private")), /Your balance: 4/);
  app.restore();
});

function claimAt(at, name = "") {
  return createClaim(name, at);
}

test("the keeper counts each claim once, at its own time, and resumes from its revisions", () => {
  const keeper = keeperInitial();
  keeperClaim(keeper, claimAt(1_000, "Ada"), "ada", 1, 1_000);
  keeperClaim(keeper, claimAt(2_000, "Ada"), "ada", 2, 2_000);
  keeperClaim(keeper, claimAt(2_000, "Can"), "can", 3, 2_000);
  keeperClaim(keeper, claimAt(1_000 + CLAIM_COOLDOWN_MS, "Ada"), "ada", 4, 1_000 + CLAIM_COOLDOWN_MS);
  assert.deepEqual(keeper.balances, { ada: 2, can: 1 });
  assert.equal(keeper.total, 3);
  keeperClaim(keeper, claimAt(99_000), "ada", 4, 99_000);
  assert.equal(keeper.total, 3, "an applied serial is never counted again");
  const revisions = keeperRevisions(keeper, 20_000);
  assert.equal(revisions.length, 1);
  assert.equal(revisions[0].upto, 4);
  assert.deepEqual(keeperRevisions(keeper, 20_000), [], "nothing changed, nothing published");
  const resumed = keeperInitial();
  for (const revision of revisions) keeperAbsorb(resumed, revision);
  assert.deepEqual(resumed.balances, keeper.balances);
  assert.equal(resumed.upto, 4);
  assert.equal(resumed.at, 20_000);
  keeperClaim(resumed, claimAt(5_000), "ada", 3, 99_000);
  assert.equal(resumed.total, 3, "a claim at or below upto stays applied once");
});

test("claims made while the keeper was away each count at their own time", () => {
  const keeper = keeperInitial();
  keeperClaim(keeper, claimAt(1_000), "ada", 1, 1_000);
  keeperRevisions(keeper, 1_000);
  // The keeper is away from 1 s to 100 s. Ada claims every 15 s; Can claims twice in a row.
  const away = [
    [claimAt(16_000), "ada", 2],
    [claimAt(31_000), "ada", 3],
    [claimAt(46_000), "ada", 4],
    [claimAt(50_000), "can", 5],
    [claimAt(52_000), "can", 6],
  ];
  for (const [claim, who, serial] of away) keeperClaim(keeper, claim, who, serial, 100_000);
  assert.equal(keeper.balances.ada, 4, "every claim Ada made 15 s apart counts");
  assert.equal(keeper.balances.can, 1, "Can's second claim was inside the cooldown");
});

test("a claimer cannot backdate past the keeper's last published point nor post-date past now", () => {
  const keeper = keeperInitial();
  keeperRevisions(keeper, 100_000);
  // Ten claims at once, each claiming a time 15 s apart before the keeper's last point.
  for (let index = 0; index < 10; index += 1) {
    keeperClaim(keeper, claimAt(index * CLAIM_COOLDOWN_MS), "mallory", index + 1, 101_000);
  }
  assert.equal(keeper.balances.mallory, 1, "all bounded to [100 s, 101 s]: one bead");
  // Times in the future are read as now, so they buy nothing either.
  for (let index = 0; index < 5; index += 1) {
    keeperClaim(keeper, claimAt(1e12 + index * CLAIM_COOLDOWN_MS), "eve", 20 + index, 102_000);
  }
  assert.equal(keeper.balances.eve, 1);
});

test("a large ledger goes out in revisions and every peer folds them in any order", () => {
  const keeper = keeperInitial();
  const members = LEDGER_CHUNK * 2 + 7;
  for (let index = 0; index < members; index += 1) {
    keeperClaim(keeper, claimAt(1_000), `m${String(index).padStart(4, "0")}`, index + 1, 1_000);
  }
  const revisions = keeperRevisions(keeper, 2_000);
  assert.equal(revisions.length, 3);
  for (const revision of revisions) assert.ok(JSON.stringify(revision).length < 16_000);
  const deliver = (order) =>
    order.reduce(
      (state, revision) => reduce(state, { payload: revision, yappers: { sender: { addr: "deniz" } } }, "deniz"),
      initialState()
    );
  const forward = deliver(revisions);
  const backward = deliver([...revisions].reverse());
  for (const state of [forward, backward]) {
    assert.equal(Object.keys(state.balances).length, members);
    assert.equal(state.total, members);
  }
  // A later revision of one member wins over the earlier one whatever arrives first.
  keeperClaim(keeper, claimAt(1_000 + CLAIM_COOLDOWN_MS), "m0000", members + 1, 20_000);
  const [later] = keeperRevisions(keeper, 20_000);
  assert.deepEqual(later.balances, { m0000: 2 });
  const state = deliver([later, ...revisions]);
  assert.equal(publicBalance(state, "m0000"), 2);
  assert.equal(state.total, members + 1);
});

test("only the sending device keeps the ledger; members accept only the deployer's", async () => {
  const HOST = "deniz";
  const sender = new FakePeer(HOST, "Deniz", { deployer: HOST, isHost: true });
  const app = await loadApp("../yapps/boncuk/app.js", sender);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sender.sent.length, 0, "the keeper waits for a stored log first");
  app.runTimers();
  assert.equal(sender.sent.length, 1, "the keeper opens the ledger after its replay");
  assert.equal(sender.sent[0].kind, "ledger");
  sender.receive(sender.sent[0], { addr: HOST, name: "Deniz" });
  sender.receive({ v: 1, kind: "ledger", rev: 99, total: 99, claims: 99, balances: { ada: 99 } }, { addr: "ada", name: "Ada" });
  sender.receive(createClaim("Ada"), { addr: "ada", name: "Ada" });
  const ledger = sender.sent.at(-1);
  assert.deepEqual(ledger.balances, { ada: 1 });
  assert.equal(ledger.total, 1);
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /^0 beads claimed/, "the forged ledger is ignored");
  app.restore();

  // The same account on a sibling device: a member, never a keeper.
  const sibling = new FakePeer(HOST, "Deniz", { deployer: HOST, isHost: false });
  const other = await loadApp("../yapps/boncuk/app.js", sibling);
  await Promise.resolve();
  await Promise.resolve();
  sibling.receive(createClaim("Ada"), { addr: "ada", name: "Ada" });
  assert.deepEqual(sibling.sent, [], "a sibling device publishes no ledger");
  other.restore();
});

test("a member sees that the sender's host is away and reads its balance from the ledger", async () => {
  const member = new FakePeer("ada", "Ada", { deployer: "deniz", deployerName: "Deniz" });
  const app = await loadApp("../yapps/boncuk/app.js", member, "fr");
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /L'hôte de la Yapp de Deniz est hors ligne/);
  member.receive({ v: 1, kind: "ledger", rev: 1, total: 2, claims: 2, balances: { ada: 2 }, last: null, upto: 3, at: 1 }, { addr: "deniz", name: "Deniz" });
  app.flushFrames();
  app.document.getElementById("show").emit("click");
  assert.match(nodeText(app.document.getElementById("private")), /Ton solde : 2/);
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

test("a reopened keeper waits for its stored log and never republishes a fresh ledger", async () => {
  const HOST = "deniz";
  const now = Date.now();
  const keeper = keeperInitial();
  const [first] = keeperRevisions(keeper, now - 60_000);
  const claim = createClaim("Ada", now - 50_000);
  keeperClaim(keeper, claim, "ada", 2, now - 50_000, "Ada");
  const [second] = keeperRevisions(keeper, now - 50_000);
  const log = [
    [first, HOST],
    [claim, "ada"],
    [second, HOST],
  ];

  const reopened = new FakePeer(HOST, "Deniz", { deployer: HOST, isHost: true });
  const app = await loadApp("../yapps/boncuk/app.js", reopened);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(reopened.sent, [], "nothing is published before the stored log arrives");
  log.forEach(([payload, addr], index) => deliverLogged(reopened, payload, addr, index + 1, log.length));
  assert.deepEqual(reopened.sent, [], "the stored log needs no new revision");
  app.runTimers();
  assert.deepEqual(reopened.sent, [], "the fallback timer publishes nothing once caught up");
  deliverLogged(reopened, createClaim("Bob"), "bob", 4, 4);
  assert.equal(reopened.sent.length, 1);
  assert.equal(reopened.sent[0].rev, 3);
  assert.deepEqual(reopened.sent[0].balances, { bob: 1 });
  assert.equal(reopened.sent[0].total, 2);
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /^1 bead claimed/);
  app.restore();
});

test("a keeper's echo does not swallow a claim that arrived after its publish", () => {
  const keeper = keeperInitial();
  const [first] = keeperRevisions(keeper, 1_000);
  keeperClaim(keeper, createClaim("Ada", 2_000), "ada", 2, 2_000, "Ada");
  keeperAbsorb(keeper, first);
  const [next] = keeperRevisions(keeper, 3_000);
  assert.deepEqual(next?.balances, { ada: 1 });
});
