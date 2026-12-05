// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  CLAIM_COOLDOWN_MS,
  createClaim,
  initialState,
  keeperClaim,
  keeperFromLedger,
  keeperInitial,
  ledgerPayload,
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

test("the keeper counts each claim once, with a cooldown, and resumes from its own ledger", () => {
  let keeper = keeperInitial();
  keeper = keeperClaim(keeper, createClaim("Ada"), "ada", 1, 1_000);
  keeper = keeperClaim(keeper, createClaim("Ada"), "ada", 2, 2_000);
  keeper = keeperClaim(keeper, createClaim("Can"), "can", 3, 2_000);
  keeper = keeperClaim(keeper, createClaim("Ada"), "ada", 4, 1_000 + CLAIM_COOLDOWN_MS);
  assert.deepEqual(keeper.balances, { ada: 2, can: 1 });
  assert.equal(keeper.total, 3);
  assert.equal(keeperClaim(keeper, createClaim(), "ada", 4, 99_000), keeper, "an applied serial is never counted again");
  const ledger = ledgerPayload(keeper);
  assert.equal(ledger.upto, 4);
  const resumed = keeperFromLedger(ledger);
  assert.deepEqual(resumed.balances, keeper.balances);
  assert.equal(keeperClaim(resumed, createClaim(), "ada", 3, 99_000), resumed);
});

test("the sender's own page keeps the ledger and members accept only its ledger", async () => {
  const HOST = "deniz";
  const sender = new FakePeer(HOST, "Deniz", { deployer: HOST });
  const app = await loadApp("../yapps/boncuk/app.js", sender);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sender.sent.length, 1, "the keeper opens the ledger after its replay");
  assert.equal(sender.sent[0].kind, "ledger");
  sender.receive(sender.sent[0], { addr: HOST, name: "Deniz" });
  sender.receive({ v: 1, kind: "ledger", total: 99, claims: 99, balances: { ada: 99 } }, { addr: "ada", name: "Ada" });
  sender.receive(createClaim("Ada"), { addr: "ada", name: "Ada" });
  const ledger = sender.sent.at(-1);
  assert.deepEqual(ledger.balances, { ada: 1 });
  assert.equal(ledger.total, 1);
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /^0 beads claimed/, "the forged ledger is ignored");
  app.restore();
});

test("a member sees that the sender's host is away and reads its balance from the ledger", async () => {
  const member = new FakePeer("ada", "Ada", { deployer: "deniz", deployerName: "Deniz" });
  const app = await loadApp("../yapps/boncuk/app.js", member, "fr");
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /L'hôte de la Yapp de Deniz est hors ligne/);
  member.receive({ v: 1, kind: "ledger", total: 2, claims: 2, balances: { ada: 2 }, last: null, upto: 3 }, { addr: "deniz", name: "Deniz" });
  app.flushFrames();
  app.document.getElementById("show").emit("click");
  assert.match(nodeText(app.document.getElementById("private")), /Ton solde : 2/);
  app.restore();
});
