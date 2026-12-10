// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import test from "node:test";

import {
  BETWEEN_MS,
  MAX_GUESSES_PER_PLAYER,
  MAX_PLAYERS,
  MAX_STROKES,
  PICK_MS,
  REVEAL_GRACE_MS,
  applyFrame,
  backToLobby,
  cleanGame,
  commitOf,
  createCommit,
  createGuess,
  createJoin,
  createReveal,
  decodeFrame,
  encodeFrame,
  hostFold,
  hostInitial,
  hostPublish,
  hostResume,
  hostTick,
  initialCanvas,
  initialState,
  inList,
  makeSecret,
  normalize,
  publicGame,
  ranking,
  reduce,
  resetCanvas,
  settingsFromSetup,
  sha256Hex,
  snapshotFrames,
  startGame,
  strokesOf,
  winners,
} from "../yapps/guess/logic.js";
import { LANGUAGES, WORDS } from "../yapps/guess/words.js";
import { loadApp, nodeText } from "./dom.mjs";
import { FakePeer, makeUpdate } from "./host.mjs";

const HOST = "host";
const randomBelow = (max) => webcrypto.getRandomValues(new Uint32Array(1))[0] % max;
const randomHex = (bytes) => Buffer.from(webcrypto.getRandomValues(new Uint8Array(bytes))).toString("hex");

/// One game driven through the host's fold, with every published state also
/// folded by a member, the way the chat would.
class Table {
  constructor(settings = { language: "en", rounds: 2, seconds: 60 }) {
    this.host = hostInitial(settingsFromSetup(settings));
    this.now = 1_800_000_000_000;
    this.log = [];
    this.sequence = 0;
    this.states = new Map();
  }

  send(sender, payload) {
    this.sequence += 1;
    const update = makeUpdate(payload, { addr: sender }, this.sequence);
    this.log.push(update);
    if (sender === HOST || payload.kind !== "state") hostFold(this.host, update, this.now, HOST);
    this.publish();
    return update;
  }

  publish() {
    const state = hostPublish(this.host);
    if (!state) return;
    this.sequence += 1;
    this.log.push(makeUpdate(state, { addr: HOST }, this.sequence));
  }

  tick(ms) {
    this.now += ms;
    if (hostTick(this.host, this.now)) this.publish();
  }

  get game() {
    return this.host.game;
  }

  member(addr = "watcher") {
    let state = initialState();
    for (const update of this.log) state = reduce(state, update, HOST);
    return state;
  }

  seat(...addrs) {
    for (const addr of addrs) this.send(addr, createJoin(addr.toUpperCase()));
  }

  begin() {
    assert.equal(startGame(this.host, this.now), true);
    this.publish();
  }
}

test("SHA-256 matches the platform's, for short, unicode and multi-block input", () => {
  for (const text of ["", "abc", "kedi|şapka", "x".repeat(55), "x".repeat(56), "x".repeat(64), "ü".repeat(200), "1|abcdef|cat"]) {
    assert.equal(sha256Hex(text), createHash("sha256").update(text).digest("hex"), JSON.stringify(text).slice(0, 20));
  }
});

test("the word lists are real, distinct per language, and normalised comparisons are forgiving", () => {
  assert.deepEqual(LANGUAGES, ["en", "tr", "de", "es", "fr", "pt-BR"]);
  for (const language of LANGUAGES) {
    const list = WORDS[language];
    assert.ok(list.length >= 60, `${language} has ${list.length}`);
    assert.equal(new Set(list.map(normalize)).size, list.length, `${language} has a repeat`);
    assert.ok(list.every((word) => normalize(word).length >= 2 && normalize(word).length <= 20));
    assert.ok(inList(language, list[3].toUpperCase()));
  }
  assert.equal(normalize("  Ice-Cream! "), "icecream");
  assert.equal(normalize("Dondurma"), normalize("dondurma"));
  assert.equal(normalize("ÇİÇEK"), normalize("cicek"));
  assert.equal(normalize("Köprü"), "kopru");
  assert.equal(inList("tr", "KÖPRÜ"), true);
  assert.equal(inList("en", "köprü"), false);
  assert.equal(inList("xx", "cat"), true, "an unknown language is English");
});

