// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Draw & guess. The sender's device is the host: it seats the players, picks
// the drawer of each round, keeps the clock and the score, and judges guesses.
// Members accept the game's state from the deployer alone.
//
// The secret word. A Yapp has no private channel to one member (a host call
// answers only a bot; every update and realtime frame reaches the whole
// chat), so the host cannot hand the drawer a word without everyone seeing
// it. Commit-reveal instead:
//
//   1. the drawer's device picks a word from the bundled list and a random
//      salt, and publishes only commit = SHA-256(round|salt|word) and the
//      word's length;
//   2. guessers send their guesses as updates; the host stores them in arrival
//      order, without knowing the word;
//   3. the drawer's device sees a matching guess (or the host says the time is
//      up, by its own clock: `timeUp`) and reveals { word, salt }; the host
//      checks the hash, that the word is in the list, and its length, then
//      scores the first matching guess in its own arrival order.
//
// The secret word is therefore never in any shared message before the round
// ends, and the salt keeps the short public list from being tried against the
// commitment. The drawer cannot change the word after seeing guesses (the
// commitment binds it) and cannot claim a word outside the list. What cannot be
// prevented: a drawer who tells a friend the word outside the chat.

import { newestPerKey } from "./checkpoint.js";
import { LANGUAGES, WORDS } from "./words.js";

export const VERSION = 1;
export const MAX_PLAYERS = 12;
export const PICK_MS = 30_000;
export const BETWEEN_MS = 8_000;
export const REVEAL_GRACE_MS = 15_000;
export const MAX_GUESSES_PER_PLAYER = 12;
export const MAX_GUESSES = 400;
export const MAX_GUESS_LEN = 40;
export const MAX_NAME = 40;
export const MAX_FEED = 40;

// SHA-256 ------------------------------------------------------------------------

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/// SHA-256 of a string (UTF-8), as lowercase hex. Synchronous, so the host's
/// check and the tests need no async crypto.
export function sha256Hex(message) {
  const bytes = new TextEncoder().encode(message);
  const length = bytes.length;
  const padded = new Uint8Array(Math.ceil((length + 9) / 64) * 64);
  padded.set(bytes);
  padded[length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((length * 8) / 0x1_0000_0000));
  view.setUint32(padded.length - 4, (length * 8) >>> 0);
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) w[index] = view.getUint32(offset + index * 4);
    for (let index = 16; index < 64; index += 1) {
      const s0 = rotr(w[index - 15], 7) ^ rotr(w[index - 15], 18) ^ (w[index - 15] >>> 3);
      const s1 = rotr(w[index - 2], 17) ^ rotr(w[index - 2], 19) ^ (w[index - 2] >>> 10);
      w[index] = (w[index - 16] + s0 + w[index - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let index = 0; index < 64; index += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const choose = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + choose + K[index] + w[index]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + majority) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }
  return [...h].map((value) => value.toString(16).padStart(8, "0")).join("");
}

// Words --------------------------------------------------------------------------

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function cleanText(value, max) {
  return stringOrEmpty(value).replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, "").trim().slice(0, max);
}

