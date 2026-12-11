// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Dice & picker. Whoever sent the Yapp is its host: members only send requests
// (a roll, a coin, a pick, teams); the host's device draws the random numbers
// and publishes the results; members accept results from the deployer alone, so
// nobody can forge a roll. A result names who asked, by the host-verified
// address of the request.
//
// The host folds every request in its device's arrival order and never answers
// a request twice: a result it published earlier (or that it sees while it
// replays the log) marks that request answered. Requests that came in while it
// was away are answered once, when it is back and has caught up.

import { newestPerKey } from "./checkpoint.js";
export const VERSION = 1;
export const MAX_DICE = 20;
export const MAX_SIDES = 1000;
export const MAX_OPTIONS = 30;
export const MAX_OPTION = 60;
export const MAX_TEAMS = 8;
export const MAX_NAME = 40;
export const MAX_MEMBERS = 500;
export const MAX_PENDING = 200;
export const MAX_PENDING_PER_MEMBER = 8;
export const MAX_RESULTS = 60;
export const MAX_ANSWERED = 5000;

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function cleanText(value, max) {
  return stringOrEmpty(value).replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, "").trim().slice(0, max);
}

export function updateSender(update) {
  const verified = update?.yappers?.sender?.addr;
  return typeof verified === "string" ? verified : "";
}

export function isDeployer(update, deployer) {
  return Boolean(deployer) && updateSender(update) === deployer;
}

/// The list of options the sender set up, bounded and without blanks or repeats.
export function cleanOptions(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    const text = cleanText(item, MAX_OPTION);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= MAX_OPTIONS) break;
  }
  return out;
}

// What a member sees ---------------------------------------------------------

export function initialState() {
  return { options: [], title: "", ready: false, results: [], seen: new Set(), setupSequence: null };
}

function sequenceOf(update) {
  const sequence = update?.yappers?.sequence;
  return typeof sequence === "number" && Number.isFinite(sequence) ? sequence : 0;
}

function intIn(value, low, high) {
  return Number.isInteger(value) && value >= low && value <= high ? value : null;
}

/// A result payload as a bounded record, or null.
export function cleanResult(payload) {
  if (!payload || payload.kind !== "result" || payload.v !== VERSION) return null;
  const to = stringOrEmpty(payload.to).slice(0, 128);
  const rid = stringOrEmpty(payload.rid).slice(0, 24);
  if (!to || !rid) return null;
  const record = { to, rid, name: cleanText(payload.name, MAX_NAME), op: payload.op, at: 0 };
  if (payload.op === "dice") {
    const count = intIn(payload.n, 1, MAX_DICE);
    const sides = intIn(payload.m, 2, MAX_SIDES);
    if (!count || !sides || !Array.isArray(payload.values) || payload.values.length !== count) return null;
    const values = payload.values.map((value) => intIn(value, 1, sides));
    if (values.includes(null)) return null;
    return { ...record, n: count, m: sides, values, total: values.reduce((sum, value) => sum + value, 0) };
  }
  if (payload.op === "coin") {
    if (payload.side !== "heads" && payload.side !== "tails") return null;
    return { ...record, side: payload.side };
  }
  if (payload.op === "pick") {
    if (payload.none === true) return { ...record, none: true };
    const winner = cleanText(payload.winner, MAX_OPTION);
    return winner ? { ...record, winner } : null;
  }
  if (payload.op === "teams") {
    if (!Array.isArray(payload.teams) || payload.teams.length < 1 || payload.teams.length > MAX_TEAMS) return null;
    const teams = payload.teams.map((team) =>
      Array.isArray(team) ? team.slice(0, MAX_OPTIONS).map((member) => cleanText(member, MAX_OPTION)).filter(Boolean) : [],
    );
    return { ...record, teams };
  }
  return null;
}

/// Folds one update for a member: setup and results, from the deployer only.
export function reduce(state, update, deployer) {
  const payload = update?.payload ?? update;
  if (!payload || typeof payload !== "object") return state;
  if (payload.yappersSetup !== undefined) {
    if (!isDeployer(update, deployer)) return state;
    const sequence = sequenceOf(update);
    if (state.setupSequence !== null && state.setupSequence <= sequence) return state;
    const values = payload.yappersSetup && typeof payload.yappersSetup === "object" ? payload.yappersSetup : {};
    return {
      ...state,
      title: cleanText(values.title, 80),
      options: cleanOptions(values.options),
      setupSequence: sequence,
      ready: true,
    };
  }
  if (payload.kind !== "result" || !isDeployer(update, deployer)) return state;
  const result = cleanResult(payload);
  if (!result) return state;
  const key = `${result.to}|${result.rid}`;
  if (state.seen.has(key)) return state;
  state.seen.add(key);
  const results = [...state.results, result];
  return { ...state, results: results.slice(-MAX_RESULTS), ready: true };
}