test("a full round: commit, guesses, reveal, score; the word is never public before the end", () => {
  const table = new Table();
  table.seat("ada", "bo", "cy", "di", "ed");
  table.begin();
  assert.equal(table.game.phase, "pick");
  assert.equal(table.game.drawer, "ada");
  const secret = makeSecret("en", 1, randomBelow, randomHex);
  const shared = [];
  const note = (payload) => shared.push(JSON.stringify(payload));

  // Only the drawer commits, for this round, with a real hash.
  for (const [sender, payload] of [
    ["bo", createCommit(secret)],
    ["ada", { ...createCommit(secret), round: 2 }],
    ["ada", { ...createCommit(secret), h: "nothex" }],
    ["ada", { ...createCommit(secret), len: 0 }],
  ]) {
    table.send(sender, payload);
    assert.equal(table.game.phase, "pick");
  }
  const commit = createCommit(secret);
  note(commit);
  table.send("ada", commit);
  assert.equal(table.game.phase, "draw");
  assert.equal(table.game.commit, secret.commit);
  assert.equal(table.game.len, secret.len);
  table.send("ada", { ...commit, h: "0".repeat(64) });
  assert.equal(table.game.commit, secret.commit, "a second commit changes nothing");

  // Guesses: the drawer and strangers cannot guess; a wrong guess scores nothing.
  table.send("ada", createGuess(1, secret.word));
  table.send("stranger", createGuess(1, secret.word));
  table.send("bo", createGuess(1, "definitely not it"));
  table.tick(10_000);
  table.send("cy", createGuess(1, secret.word.toUpperCase()));
  table.tick(5_000);
  table.send("di", createGuess(1, secret.word));
  assert.equal(table.game.phase, "draw", "the host cannot judge before the reveal");

  // The word is not in anything shared so far.
  for (const update of table.log) note(update.payload);
  for (const text of shared) {
    assert.ok(!text.toLowerCase().includes(`"${secret.word.toLowerCase()}"`) || text.includes('"kind":"guess"'), "no commit or state names the word");
    if (!text.includes('"kind":"guess"')) assert.ok(!text.includes(secret.word), text);
    assert.ok(!text.includes(secret.salt) );
  }
  // The salted commitment cannot be matched against the public list.
  for (const word of WORDS.en) {
    assert.notEqual(sha256Hex(normalize(word)), secret.commit);
    assert.notEqual(commitOf(1, "", word), secret.commit);
  }

  // A forged reveal is refused; the drawer's real one ends the round.
  const real = createReveal(secret);
  for (const [sender, payload] of [
    ["cy", real],
    ["ada", { ...real, salt: "0".repeat(32) }],
    ["ada", { ...real, word: WORDS.en.find((word) => normalize(word) !== normalize(secret.word)) }],
    ["ada", { ...real, word: "zeppelin" }],
    ["ada", { ...real, round: 2 }],
  ]) {
    table.send(sender, payload);
    assert.equal(table.game.phase, "draw");
  }
  table.send("ada", real);
  assert.equal(table.game.phase, "between");
  assert.equal(table.game.outcome, "solved");
  assert.equal(table.game.solver, "cy", "the first correct guess in the host's order");
  assert.equal(table.game.word, secret.word);
  const score = (addr) => table.game.players.find((player) => player.a === addr).s;
  assert.ok(score("cy") > 50 && score("cy") <= 100);
  assert.equal(score("di"), 0);
  assert.equal(score("ada"), 25);
  assert.equal(table.game.gain, score("cy"));
  // Everyone sees the same thing, and the reveal is in the state only now.
  const member = table.member();
  assert.equal(member.game.word, secret.word);
  assert.equal(member.game.outcome, "solved");
  assert.equal(member.feed.some((entry) => entry.w === secret.word), true, "the guesses were public all along");
});

test("an earlier answer earns more than a later one", () => {
  const points = [];
  for (const wait of [1_000, 50_000]) {
    const table = new Table({ language: "en", rounds: 1, seconds: 60 });
    table.seat("ada", "bo");
    table.begin();
    const secret = makeSecret("en", 1, randomBelow, randomHex);
    table.send("ada", createCommit(secret));
    table.tick(wait);
    table.send("bo", createGuess(1, secret.word));
    table.send("ada", createReveal(secret));
    points.push(table.game.gain);
  }
  assert.ok(points[0] > points[1]);
  assert.ok(points[1] >= 50);
});

test("nobody guesses: the drawer reveals at the end and no one scores", () => {
  const table = new Table();
  table.seat("ada", "bo");
  table.begin();
  const secret = makeSecret("en", 1, randomBelow, randomHex);
  table.send("ada", createCommit(secret));
  table.send("bo", createGuess(1, "wrong"));
  table.send("ada", createReveal(secret));
  assert.equal(table.game.outcome, "timeout");
  assert.equal(table.game.word, secret.word);
  assert.ok(table.game.players.every((player) => player.s === 0));
});

