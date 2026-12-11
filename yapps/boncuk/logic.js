// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Boncuk (beads): members ask for a bead, and only the deployer's ledger
// updates are the state. A bot keeps the ledger in its own process and answers
// a private balance with `webxdc.host.call("balance", {})`. A person who sent
// the game keeps it from the one device that sent it (`webxdc.yappers.isHost`).
//
// A bot's ledger carries every balance at once. A person's ledger is a series of
// revisions (`rev`): each carries the totals and only the balances that changed,
// so no member count is too large for one update. Every peer keeps each
// member's balance from the highest revision that names it, so arrival order
// never matters.

import { newestPerKey } from "./checkpoint.js";
export const VERSION = 1;
export const CLAIM_COOLDOWN_MS = 15_000;
/// The most changed balances one ledger revision carries: 150 keyed addresses
/// stay well under the 16 kB update bound. More changes take more revisions.
export const LEDGER_CHUNK = 150;

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function countOrZero(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

function revOf(payload) {
  const rev = payload?.rev;
  return typeof rev === "number" && Number.isInteger(rev) && rev > 0 ? rev : 0;
}

function validAddr(addr) {
  return typeof addr === "string" && addr.length > 0 && addr.length <= 128;
}

export function initialState() {
  return {
    total: 0,
    claims: 0,
    balances: {},
    revs: {},
    rev: 0,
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

function lastOf(value) {
  return value && typeof value.addr === "string"
    ? {
        addr: value.addr.slice(0, 128),
        name: stringOrEmpty(value.name).slice(0, 80),
        amount: countOrZero(value.amount),
      }
    : null;
}

/// Whether a deployer ledger is a person's revision (`rev`) rather than a bot's whole ledger.
export function isRevision(payload) {
  return revOf(payload) > 0;
}

export function reduce(state, update, deployer) {
  const payload = update?.payload ?? update;
  if (!payload || payload.v !== VERSION) return state;
  if (!isDeployer(update, deployer)) return state;
  if (payload.kind !== "ledger") return state;
  const rev = revOf(payload);
  if (rev === 0) {
    // A bot's whole ledger replaces the previous one.
    const balances = {};
    if (payload.balances && typeof payload.balances === "object") {
      for (const [addr, count] of Object.entries(payload.balances).slice(0, 500)) {
        if (validAddr(addr)) balances[addr] = countOrZero(count);
      }
    }
    return {
      ...state,
      total: countOrZero(payload.total),
      claims: countOrZero(payload.claims),
      balances,
      revs: {},
      last: lastOf(payload.last),
      ready: true,
    };
  }
  // A revision: the maps are the engine's own and change in place, so a long
  // replay stays linear.
  if (payload.balances && typeof payload.balances === "object") {
    for (const [addr, count] of Object.entries(payload.balances).slice(0, LEDGER_CHUNK)) {
      if (validAddr(addr) && (state.revs[addr] ?? 0) < rev) {
        state.balances[addr] = countOrZero(count);
        state.revs[addr] = rev;
      }
    }
  }
  if (rev <= state.rev) return { ...state, ready: true };
  return {
    ...state,
    rev,
    total: countOrZero(payload.total),
    claims: countOrZero(payload.claims),
    last: lastOf(payload.last),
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

/// A claim names its own send time, `at`. The keeper never trusts it past the
/// bounds it can check (see `keeperClaim`).
export function createClaim(name = "", now = Date.now()) {
  return {
    v: VERSION,
    type: "claim",
    kind: "claim",
    op: `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    at: now,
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

// The ledger keeper on the sender's device. Its own revisions are its memory:
// they name the last update it applied (`upto`, this device's arrival serial),
// the host time it published at (`at`) and the members still in their cooldown.
// A reopened page folds its own revisions, then applies every claim that arrived
// after `upto`, in arrival order.
//
// Each claim is judged at its own time, so claims made while the keeper was away
// count as they would have live. The claim's `at` is the claimer's word, so the
// keeper bounds it: never before its own last published point (`at`), never
// before the claimer's previous claim, never after now. Inside those bounds a
// claimer gains nothing by lying: the cooldown still allows one bead per 15 s of
// real time since the keeper last published, exactly what an honest claimer
// gets by claiming the whole time.

export function keeperInitial() {
  return {
    total: 0,
    claims: 0,
    balances: {},
    revs: {},
    rev: 0,
    last: null,
    upto: 0,
    at: 0,
    recent: {},
    dirty: new Set(),
  };
}

/// One of the keeper's own revisions, read back while its page replays.
export function keeperAbsorb(keeper, payload) {
  const rev = revOf(payload);
  if (!payload || payload.v !== VERSION || payload.kind !== "ledger" || rev === 0) return keeper;
  if (payload.balances && typeof payload.balances === "object") {
    for (const [addr, count] of Object.entries(payload.balances).slice(0, LEDGER_CHUNK)) {
      if (validAddr(addr) && (keeper.revs[addr] ?? 0) < rev) {
        keeper.balances[addr] = countOrZero(count);
        keeper.revs[addr] = rev;
      }
    }
  }
  // The echo of a revision this page just published (or an older one) changes
  // nothing: a claim counted since then still waits to be published.
  if (rev <= keeper.rev) return keeper;
  // A newer revision is this keeper's own memory from an earlier session:
  // everything counted up to it was published.
  keeper.dirty.clear();
  keeper.rev = rev;
  keeper.total = countOrZero(payload.total);
  keeper.claims = countOrZero(payload.claims);
  keeper.last = lastOf(payload.last);
  keeper.upto = countOrZero(payload.upto);
  keeper.at = countOrZero(payload.at);
  keeper.recent = {};
  if (payload.cooldowns && typeof payload.cooldowns === "object") {
    for (const [addr, at] of Object.entries(payload.cooldowns).slice(0, LEDGER_CHUNK)) {
      if (validAddr(addr)) keeper.recent[addr] = countOrZero(at);
    }
  }
  return keeper;
}

/// The time the keeper judges a claim at: the claimer's own `at`, bounded by
/// what the keeper can trust.
export function claimTime(keeper, payload, sender, now) {
  const said = typeof payload?.at === "number" && Number.isFinite(payload.at) ? payload.at : now;
  const floor = Math.max(keeper.at, keeper.recent[sender] ?? 0);
  return Math.min(Math.max(said, floor), now);
}

/// One claim from `sender` at local serial `serial`, judged at `now` (the host's clock).
export function keeperClaim(keeper, payload, sender, serial, now, name = "") {
  if (!payload || payload.v !== VERSION || (payload.type ?? payload.kind) !== "claim") return keeper;
  if (!validAddr(sender) || serial <= keeper.upto) return keeper;
  keeper.upto = serial;
  const at = claimTime(keeper, payload, sender, now);
  const previous = keeper.recent[sender];
  if (typeof previous === "number" && at - previous < CLAIM_COOLDOWN_MS) return keeper;
  keeper.recent[sender] = at;
  keeper.balances[sender] = (keeper.balances[sender] ?? 0) + 1;
  keeper.dirty.add(sender);
  keeper.total += 1;
  keeper.claims += 1;
  keeper.last = { addr: sender.slice(0, 128), name: stringOrEmpty(name).slice(0, 80), amount: 1 };
  return keeper;
}

/// The revisions the keeper publishes at `now`: the changed balances in chunks,
/// at least one revision, the cooldowns that still run in the last one.
/// Returns [] when no balance changed since the last published revision: a
/// refused claim is judged the same way again after a reopen, so it needs none.
export function keeperRevisions(keeper, now) {
  if (keeper.rev > 0 && keeper.dirty.size === 0) return [];
  const changed = [...keeper.dirty].sort();
  const chunks = [];
  for (let start = 0; start < changed.length; start += LEDGER_CHUNK) {
    chunks.push(changed.slice(start, start + LEDGER_CHUNK));
  }
  if (chunks.length === 0) chunks.push([]);
  const cooldowns = Object.fromEntries(
    Object.entries(keeper.recent)
      .filter(([, at]) => now - at < CLAIM_COOLDOWN_MS)
      .sort((left, right) => right[1] - left[1])
      .slice(0, LEDGER_CHUNK)
  );
  const revisions = chunks.map((addrs, index) => {
    keeper.rev += 1;
    for (const addr of addrs) keeper.revs[addr] = keeper.rev;
    return {
      v: VERSION,
      type: "ledger",
      kind: "ledger",
      rev: keeper.rev,
      total: keeper.total,
      claims: keeper.claims,
      balances: Object.fromEntries(addrs.map((addr) => [addr, keeper.balances[addr]])),
      last: keeper.last,
      upto: keeper.upto,
      at: now,
      ...(index === chunks.length - 1 ? { cooldowns } : {}),
    };
  });
  keeper.dirty.clear();
  keeper.at = now;
  return revisions;
}

// Checkpoints (`checkpoint.js`) --------------------------------------------------------

/// What this account's checkpoint carries. The keeper page: every ledger revision that is still
/// the newest for some member, and its newest one (totals, cooldowns, `upto`). A member: its
/// claims since the newest ledger (`ledgerAt`, its time), which the keeper may not have counted
/// yet; an older claim is in that ledger already.
export function checkpointEntries(own, { keeper = null, ledgerAt = 0 }) {
  const ledgers = own.filter(({ update }) => update.payload?.v === VERSION && update.payload.kind === "ledger");
  let kept = [];
  if (keeper) {
    const needed = new Set(Object.values(keeper.revs));
    needed.add(keeper.rev);
    kept = ledgers.filter(({ update }) => needed.has(revOf(update.payload))).map((item) => item.entry);
  }
  const claims = own
    .filter(({ update }) => {
      const payload = update.payload;
      return (
        payload?.v === VERSION &&
        (payload.type ?? payload.kind) === "claim" &&
        typeof payload.at === "number" &&
        payload.at > ledgerAt
      );
    })
    .map((item) => item.entry);
  return [...kept, ...claims];
}