// What a member asks ---------------------------------------------------------

export function createRequest(op, args, rid, name = "") {
  const base = { v: VERSION, kind: "req", rid: String(rid).slice(0, 24), op, name: cleanText(name, MAX_NAME) };
  if (op === "dice") {
    return { ...base, n: intIn(args.n, 1, MAX_DICE) ?? 1, m: intIn(args.m, 2, MAX_SIDES) ?? 6 };
  }
  if (op === "pick" || op === "teams") {
    const options = cleanOptions(args.options);
    return {
      ...base,
      ...(options.length > 0 && args.members !== true ? { options } : {}),
      ...(args.members === true ? { members: true } : {}),
      ...(op === "teams" ? { count: intIn(args.count, 2, MAX_TEAMS) ?? 2 } : {}),
    };
  }
  return base;
}

/// Parses "3d6", "d20" or "2d8" into a dice request's arguments, or null.
export function parseDice(text) {
  const match = /^\s*(\d{0,2})\s*[dD]\s*(\d{1,4})\s*$/.exec(String(text));
  if (!match) return null;
  const n = match[1] === "" ? 1 : Number(match[1]);
  const m = Number(match[2]);
  return intIn(n, 1, MAX_DICE) && intIn(m, 2, MAX_SIDES) ? { n, m } : null;
}

// The host -------------------------------------------------------------------

export function hostInitial() {
  return {
    title: "",
    options: [],
    members: new Map(),
    pending: [],
    answered: new Set(),
  };
}

function requestKey(sender, rid) {
  return `${sender}|${rid}`;
}

/// Folds one update for the host: who is here, which requests came in, and
/// which of them are already answered. Returns the host state (changed in place).
export function hostFold(host, update, selfAddr) {
  const payload = update?.payload ?? update;
  const sender = updateSender(update);
  if (!payload || typeof payload !== "object" || !sender) return host;
  if (payload.yappersSetup !== undefined) {
    if (sender !== selfAddr) return host;
    const values = payload.yappersSetup && typeof payload.yappersSetup === "object" ? payload.yappersSetup : {};
    host.title = cleanText(values.title, 80);
    host.options = cleanOptions(values.options);
    return host;
  }
  if (payload.v !== VERSION) return host;
  if (payload.kind === "answered") {
    // The host's own checkpoint: requests it answered whose results it released.
    if (sender === selfAddr && Array.isArray(payload.keys)) {
      for (const key of payload.keys.slice(0, 100)) {
        if (typeof key !== "string" || !key || key.length > 256) continue;
        if (host.answered.size < MAX_ANSWERED) host.answered.add(key);
        host.pending = host.pending.filter((item) => item.key !== key);
      }
    }
    return host;
  }
  if (payload.kind === "result") {
    // A result the host itself published answers its request, now and on replay.
    if (sender === selfAddr) {
      const key = requestKey(stringOrEmpty(payload.to), stringOrEmpty(payload.rid));
      if (host.answered.size < MAX_ANSWERED) host.answered.add(key);
      host.pending = host.pending.filter((item) => item.key !== key);
    }
    return host;
  }
  if (payload.kind === "hi" || payload.kind === "req") {
    const name = cleanText(payload.name, MAX_NAME);
    if ((host.members.has(sender) || host.members.size < MAX_MEMBERS) && (name || !host.members.has(sender))) {
      host.members.set(sender, name || host.members.get(sender) || "");
    }
  }
  if (payload.kind !== "req") return host;
  const op = payload.op;
  if (op !== "dice" && op !== "coin" && op !== "pick" && op !== "teams") return host;
  const rid = stringOrEmpty(payload.rid).slice(0, 24);
  if (!rid) return host;
  const key = requestKey(sender, rid);
  if (host.answered.has(key) || host.pending.some((item) => item.key === key)) return host;
  if (host.pending.length >= MAX_PENDING) return host;
  if (host.pending.filter((item) => item.sender === sender).length >= MAX_PENDING_PER_MEMBER) return host;
  host.pending.push({ key, sender, rid, op, payload });
  return host;
}

/// A uniform integer in [0, max) from `bytes(length)` (crypto in the page),
/// by rejection sampling, so no number is likelier than another.
export function makeRandom(bytes) {
  return function randomBelow(max) {
    if (!Number.isInteger(max) || max < 1) throw new RangeError("max must be a positive integer");
    if (max === 1) return 0;
    const limit = Math.floor(0x1_0000_0000 / max) * max;
    for (;;) {
      const [a, b, c, d] = bytes(4);
      const value = ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
      if (value < limit) return value % max;
    }
  };
}