test("a drawer who never commits or never reveals does not stall the game", () => {
  const table = new Table({ language: "en", rounds: 3, seconds: 60 });
  table.seat("ada", "bo", "cy");
  table.begin();
  table.tick(PICK_MS + 1);
  assert.equal(table.game.outcome, "skipped");
  assert.equal(table.game.phase, "between");
  table.tick(BETWEEN_MS + 1);
  assert.equal(table.game.round, 2);
  assert.equal(table.game.drawer, "bo", "the drawer rotates");
  const secret = makeSecret("en", 2, randomBelow, randomHex);
  table.send("bo", createCommit(secret));
  table.send("cy", createGuess(2, secret.word));
  table.tick(60_000 + REVEAL_GRACE_MS + 1);
  assert.equal(table.game.outcome, "void");
  assert.equal(table.game.word, null);
  assert.ok(table.game.players.every((player) => player.s === 0), "a missing reveal scores nothing");
  table.tick(BETWEEN_MS + 1);
  assert.equal(table.game.round, 3);
  assert.equal(table.game.drawer, "cy");
});

test("the game ends after the last round with a scoreboard and can start again", () => {
  const table = new Table({ language: "tr", rounds: 2, seconds: 30 });
  table.seat("ada", "bo");
  table.begin();
  for (const [round, drawer, guesser] of [[1, "ada", "bo"], [2, "bo", "ada"]]) {
    const secret = makeSecret("tr", round, randomBelow, randomHex);
    table.send(drawer, createCommit(secret));
    table.send(guesser, createGuess(round, secret.word));
    table.send(drawer, createReveal(secret));
    assert.equal(table.game.outcome, "solved");
    table.tick(BETWEEN_MS + 1);
  }
  assert.equal(table.game.phase, "over");
  assert.ok(winners(table.game).length >= 1);
  assert.equal(ranking(table.game)[0].s >= ranking(table.game)[1].s, true);
  assert.equal(startGame(table.host, table.now + 1), true, "play again from the end screen");
  assert.equal(table.game.round, 1);
  assert.ok(table.game.players.every((player) => player.s === 0));
  table.game.phase = "over";
  assert.equal(backToLobby(table.host), true);
  assert.equal(table.game.phase, "lobby");
});

test("seating: two players needed, twelve at most, a late joiner keeps playing", () => {
  const table = new Table();
  table.seat("ada");
  assert.equal(startGame(table.host, table.now), false);
  for (let index = 0; index < 20; index += 1) table.seat(`p${index}`);
  assert.equal(table.game.players.length, MAX_PLAYERS);
  assert.equal(startGame(table.host, table.now), true);
  table.send("late", createJoin("Late"));
  assert.equal(table.game.players.length, MAX_PLAYERS, "the table is full");
  const small = new Table();
  small.seat("ada", "bo");
  small.begin();
  small.send("cy", createJoin("Cy"));
  assert.equal(small.game.players.length, 3);
  small.send("cy", createJoin("Cyrus"));
  assert.equal(small.game.players[2].n, "Cyrus");
});

test("guesses are bounded per player and only count in the drawing phase of their round", () => {
  const table = new Table();
  table.seat("ada", "bo");
  table.begin();
  const secret = makeSecret("en", 1, randomBelow, randomHex);
  table.send("bo", createGuess(1, "early"));
  assert.equal(table.host.guesses.length, 0, "no guesses before the word is committed");
  table.send("ada", createCommit(secret));
  for (let index = 0; index < 40; index += 1) table.send("bo", createGuess(1, `try ${index}`));
  assert.equal(table.host.guesses.length, MAX_GUESSES_PER_PLAYER);
  table.send("bo", createGuess(2, secret.word));
  table.send("bo", { v: 1, kind: "guess", round: 1, w: "x".repeat(500) });
  assert.equal(table.host.guesses.length, MAX_GUESSES_PER_PLAYER);
});