/// A guess or word for comparing: case, accents, spaces and punctuation ignored.
export function normalize(value) {
  return stringOrEmpty(value)
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

const NORMALIZED = Object.fromEntries(
  LANGUAGES.map((language) => [language, new Set(WORDS[language].map(normalize))]),
);

export function languageOf(value) {
  if (value === "pt") return "pt-BR";
  return LANGUAGES.includes(value) ? value : "en";
}

export function inList(language, word) {
  return NORMALIZED[languageOf(language)].has(normalize(word));
}

export function commitOf(round, salt, word) {
  return sha256Hex(`${round}|${salt}|${normalize(word)}`);
}

/// The drawer's secret for a round: a word from the list and a salt, from
/// `randomBelow(max)` and `randomHex(bytes)` (crypto in the page).
export function makeSecret(language, round, randomBelow, randomHex) {
  const list = WORDS[languageOf(language)];
  const word = list[randomBelow(list.length)];
  const salt = randomHex(16);
  return { round, word, salt, commit: commitOf(round, salt, word), len: normalize(word).length };
}

export function createCommit(secret) {
  return { v: VERSION, kind: "commit", round: secret.round, h: secret.commit, len: secret.len };
}

export function createReveal(secret) {
  return { v: VERSION, kind: "reveal", round: secret.round, word: secret.word, salt: secret.salt };
}

export function createGuess(round, word) {
  return { v: VERSION, kind: "guess", round, w: cleanText(word, MAX_GUESS_LEN) };
}

export function createJoin(name) {
  return { v: VERSION, kind: "join", name: cleanText(name, MAX_NAME) };
}

export function updateSender(update) {
  const verified = update?.yappers?.sender?.addr;
  return typeof verified === "string" ? verified : "";
}

function sequenceOf(update) {
  const sequence = update?.yappers?.sequence;
  return typeof sequence === "number" && Number.isFinite(sequence) ? sequence : 0;
}

function int(value, low, high, fallback) {
  return Number.isInteger(value) && value >= low && value <= high ? value : fallback;
}

/// The game's settings from the sender's setup fields.
export function settingsFromSetup(values) {
  const source = values && typeof values === "object" ? values : {};
  const rounds = typeof source.rounds === "string" ? Number(source.rounds) : source.rounds;
  const secs = typeof source.seconds === "string" ? Number(source.seconds) : source.seconds;
  return {
    lang: languageOf(source.language),
    rounds: int(rounds, 1, 30, 6),
    secs: int(secs, 20, 300, 90),
  };
}

// The game's public state -----------------------------------------------------------

export function blankGame(settings = settingsFromSetup(null)) {
  return {
    rev: 0,
    // Which game this is: a new game's round 1 is not the last game's round 1.
    match: 0,
    phase: "lobby",
    round: 0,
    rounds: settings.rounds,
    secs: settings.secs,
    lang: settings.lang,
    players: [],
    drawer: null,
    len: 0,
    commit: null,
    endsAt: null,
    // The host's clock passed `endsAt` in the drawing phase: no more guesses
    // count and the drawer reveals.
    timeUp: false,
    word: null,
    solver: null,
    outcome: null,
    gain: 0,
  };
}

const PHASES = ["lobby", "pick", "draw", "between", "over"];
const OUTCOMES = ["solved", "timeout", "skipped", "void"];

/// A published state as a bounded record, or null.
export function cleanGame(payload) {
  if (!payload || payload.v !== VERSION || payload.kind !== "state") return null;
  if (!PHASES.includes(payload.phase)) return null;
  const players = Array.isArray(payload.players)
    ? payload.players
        .slice(0, MAX_PLAYERS)
        .map((player) => ({
          a: stringOrEmpty(player?.a),
          n: cleanText(player?.n, MAX_NAME),
          s: int(player?.s, 0, 1_000_000, 0),
        }))
        .filter((player, i, list) => player.a && player.a.length <= 128 &&
          list.findIndex((other) => other.a === player.a) === i)
    : [];
  return {
    rev: int(payload.rev, 0, 1e9, 0),
    match: int(payload.match, 0, 1e9, 0),
    phase: payload.phase,
    round: int(payload.round, 0, 100, 0),
    rounds: int(payload.rounds, 1, 30, 6),
    secs: int(payload.secs, 20, 300, 90),
    lang: languageOf(payload.lang),
    players,
    drawer: typeof payload.drawer === "string" && payload.drawer ? payload.drawer.slice(0, 128) : null,
    len: int(payload.len, 0, 40, 0),
    commit: /^[0-9a-f]{64}$/.test(stringOrEmpty(payload.commit)) ? payload.commit : null,
    endsAt: typeof payload.endsAt === "number" && Number.isFinite(payload.endsAt) ? payload.endsAt : null,
    timeUp: payload.timeUp === true,
    word: payload.word === null || payload.word === undefined ? null : cleanText(payload.word, MAX_GUESS_LEN),
    solver: typeof payload.solver === "string" && payload.solver ? payload.solver.slice(0, 128) : null,
    outcome: OUTCOMES.includes(payload.outcome) ? payload.outcome : null,
    gain: int(payload.gain, 0, 1000, 0),
  };
}

export function publicGame(game) {
  return { v: VERSION, kind: "state", ...game, players: game.players.map((player) => ({ ...player })) };
}

// What a member sees ------------------------------------------------------------------

export function initialState() {
  return { setup: null, setupSequence: null, game: null, feed: [] };
}

export function isDeployer(update, deployer) {
  return Boolean(deployer) && updateSender(update) === deployer;
}

export function reduce(state, update, deployer) {
  const payload = update?.payload ?? update;
  if (!payload || typeof payload !== "object") return state;
  if (payload.yappersSetup !== undefined) {
    if (!isDeployer(update, deployer)) return state;
    const sequence = sequenceOf(update);
    if (state.setupSequence !== null && state.setupSequence <= sequence) return state;
    return { ...state, setup: settingsFromSetup(payload.yappersSetup), setupSequence: sequence };
  }
  if (payload.v !== VERSION) return state;
  if (payload.kind === "state") {
    if (!isDeployer(update, deployer)) return state;
    const game = cleanGame(payload);
    if (!game || (state.game && game.rev <= state.game.rev)) return state;
    return { ...state, game };
  }
  if (payload.kind === "guess") {
    const sender = updateSender(update);
    const word = cleanText(payload.w, MAX_GUESS_LEN);
    if (!sender || !word) return state;
    const feed = [...state.feed, { a: sender, w: word, round: int(payload.round, 0, 100, 0) }];
    return { ...state, feed: feed.slice(-MAX_FEED) };
  }
  return state;
}

export function playerOf(game, addr) {
  return game?.players.find((player) => player.a === addr) ?? null;
}

export function ranking(game) {
  return game.players
    .map((player, index) => ({ ...player, index }))
    .sort((a, b) => b.s - a.s || a.index - b.index);
}

export function winners(game) {
  const top = Math.max(0, ...game.players.map((player) => player.s));
  return top > 0 ? game.players.filter((player) => player.s === top) : [];
}

// The host -----------------------------------------------------------------------------

export function hostInitial(settings) {
  return { game: blankGame(settings), guesses: [], published: null, resumed: false };
}

function bump(host) {
  host.game.rev += 1;
}

function beginRound(host, now) {
  const game = host.game;
  game.phase = "pick";
  game.drawer = game.players[(game.round - 1) % game.players.length].a;
  game.commit = null;
  game.len = 0;
  game.word = null;
  game.solver = null;
  game.outcome = null;
  game.gain = 0;
  game.endsAt = now + PICK_MS;
  game.timeUp = false;
  host.guesses = [];
}

function endRound(host, now, outcome, word = null, solver = null, gain = 0) {
  const game = host.game;
  game.phase = "between";
  game.outcome = outcome;
  game.word = word;
  game.solver = solver;
  game.gain = gain;
  game.endsAt = now + BETWEEN_MS;
  game.timeUp = false;
}

function addScore(game, addr, points) {
  const player = playerOf(game, addr);
  if (player) player.s += points;
}

/// The host starts a game (needs two players): resets the score.
export function startGame(host, now) {
  const game = host.game;
  if (game.players.length < 2 || (game.phase !== "lobby" && game.phase !== "over")) return false;
  for (const player of game.players) player.s = 0;
  game.match += 1;
  game.round = 1;
  beginRound(host, now);
  bump(host);
  return true;
}

export function backToLobby(host) {
  const game = host.game;
  if (game.phase !== "over") return false;
  game.phase = "lobby";
  game.round = 0;
  game.drawer = null;
  game.commit = null;
  game.word = null;
  game.solver = null;
  game.outcome = null;
  game.endsAt = null;
  bump(host);
  return true;
}

/// Folds one update for the host. `now` is the host's clock. Returns whether
/// the public state changed.
export function hostFold(host, update, now, selfAddr) {
  const payload = update?.payload ?? update;
  const sender = updateSender(update);
  const game = host.game;
  if (!payload || typeof payload !== "object" || !sender || sender.length > 128) return false;
  if (payload.yappersSetup !== undefined) {
    if (sender !== selfAddr || game.phase !== "lobby" || game.players.length > 0) return false;
    const settings = settingsFromSetup(payload.yappersSetup);
    Object.assign(game, settings);
    return false;
  }
  if (payload.v !== VERSION) return false;

  if (payload.kind === "state") {
    // The host's own published state is the base it continues from (a reopened
    // page, a replay): later requests in the log apply on top of it.
    if (sender !== selfAddr) return false;
    const held = cleanGame(payload);
    if (!held || held.rev < game.rev) return false;
    host.game = held;
    host.joinBatch = null;
    host.published = JSON.stringify(publicGame(held));
    host.guesses = [];
    return false;
  }

  if (payload.kind === "join") {
    const name = cleanText(payload.name, MAX_NAME) || sender.slice(0, 8);
    const player = playerOf(game, sender);
    if (player) {
      if (player.n !== name) {
        player.n = name;
        bump(host);
        return true;
      }
      return false;
    }
    // Only new arrivals in the same host tick compete for the remaining
    // seats. Keep every earlier player and the current drawer in place.
    if (host.joinBatch?.at !== now || host.joinBatch.phase !== game.phase) {
      host.joinBatch = { at: now, phase: game.phase, first: game.players.length };
    }
    const { first } = host.joinBatch;
    let index = first;
    while (index < game.players.length && game.players[index].a < sender) index++;
    if (index >= MAX_PLAYERS) return false;
    game.players.splice(index, 0, { a: sender, n: name, s: 0 });
    if (game.players.length > MAX_PLAYERS) game.players.pop();
    bump(host);
    return true;
  }

  if (payload.kind === "commit") {
    if (game.phase !== "pick" || sender !== game.drawer || payload.round !== game.round) return false;
    const hash = stringOrEmpty(payload.h);
    const len = int(payload.len, 1, 40, 0);
    if (!/^[0-9a-f]{64}$/.test(hash) || !len) return false;
    game.phase = "draw";
    game.commit = hash;
    game.len = len;
    game.endsAt = now + game.secs * 1000;
    host.guesses = [];
    bump(host);
    return true;
  }

  if (payload.kind === "guess") {
    if (game.phase !== "draw" || game.timeUp || payload.round !== game.round || sender === game.drawer) return false;
    if (!playerOf(game, sender)) return false;
    const word = normalize(cleanText(payload.w, MAX_GUESS_LEN));
    if (!word || host.guesses.length >= MAX_GUESSES) return false;
    const earlier = host.guesses.filter((guess) => guess.a === sender).length;
    if (earlier >= MAX_GUESSES_PER_PLAYER) return false;
    host.guesses.push({ a: sender, w: word, t: now });
    return false;
  }

  if (payload.kind === "reveal") {
    if (game.phase !== "draw" || sender !== game.drawer || payload.round !== game.round) return false;
    const word = cleanText(payload.word, MAX_GUESS_LEN);
    const salt = stringOrEmpty(payload.salt);
    if (!/^[0-9a-f]{32}$/.test(salt) || !inList(game.lang, word)) return false;
    if (commitOf(game.round, salt, word) !== game.commit || normalize(word).length !== game.len) return false;
    const key = normalize(word);
    const hit = host.guesses.find((guess) => guess.w === key);
    if (!hit) {
      endRound(host, now, "timeout", word);
    } else {
      const span = game.secs * 1000;
      const left = Math.max(0, Math.min(span, (game.endsAt ?? now) - hit.t));
      const gain = 50 + Math.round((50 * left) / span);
      addScore(game, hit.a, gain);
      addScore(game, game.drawer, 25);
      endRound(host, now, "solved", word, hit.a, gain);
    }
    bump(host);
    return true;
  }
  return false;
}

/// The clock: moves the game on when a deadline has passed. Returns whether the
/// public state changed.
export function hostTick(host, now) {
  const game = host.game;
  if (game.endsAt === null) return false;
  if (game.phase === "pick" && now > game.endsAt) {
    endRound(host, now, "skipped");
    bump(host);
    return true;
  }
  if (game.phase === "draw" && now > game.endsAt + REVEAL_GRACE_MS) {
    endRound(host, now, "void");
    bump(host);
    return true;
  }
  if (game.phase === "draw" && now > game.endsAt && !game.timeUp) {
    game.timeUp = true;
    bump(host);
    return true;
  }
  if (game.phase === "between" && now > game.endsAt) {
    if (game.round >= game.rounds) {
      game.phase = "over";
      game.endsAt = null;
      game.drawer = null;
    } else {
      game.round += 1;
      beginRound(host, now);
    }
    bump(host);
    return true;
  }
  return false;
}

/// After the log has been replayed: a round that was running while the host was
/// away gets a fresh clock, so nobody loses a round to the host being offline.
export function hostResume(host, now) {
  if (host.resumed) return false;
  host.resumed = true;
  const game = host.game;
  if (game.endsAt === null || game.endsAt > now) return false;
  if (game.phase === "pick") game.endsAt = now + PICK_MS;
  else if (game.phase === "draw") {
    game.endsAt = now + game.secs * 1000;
    game.timeUp = false;
  }
  else if (game.phase === "between") game.endsAt = now + 3000;
  else return false;
  bump(host);
  return true;
}

/// The state update to publish, or null when it has not changed since the last one.
export function hostPublish(host) {
  const payload = publicGame(host.game);
  const key = JSON.stringify({ ...payload, rev: 0 });
  const last = host.published === null ? null : JSON.stringify({ ...JSON.parse(host.published), rev: 0 });
  if (key === last) return null;
  host.published = JSON.stringify(payload);
  return payload;
}

// The drawing ---------------------------------------------------------------------------

export const GRID = 1000;
export const MAX_POINTS = 4000;
export const MAX_STROKES = 300;
export const FRAME_MAX_BYTES = 30_000;
export const PALETTE = 6;
export const SIZES = [6, 14, 30];

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

export function initialCanvas() {
  return { round: 0, epoch: 0, strokes: new Map() };
}

export function resetCanvas(canvas, round) {
  canvas.round = round;
  canvas.epoch = 0;
  canvas.strokes = new Map();
  return canvas;
}

function clampPoint(value) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.max(0, Math.min(GRID, number)) : 0;
}