function shuffle(items, randomBelow) {
  const out = items.slice();
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = randomBelow(index + 1);
    [out[index], out[other]] = [out[other], out[index]];
  }
  return out;
}

function memberNames(host) {
  return [...new Set([...host.members.values()].filter(Boolean))];
}

function candidates(host, request) {
  if (request.payload.members === true) return memberNames(host);
  const given = cleanOptions(request.payload.options);
  if (given.length > 0) return given;
  if (host.options.length > 0) return host.options;
  return memberNames(host);
}

/// Answers one request with a result payload (or null for a request it ignores).
export function answer(host, request, randomBelow) {
  const { payload, sender, rid, op } = request;
  const base = { v: VERSION, kind: "result", to: sender, rid, name: host.members.get(sender) || cleanText(payload.name, MAX_NAME), op };
  if (op === "dice") {
    const n = intIn(payload.n, 1, MAX_DICE);
    const m = intIn(payload.m, 2, MAX_SIDES);
    if (!n || !m) return null;
    const values = Array.from({ length: n }, () => randomBelow(m) + 1);
    return { ...base, n, m, values };
  }
  if (op === "coin") return { ...base, side: randomBelow(2) === 0 ? "heads" : "tails" };
  const pool = candidates(host, request);
  if (op === "pick") {
    if (pool.length === 0) return { ...base, none: true };
    return { ...base, winner: pool[randomBelow(pool.length)] };
  }
  const count = intIn(payload.count, 2, MAX_TEAMS) ?? 2;
  if (pool.length < 2) return { ...base, none: true, op: "pick" };
  const teams = Array.from({ length: Math.min(count, pool.length) }, () => []);
  shuffle(pool, randomBelow).forEach((name, index) => teams[index % teams.length].push(name));
  return { ...base, teams };
}

/// Answers every pending request, once, in arrival order. The page calls it
/// only after the log has been replayed, so an answered request is not rolled again.
export function hostDrain(host, randomBelow) {
  const out = [];
  const waiting = host.pending;
  host.pending = [];
  for (const request of waiting) {
    if (host.answered.has(request.key)) continue;
    if (host.answered.size < MAX_ANSWERED) host.answered.add(request.key);
    const result = answer(host, request, randomBelow);
    if (result) out.push(result);
  }
  return out;
}

// Display --------------------------------------------------------------------

/// A one-line description of a result for the log and the chat summary.
export function describe(result, labels) {
  if (result.op === "dice") return `${result.n}d${result.m}: ${result.values.join(" + ")} = ${result.total}`;
  if (result.op === "coin") return result.side === "heads" ? labels.heads : labels.tails;
  if (result.op === "pick") return result.none ? labels.nobody : result.winner;
  return result.teams.map((team, index) => `${labels.team(index + 1)}: ${team.join(", ")}`).join(" | ");
}

// Checkpoints (`checkpoint.js`) --------------------------------------------------------

/// What this account's checkpoint carries. Everyone: the setup it sent, each device's newest
/// hi, and its requests no result answers yet. The host also keeps the results a member still
/// sees (the newest MAX_RESULTS) and, as one made-up `answered` operation, every request it
/// answered, so a request whose result the checkpoint released is never rolled again.
export function checkpointEntries(own, { seen, answered = null }) {
  const setup = own.filter(({ update }) => update.payload?.yappersSetup !== undefined).map((item) => item.entry);
  const his = newestPerKey(own, ({ payload }) => (payload?.v === VERSION && payload.kind === "hi" ? "hi" : null));
  const self = own.length > 0 ? updateSender(own[0].update) : "";
  const open = own
    .filter(({ update }) => update.payload?.v === VERSION && update.payload.kind === "req")
    .filter(({ update }) => !seen.has(`${self}|${stringOrEmpty(update.payload.rid).slice(0, 24)}`))
    .map((item) => item.entry);
  if (!answered) return [...setup, ...his, ...open];
  const results = own
    .filter(({ update }) => update.payload?.v === VERSION && update.payload.kind === "result")
    .slice(-MAX_RESULTS)
    .map((item) => item.entry);
  const keys = [...answered].slice(-MAX_ANSWERED);
  const marks = [];
  for (let start = 0; start < keys.length; start += 100) {
    marks.push({ p: { v: VERSION, kind: "answered", keys: keys.slice(start, start + 100) } });
  }
  return [...setup, ...his, ...open, ...results, ...marks];
}