test("a member takes the game's state from the deployer's newest revision only", () => {
  const game = (rev, extra = {}) => publicGame({ ...new Table().game, rev, ...extra });
  let state = initialState();
  const get = (payload, sender, sequence = 1) => makeUpdate(payload, { addr: sender }, sequence);
  state = reduce(state, get(game(5, { phase: "over" }), "mallory"), HOST);
  assert.equal(state.game, null, "a member cannot publish a state");
  state = reduce(state, get(game(3, { phase: "draw", round: 1 }), HOST), HOST);
  state = reduce(state, get(game(2, { phase: "lobby" }), HOST), HOST);
  assert.equal(state.game.phase, "draw", "an older revision arriving late changes nothing");
  state = reduce(state, get(game(4, { phase: "between", round: 1 }), HOST), HOST);
  assert.equal(state.game.phase, "between");
  const wide = cleanGame({
    ...game(1),
    players: Array.from({ length: 50 }, (_, index) => ({ a: `p${index}`, n: "N".repeat(200), s: -5 })),
    phase: "draw",
    commit: "nothex",
    outcome: "hacked",
  });
  assert.equal(wide.players.length, MAX_PLAYERS);
  assert.equal(wide.players[0].n.length, 40);
  assert.equal(wide.players[0].s, 0);
  assert.equal(wide.commit, null);
  assert.equal(wide.outcome, null);
  assert.equal(cleanGame({ ...game(1), phase: "bogus" }), null);
  assert.equal(cleanGame({ ...game(1), v: 2 }), null);
});

test("an offline host: the game pauses, its page replays the log, continues without repeating", () => {
  const first = new Table({ language: "en", rounds: 3, seconds: 60 });
  first.seat("ada", "bo", "cy");
  first.begin();
  const secret = makeSecret("en", 1, randomBelow, randomHex);
  first.send("ada", createCommit(secret));
  first.send("bo", createGuess(1, "wrong"));
  const log = first.log.slice();
  // The host goes away; a correct guess arrives meanwhile and only the log has it.
  log.push(makeUpdate(createGuess(1, secret.word), { addr: "cy" }, 500));

  const reopened = hostInitial(settingsFromSetup({ language: "en", rounds: 3, seconds: 60 }));
  const later = first.now + 6 * 3_600_000;
  for (const update of log) hostFold(reopened, update, later, HOST);
  assert.equal(reopened.game.phase, "draw");
  assert.equal(reopened.guesses.some((guess) => guess.a === "cy"), true);
  assert.equal(hostPublish(reopened), null, "a host that has caught up with nothing new publishes nothing");
  // Hours passed: the round gets a fresh clock so nobody loses it to the outage.
  assert.equal(hostResume(reopened, later + 1), true);
  assert.ok(reopened.game.endsAt > later);
  assert.equal(hostResume(reopened, later + 2), false, "it resumes once");
  assert.equal(hostPublish(reopened).phase, "draw");
  // The drawer's reveal settles the round exactly once, for the guess made while away.
  hostFold(reopened, makeUpdate(createReveal(secret), { addr: "ada" }, 600), later + 10, HOST);
  assert.equal(reopened.game.outcome, "solved");
  assert.equal(reopened.game.solver, "cy");
  assert.equal(hostPublish(reopened).phase, "between");
  assert.equal(hostPublish(reopened), null);
  hostFold(reopened, makeUpdate(createReveal(secret), { addr: "ada" }, 601), later + 11, HOST);
  assert.equal(reopened.game.players.find((player) => player.a === "ada").s, 25, "a repeated reveal scores nothing more");
});

test("a request that came in while the host was away changes the state it publishes when back", () => {
  const first = new Table();
  first.seat("ada", "bo");
  first.begin();
  const reopened = hostInitial(settingsFromSetup({ language: "en", rounds: 2, seconds: 60 }));
  for (const update of first.log) hostFold(reopened, update, first.now, HOST);
  assert.equal(hostPublish(reopened), null);
  // The drawer commits while the host is gone: its page folds it on return.
  const secret = makeSecret("en", 1, randomBelow, randomHex);
  hostFold(reopened, makeUpdate(createCommit(secret), { addr: "ada" }, 50), first.now + 5, HOST);
  const state = hostPublish(reopened);
  assert.equal(state.phase, "draw");
  assert.ok(state.rev > first.game.rev);
});

test("a sibling or member page cannot make its own state the host's", () => {
  const host = hostInitial(settingsFromSetup(null));
  hostFold(host, makeUpdate({ ...publicGame(host.game), rev: 9, phase: "over" }, { addr: "mallory" }, 1), 0, HOST);
  assert.equal(host.game.phase, "lobby");
  hostFold(host, makeUpdate({ yappersSetup: { language: "de", rounds: 9 } }, { addr: "mallory" }, 1), 0, HOST);
  assert.equal(host.game.lang, "en");
  hostFold(host, makeUpdate({ yappersSetup: { language: "de", rounds: 9, seconds: 45 } }, { addr: HOST }, 1), 0, HOST);
  assert.deepEqual([host.game.lang, host.game.rounds, host.game.secs], ["de", 9, 45]);
  assert.deepEqual(settingsFromSetup({ language: "klingon", rounds: 99, seconds: 1 }), { lang: "en", rounds: 6, secs: 90 });
});