/// A drawing frame from the channel as a bounded record, or null.
export function decodeFrame(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > FRAME_MAX_BYTES * 2) return null;
  let frame;
  try {
    frame = JSON.parse(DECODER.decode(bytes));
  } catch (_) {
    return null;
  }
  if (!frame || frame.v !== VERSION || !Number.isInteger(frame.r)) return null;
  if (frame.t === "c") return { t: "c", r: frame.r, k: int(frame.k, 0, 1e6, 0) };
  if (frame.t !== "s" || typeof frame.i !== "string" || !frame.i || !Array.isArray(frame.p)) return null;
  const points = [];
  for (const value of frame.p.slice(0, 2400)) {
    if (typeof value !== "number") return null;
    points.push(clampPoint(value));
  }
  if (points.length < 2) return null;
  return {
    t: "s",
    r: frame.r,
    k: int(frame.k, 0, 1e6, 0),
    i: frame.i.slice(0, 24),
    o: int(frame.o, 0, MAX_POINTS, 0),
    c: int(frame.c, 0, PALETTE - 1, 0),
    w: int(frame.w, 0, SIZES.length - 1, 1),
    p: points.slice(0, points.length - (points.length % 2)),
  };
}

export function encodeFrame(frame) {
  const bytes = ENCODER.encode(JSON.stringify({ v: VERSION, ...frame }));
  return bytes.length <= FRAME_MAX_BYTES ? bytes : null;
}

