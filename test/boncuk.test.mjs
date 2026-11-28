// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  createClaim,
  initialState,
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
  assert.match(nodeText(app.document.getElementById("private")), /private balance: 4/);
  app.restore();
});