test("drawing frames: out of order, lost, repeated, from another round or after a clear", () => {
  const canvas = resetCanvas(initialCanvas(), 1);
  const frame = (extra) => decodeFrame(encodeFrame({ t: "s", r: 1, k: 0, i: "a", o: 0, c: 1, w: 1, p: [1, 1, 2, 2], ...extra }));
  applyFrame(canvas, frame({}));
  applyFrame(canvas, frame({ o: 2, p: [3, 3, 4, 4] }));
  assert.deepEqual(strokesOf(canvas)[0].p, [1, 1, 2, 2, 3, 3, 4, 4]);
  // A repeat or an older, shorter chunk never shrinks the line.
  applyFrame(canvas, frame({}));
  assert.equal(strokesOf(canvas)[0].p.length, 8);
  // A lost chunk: the line carries on from what arrived.
  applyFrame(canvas, frame({ o: 9, p: [9, 9, 8, 8] }));
  assert.equal(strokesOf(canvas)[0].p.length, 12);
  // Another round's frame is ignored, a clear drops the picture and older strokes with it.
  applyFrame(canvas, frame({ r: 2, i: "b" }));
  assert.equal(strokesOf(canvas).length, 1);
  applyFrame(canvas, decodeFrame(encodeFrame({ t: "c", r: 1, k: 1 })));
  assert.equal(strokesOf(canvas).length, 0);
  applyFrame(canvas, frame({ i: "stale", k: 0 }));
  assert.equal(strokesOf(canvas).length, 0);
  applyFrame(canvas, frame({ i: "fresh", k: 1 }));
  assert.equal(strokesOf(canvas).length, 1);
  // A late joiner is brought up to date by the snapshot.
  const joiner = resetCanvas(initialCanvas(), 1);
  for (const snapshot of snapshotFrames(canvas)) applyFrame(joiner, decodeFrame(encodeFrame(snapshot)));
  assert.deepEqual(strokesOf(joiner), strokesOf(canvas));
});

test("drawing frames are bounded and malformed ones are dropped", () => {
  assert.equal(decodeFrame(new TextEncoder().encode("nope")), null);
  assert.equal(decodeFrame(new Uint8Array(100_000)), null);
  assert.equal(decodeFrame("text"), null);
  const raw = (frame) => new TextEncoder().encode(JSON.stringify({ v: 1, ...frame }));
  assert.equal(decodeFrame(raw({ t: "s", r: 1, i: "", p: [1, 1] })), null);
  assert.equal(decodeFrame(raw({ t: "s", r: 1, i: "a", p: [1, "x"] })), null);
  assert.equal(decodeFrame(raw({ t: "s", r: "1", i: "a", p: [1, 1] })), null);
  assert.equal(decodeFrame(raw({ t: "q", r: 1 })), null);
  const wild = decodeFrame(raw({ t: "s", r: 1, i: "a".repeat(80), c: 99, w: -1, o: -4, p: [99999, -5, 3, 3] }));
  assert.deepEqual(wild.p, [1000, 0, 3, 3]);
  assert.equal(wild.i.length, 24);
  assert.equal(wild.c, 0);
  assert.equal(encodeFrame({ t: "s", r: 1, i: "a", p: new Array(20000).fill(5) }), null);
  const canvas = resetCanvas(initialCanvas(), 1);
  for (let index = 0; index < MAX_STROKES + 50; index += 1) {
    applyFrame(canvas, decodeFrame(raw({ t: "s", r: 1, k: 0, i: `s${index}`, o: 0, c: 0, w: 0, p: [1, 1, 2, 2] })));
  }
  assert.equal(strokesOf(canvas).length, MAX_STROKES);
});

// The page ---------------------------------------------------------------------

const echoed = new WeakMap();

/// Hands the page an update; what the page itself sent comes back right after,
/// as the host delivers a device's own updates.
function deliver(peer, payload, sender, serial, max = serial) {
  const send = (body, from, number) => {
    for (const listener of peer.listeners) {
      listener({
        payload: body,
        yappers: { sender: { addr: from }, sequence: number },
        info: { serial: number, max_serial: Math.max(number, max), document: "", summary: "", deletion: false },
      });
    }
  };
  send(payload, sender, serial);
  for (let guard = 0; guard < 20; guard += 1) {
    const from = echoed.get(peer) ?? 0;
    if (from >= peer.sent.length) break;
    echoed.set(peer, from + 1);
    send(peer.sent[from], peer.selfAddr, 1000 + from);
  }
}