/// Applies a frame for `round`; frames of another round or an older epoch change nothing.
export function applyFrame(canvas, frame) {
  if (!frame || frame.r !== canvas.round) return canvas;
  if (frame.t === "c") {
    if (frame.k > canvas.epoch) {
      canvas.epoch = frame.k;
      canvas.strokes = new Map();
    }
    return canvas;
  }
  if (frame.k < canvas.epoch) return canvas;
  if (frame.k > canvas.epoch) {
    canvas.epoch = frame.k;
    canvas.strokes = new Map();
  }
  const held = canvas.strokes.get(frame.i);
  const before = held ? held.p.slice(0, frame.o * 2) : [];
  const joined = held && frame.o * 2 > held.p.length ? held.p.concat(frame.p) : before.concat(frame.p);
  if (held && joined.length < held.p.length) return canvas;
  if (!held && canvas.strokes.size >= MAX_STROKES) return canvas;
  canvas.strokes.set(frame.i, { i: frame.i, c: frame.c, w: frame.w, p: joined.slice(0, MAX_POINTS * 2) });
  return canvas;
}

/// Whole-picture frames (several if needed), so a late joiner catches up.
export function snapshotFrames(canvas) {
  const frames = [];
  for (const stroke of canvas.strokes.values()) {
    for (let start = 0; start < stroke.p.length; start += 600) {
      const frame = {
        t: "s",
        r: canvas.round,
        k: canvas.epoch,
        i: stroke.i,
        o: start / 2,
        c: stroke.c,
        w: stroke.w,
        p: stroke.p.slice(start, start + 600),
      };
      if (frame.p.length >= 2) frames.push(frame);
    }
  }
  return frames;
}

/// The strokes to paint, in the order they were started.
export function strokesOf(canvas) {
  return [...canvas.strokes.values()];
}

// Checkpoints (`checkpoint.js`) --------------------------------------------------------

/// What this account's checkpoint carries: its setup and the host's newest published state (the
/// base a reopened host page continues from), its newest join, and what it sent in the current
/// round. A guess, commit or reveal of an earlier round is in that state already.
export function checkpointEntries(own, state) {
  const setup = own.filter(({ update }) => update.payload?.yappersSetup !== undefined).map((item) => item.entry);
  const newest = newestPerKey(own, ({ payload }) =>
    payload?.v === VERSION && (payload.kind === "state" || payload.kind === "join") ? payload.kind : null,
  );
  const round = state.game?.round ?? null;
  const current = own
    .filter(({ update }) => {
      const payload = update.payload;
      return (
        payload?.v === VERSION &&
        (payload.kind === "guess" || payload.kind === "commit" || payload.kind === "reveal") &&
        round !== null &&
        payload.round === round
      );
    })
    .map((item) => item.entry);
  return [...setup, ...newest, ...current];
}
