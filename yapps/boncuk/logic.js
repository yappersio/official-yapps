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

export function createClaim(name = "") {
  return {
    v: VERSION,
    type: "claim",
    kind: "claim",
    op: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    ...(name ? { name: String(name).slice(0, 80) } : {}),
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

// The ledger keeper. A bot keeps it in its own process; when a person sent the
// game, that person's own open page keeps it (`webxdc.yappers.deployer ===
// selfAddr`). Its newest ledger update is its memory: it names the last update
// it applied (`upto`, this device's arrival serial), so a reopened page goes on
// from there instead of counting old claims again. Members still accept only the
// deployer's ledger, so nobody else can mint beads.

export const CLAIM_COOLDOWN_MS = 15_000;
/// The most balances one ledger update carries: 150 keyed addresses stay well
/// under the 16 kB update bound.
export const LEDGER_BALANCES = 150;

export function keeperInitial() {
  return { total: 0, claims: 0, balances: {}, last: null, upto: 0, recent: {} };
}

/// The keeper as its own newest ledger left it.
export function keeperFromLedger(payload) {
  const keeper = keeperInitial();
  if (!payload || payload.v !== VERSION || payload.kind !== "ledger") return keeper;
  const state = reduce(initialState(), { payload, yappers: { sender: { addr: "self" } } }, "self");
  keeper.total = state.total;
  keeper.claims = state.claims;
  keeper.balances = { ...state.balances };
  keeper.last = state.last;
  keeper.upto = countOrZero(payload.upto);
  return keeper;
}

/// One claim from `sender` at local serial `serial`, applied at `now`.
export function keeperClaim(keeper, payload, sender, serial, now, name = "") {
  if (!payload || payload.v !== VERSION || (payload.type ?? payload.kind) !== "claim") return keeper;
  if (!sender || serial <= keeper.upto) return keeper;
  const next = { ...keeper, upto: serial };
  const recent = keeper.recent[sender];
  if (typeof recent === "number" && now - recent < CLAIM_COOLDOWN_MS) return next;
  next.balances = { ...keeper.balances, [sender]: (keeper.balances[sender] ?? 0) + 1 };
  next.recent = { ...keeper.recent, [sender]: now };
  next.total = keeper.total + 1;
  next.claims = keeper.claims + 1;
  next.last = { addr: sender.slice(0, 128), name: stringOrEmpty(name).slice(0, 80), amount: 1 };
  return next;
}

/// The ledger update the keeper publishes: the largest balances first.
export function ledgerPayload(keeper) {
  const balances = Object.fromEntries(
    Object.entries(keeper.balances)
      .sort((left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : 1))
      .slice(0, LEDGER_BALANCES)
  );
  return {
    v: VERSION,
    type: "ledger",
    kind: "ledger",
    total: keeper.total,
    claims: keeper.claims,
    balances,
    last: keeper.last,
    upto: keeper.upto,
  };
}