test("the host's page seats players, starts, judges a commit-reveal round and publishes the result", async () => {
  const peer = new FakePeer(HOST, "Host", { deployer: HOST, isHost: true });
  const app = await loadApp("../yapps/guess/app.js", peer);
  const states = () => peer.sent.filter((payload) => payload.kind === "state");
  deliver(peer, createJoin("Ada"), "ada", 1);
  deliver(peer, createJoin("Bo"), "bo", 2);
  assert.equal(states().at(-1).players.length, 2);
  app.flushFrames();
  const controls = app.document.getElementById("controls").children;
  assert.equal(controls.length > 0, true);
  controls.find((node) => /Start the game/.test(nodeText(node))).emit("click");
  assert.equal(states().at(-1).phase, "pick");
  assert.equal(states().at(-1).drawer, "ada");
  const secret = makeSecret("en", 1, randomBelow, randomHex);
  deliver(peer, createCommit(secret), "ada", 3);
  assert.equal(states().at(-1).phase, "draw");
  deliver(peer, createGuess(1, secret.word), "bo", 4);
  deliver(peer, createReveal(secret), "ada", 5);
  const last = states().at(-1);
  assert.equal(last.phase, "between");
  assert.equal(last.solver, "bo");
  assert.equal(last.word, secret.word);
  for (const payload of peer.sent.filter((item) => item.round === undefined || item.kind === "state")) {
    if (payload.kind === "state" && payload.phase !== "between") assert.equal(payload.word, null);
  }
  app.restore();
});

test("a sibling device and a read-only member never publish the game state", async () => {
  for (const options of [{ isHost: false }, { isHost: true, canWrite: false }]) {
    const peer = new FakePeer(HOST, "Host", { deployer: HOST, ...options });
    const app = await loadApp("../yapps/guess/app.js", peer);
    deliver(peer, createJoin("Ada"), "ada", 1);
    deliver(peer, createJoin("Bo"), "bo", 2);
    assert.equal(peer.sent.filter((payload) => payload.kind === "state").length, 0);
    app.restore();
  }
});

test("the drawer's page commits to a word, keeps it secret, and reveals it when it is guessed", async () => {
  const peer = new FakePeer("ada", "Ada", { deployer: HOST, deployerName: "Sam" });
  const app = await loadApp("../yapps/guess/app.js", peer);
  assert.match(nodeText(app.document.getElementById("away")), /Sam's Yapp host is offline/);
  const base = { v: 1, kind: "state", rev: 1, phase: "pick", round: 1, rounds: 3, secs: 60, lang: "en", players: [{ a: "ada", n: "Ada", s: 0 }, { a: "bo", n: "Bo", s: 0 }], drawer: "ada", len: 0, commit: null, endsAt: Date.now() + 30_000, word: null, solver: null, outcome: null, gain: 0 };
  deliver(peer, base, HOST, 1);
  const commit = peer.sent.find((payload) => payload.kind === "commit");
  assert.ok(commit, "the drawer commits as soon as it is the drawer");
  assert.match(commit.h, /^[0-9a-f]{64}$/);
  for (const payload of peer.sent) assert.equal(JSON.stringify(payload).includes("salt"), false, "no salt before the reveal");
  deliver(peer, { ...base, rev: 2, phase: "draw", commit: commit.h, len: commit.len }, HOST, 2);
  assert.equal(peer.sent.some((payload) => payload.kind === "reveal"), false);
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /Your word: /);
  assert.equal(nodeText(app.document.getElementById("word")).length > 0, true);
  // Wrong guesses reveal nothing; the right one makes the drawer reveal.
  let serial = 3;
  for (const word of WORDS.en) {
    deliver(peer, createGuess(1, word), "bo", serial);
    serial += 1;
    if (peer.sent.some((payload) => payload.kind === "reveal")) break;
  }
  const reveal = peer.sent.find((payload) => payload.kind === "reveal");
  assert.ok(reveal);
  assert.equal(commitOf(1, reveal.salt, reveal.word), commit.h);
  assert.equal(peer.sent.filter((payload) => payload.kind === "reveal").length, 1);
  app.restore();
});

