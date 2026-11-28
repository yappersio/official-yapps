// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Boncuk (beads): members ask the bot for a bead, and the deployer bot's ledger
// update is the only state. A balance is private: it is asked from the bot with
// `webxdc.host.call("balance", {})`, never read from a shared payload.

export const VERSION = 1;

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function countOrZero(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

export function initialState() {
  return {
    total: 0,
    claims: 0,
    balances: {},
    last: null,
    ready: false,
    localClaim: null,
    balance: null,
    balanceError: null,
  };
}

export function updateSender(update) {
  const verified = update?.yappers?.sender?.addr;
  return typeof verified === "string" ? verified : "";
}

export function isDeployer(update, deployer) {
  return Boolean(deployer) && updateSender(update) === deployer;
}

export function reduce(state, update, deployer) {
  const payload = update?.payload ?? update;
  if (!payload || payload.v !== VERSION) return state;
  if (!isDeployer(update, deployer)) return state;
  if (payload.kind !== "ledger") return state;
  const balances = {};
  if (payload.balances && typeof payload.balances === "object") {
    for (const [addr, count] of Object.entries(payload.balances)) {
      if (typeof addr === "string" && addr.length > 0 && addr.length <= 128) {
        balances[addr] = countOrZero(count);
      }
      if (Object.keys(balances).length >= 500) break;
    }
  }
  return {
    ...state,
    total: countOrZero(payload.total),
    claims: countOrZero(payload.claims),
    balances,
    last:
      payload.last && typeof payload.last.addr === "string"
        ? {
            addr: payload.last.addr.slice(0, 128),
            name: stringOrEmpty(payload.last.name).slice(0, 80),
            amount: countOrZero(payload.last.amount),
          }
        : null,
    ready: true,
  };
}

export function publicBalance(state, addr) {
  return state.balances[addr] ?? 0;
}

export function topBalances(state, limit = 5) {
  return Object.entries(state.balances)
    .map(([addr, count]) => ({ addr, count }))
    .sort((left, right) => right.count - left.count || (left.addr < right.addr ? -1 : 1))
    .slice(0, limit);
}

export function createClaim() {
  return {
    v: VERSION,
    type: "claim",
    kind: "claim",
    op: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
  };
}

export function markClaimed(state) {
  return { ...state, localClaim: Date.now() };
}

export function withBalance(state, value) {
  const balance =
    typeof value === "number"
      ? value
      : value && typeof value === "object"
        ? countOrZero(value.balance)
        : 0;
  return { ...state, balance, balanceError: null };
}

export function withBalanceError(state, code) {
  return { ...state, balance: null, balanceError: String(code || "internal").slice(0, 40) };
}