test("a guesser's page sends guesses, shows the masked word and the host-offline line when the clock overruns", async () => {
  const peer = new FakePeer("bo", "Bo", { deployer: HOST, deployerName: "Sam" });
  const app = await loadApp("../yapps/guess/app.js", peer);
  const state = { v: 1, kind: "state", rev: 1, phase: "draw", round: 2, rounds: 3, secs: 60, lang: "en", players: [{ a: "ada", n: "Ada", s: 0 }, { a: "bo", n: "Bo", s: 0 }], drawer: "ada", len: 5, commit: "a".repeat(64), endsAt: Date.now() + 30_000, word: null, solver: null, outcome: null, gain: 0 };
  deliver(peer, state, HOST, 1);
  app.flushFrames();
  assert.equal(nodeText(app.document.getElementById("word")), "_ _ _ _ _");
  app.document.getElementById("guess").value = "  tiger ";
  app.document.getElementById("send").emit("click");
  assert.deepEqual(peer.sent.at(-1), { v: 1, kind: "guess", round: 2, w: "tiger" });
  // A forged state from a member changes nothing.
  deliver(peer, { ...state, rev: 9, phase: "over" }, "mallory", 2);
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("status")), /Round 2 of 3/);
  deliver(peer, { ...state, rev: 2, endsAt: Date.now() - 20_000 }, HOST, 3);
  app.flushFrames();
  assert.match(nodeText(app.document.getElementById("away")), /Sam's Yapp host is offline/);
  app.restore();
});

test("the page speaks the six languages", async () => {
  for (const [language, word] of [["tr", "Çiz ve tahmin et"], ["de", "Zeichnen"], ["es", "Dibuja"], ["fr", "Dessine"], ["pt-BR", "Desenhe"]]) {
    const peer = new FakePeer("ada", "Ada", { deployer: HOST });
    const app = await loadApp("../yapps/guess/app.js", peer, language);
    assert.match(nodeText(app.document.getElementById("title")), new RegExp(word));
    app.restore();
  }
});

// Final review: the host's clock decides the end of a round; a new game gets new words.

test("the host's own clock ends the guessing; the drawer then reveals and a late guess scores nothing", () => {
  const table = new Table({ language: "en", rounds: 2, seconds: 60 });
  table.seat("ada", "bo", "cy");
  table.begin();
  const secret = makeSecret("en", 1, randomBelow, randomHex);
  table.send("ada", createCommit(secret));
  assert.equal(table.game.timeUp, false);
  table.tick(60_001);
  assert.equal(table.game.phase, "draw", "the round waits for the reveal");
  assert.equal(table.game.timeUp, true);
  assert.equal(table.member().game.timeUp, true, "members and the drawer see the time is up");
  table.send("cy", createGuess(1, secret.word));
  table.send("ada", createReveal(secret));
  assert.equal(table.game.outcome, "timeout");
  assert.ok(table.game.players.every((player) => player.s === 0));
  table.tick(BETWEEN_MS + 1);
  assert.equal(table.game.timeUp, false, "the next round starts open");
});

test("a host back after an outage reopens a round whose time ran out while it was away", () => {
  const table = new Table();
  table.seat("ada", "bo");
  table.begin();
  table.send("ada", createCommit(makeSecret("en", 1, randomBelow, randomHex)));
  table.tick(60_001);
  assert.equal(table.game.timeUp, true);
  table.host.resumed = false;
  assert.equal(hostResume(table.host, table.now + 3_600_000), true);
  assert.equal(table.game.timeUp, false);
});

const drawState = (extra) => ({ v: 1, kind: "state", rev: 1, phase: "pick", round: 1, rounds: 3, secs: 60, lang: "en", players: [{ a: "ada", n: "Ada", s: 0 }, { a: "bo", n: "Bo", s: 0 }], drawer: "ada", len: 0, commit: null, endsAt: Date.now() + 30_000, word: null, solver: null, outcome: null, gain: 0, ...extra });

test("the drawer reveals when the host says time is up, not by its own clock", async () => {
  const peer = new FakePeer("ada", "Ada", { deployer: HOST, deployerName: "Sam" });
  const app = await loadApp("../yapps/guess/app.js", peer);
  deliver(peer, drawState({ match: 1 }), HOST, 1);
  const commit = peer.sent.find((payload) => payload.kind === "commit");
  assert.ok(commit);
  // The drawer's clock runs a minute ahead of the host's: the deadline looks past.
  deliver(peer, drawState({ match: 1, rev: 2, phase: "draw", commit: commit.h, len: commit.len, endsAt: Date.now() - 60_000 }), HOST, 2);
  assert.equal(peer.sent.some((payload) => payload.kind === "reveal"), false, "no early reveal");
  deliver(peer, drawState({ match: 1, rev: 3, phase: "draw", commit: commit.h, len: commit.len, endsAt: Date.now() - 60_000, timeUp: true }), HOST, 3);
  const reveal = peer.sent.find((payload) => payload.kind === "reveal");
  assert.ok(reveal, "the host's time-up makes the drawer reveal");
  assert.equal(commitOf(1, reveal.salt, reveal.word), commit.h);
  app.restore();
});

test("the drawer picks a new word for the same round of the next game", async () => {
  const peer = new FakePeer("ada", "Ada", { deployer: HOST });
  const app = await loadApp("../yapps/guess/app.js", peer);
  deliver(peer, drawState({ match: 1 }), HOST, 1);
  const first = peer.sent.find((payload) => payload.kind === "commit");
  assert.ok(first);
  deliver(peer, drawState({ match: 1, rev: 2, phase: "draw", commit: first.h, len: first.len, timeUp: true }), HOST, 2);
  assert.ok(peer.sent.some((payload) => payload.kind === "reveal"));
  deliver(peer, drawState({ match: 1, rev: 3, phase: "over", round: 3, drawer: null, endsAt: null }), HOST, 3);
  deliver(peer, drawState({ match: 2, rev: 4 }), HOST, 4);
  const commits = peer.sent.filter((payload) => payload.kind === "commit");
  assert.equal(commits.length, 2, "the new game's round 1 gets a commit");
  assert.notEqual(commits[1].h, first.h, "never the old, already revealed word");
  app.restore();
});

test("a guesser does not call the host offline while it waits for the drawer's reveal", async () => {
  const peer = new FakePeer("bo", "Bo", { deployer: HOST, deployerName: "Sam" });
  const app = await loadApp("../yapps/guess/app.js", peer);
  deliver(peer, drawState({ phase: "draw", len: 5, commit: "a".repeat(64), endsAt: Date.now() - 8_000, timeUp: true }), HOST, 1);
  app.flushFrames();
  assert.equal(app.document.getElementById("away").hidden, true);
  app.restore();
});

test("hostile requests and states never throw, never pollute a prototype and never score", () => {
  const table = new Table();
  table.seat("ada", "bo");
  table.begin();
  const secret = makeSecret("en", 1, randomBelow, randomHex);
  table.send("ada", createCommit(secret));
  let member = table.member();
  for (const payload of [
    null, 3, [], { v: 1 },
    { v: 1, kind: "join", name: { toString: 1 } },
    { v: 1, kind: "guess", round: Number.NaN, w: secret.word },
    { v: 1, kind: "guess", round: 1, w: ["x"] },
    { v: 1, kind: "commit", round: 1, h: { a: 1 }, len: Infinity },
    { v: 1, kind: "reveal", round: 1, word: { a: 1 }, salt: null },
    { v: 1, kind: "state", rev: 1e12, phase: "over", players: "x" },
    { __proto__: { v: 1 }, kind: "guess" },
    { yappersSetup: { rounds: "1e9", seconds: -1, language: "__proto__" } },
  ]) {
    const update = makeUpdate(payload, { addr: "mallory" }, 900);
    hostFold(table.host, update, table.now, HOST);
    member = reduce(member, update, HOST);
  }
  assert.equal(table.game.phase, "draw");
  assert.ok(table.game.players.every((player) => player.s === 0));
  assert.equal(member.game.phase, "draw");
  assert.equal({}.v, undefined);
  assert.equal(cleanGame({ v: 1, kind: "state", phase: "draw", players: [null, 5, { a: { b: 1 } }] }).players.length, 0);
});

test("a stored log that starts after the host's wait is not republished state by state", async () => {
  const HOSTED = "deniz";
  const peer = new FakePeer(HOSTED, "Deniz", { deployer: HOSTED, isHost: true });
  const app = await loadApp("../yapps/guess/app.js", peer);
  // The wait for a log ran out before the host delivered it.
  app.runTimers();
  const before = peer.sent.filter((payload) => payload.kind === "state").length;
  const log = [createJoin("Ada"), createJoin("Bob"), createJoin("Cy")];
  log.forEach((payload, index) => {
    for (const listener of peer.listeners) {
      listener({
        payload,
        yappers: { sender: { addr: `p${index}` }, sequence: index + 1 },
        info: { serial: index + 1, max_serial: log.length, document: "", summary: "", deletion: false },
      });
    }
  });
  const after = peer.sent.filter((payload) => payload.kind === "state").length;
  assert.equal(after - before, 1, "one state once the log is in, not one per stored update");
  app.restore();
});
