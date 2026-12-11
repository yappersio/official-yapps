// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Yappers checkpoints (`checkpoint.js`, final audit 2026-12-10): a device whose share fills sends
// a checkpoint and the host releases every earlier update of that device. These tests check the
// shared helper, then, per Yapp, that a device which never saw the released updates (only the
// other members' updates and the checkpoint) derives the same state as one that saw everything.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  CHECKPOINT_KEY,
  PART_BYTES,
  createCheckpointer,
  entryOf,
  expand,
  parts,
} from "../yapps/checklist/checkpoint.js";
import * as checklist from "../yapps/checklist/logic.js";
import * as chess from "../yapps/chess/logic.js";
import * as dice from "../yapps/dice/logic.js";
import * as guess from "../yapps/guess/logic.js";
import * as poll from "../yapps/poll/logic.js";
import * as tictactoe from "../yapps/tictactoe/logic.js";
import * as watch from "../yapps/watch-together/logic.js";
import * as when from "../yapps/when/logic.js";
import * as whiteboard from "../yapps/whiteboard/logic.js";
import * as xox from "../yapps/xox-arena/logic.js";
import * as boncuk from "../yapps/boncuk/logic.js";

const YAPPS = [
  "boncuk",
  "checklist",
  "chess",
  "dice",
  "guess",
  "poll",
  "tictactoe",
  "watch-together",
  "when",
  "whiteboard",
  "xox-arena",
];

const ADA = { addr: "ada", name: "Ada" };
const EMRE = { addr: "emre", name: "Emre" };

/// A log: every update with its author's verified address, device and per-device sequence.
class Log {
  constructor() {
    this.updates = [];
    this.next = new Map();
  }

  add(payload, who) {
    const sequence = (this.next.get(who.addr) ?? 0) + 1;
    this.next.set(who.addr, sequence);
    const serial = this.updates.length + 1;
    const update = {
      payload: structuredClone(payload),
      serial,
      max_serial: serial,
      yappers: { sender: { addr: who.addr, device: `${who.addr}-phone` }, sequence, seen: [] },
    };
    this.updates.push(update);
    return update;
  }

  own(who) {
    return this.updates
      .filter((update) => update.yappers.sender.addr === who.addr)
      .map((update) => ({ update, entry: entryOf(update) }));
  }

  /// What a fresh device holds after `who` checkpointed with `entries`: every other author's
  /// updates and the checkpoint parts, with `who`'s earlier updates released.
  released(who, entries) {
    const kept = this.updates.filter((update) => update.yappers.sender.addr !== who.addr);
    const sequence = (this.next.get(who.addr) ?? 0) + 1;
    const out = [...kept];
    parts(entries).forEach((part, index) => {
      out.push({
        payload: structuredClone(part),
        serial: 0,
        max_serial: 0,
        yappers: { sender: { addr: who.addr, device: `${who.addr}-phone` }, sequence: sequence + index, seen: [] },
      });
    });
    // Arrival order on the fresh device: the checkpoint first, then everything else.
    return [...out.slice(kept.length), ...kept];
  }
}

function fold(updates, reduce, state) {
  for (const update of updates) {
    for (const one of expand(update)) state = reduce(state, one);
  }
  return state;
}

test("every Yapp ships the same checkpoint helper", () => {
  const canonical = readFileSync(new URL("../yapps/checklist/checkpoint.js", import.meta.url), "utf8");
  for (const name of YAPPS) {
    const copy = readFileSync(new URL(`../yapps/${name}/checkpoint.js`, import.meta.url), "utf8");
    assert.equal(copy, canonical, `${name}/checkpoint.js`);
  }
});

test("a checkpoint replays only its own sender's operations, with their own sequence", () => {
  const update = {
    payload: {
      [CHECKPOINT_KEY]: [
        { p: { v: 1, kind: "add" }, s: 3, d: "old-phone" },
        { p: { v: 1, kind: "made-up" } },
        { p: { [CHECKPOINT_KEY]: [{ p: { v: 1 } }] } },
        { s: 4 },
      ],
    },
    yappers: { sender: { addr: "ada", device: "phone" }, sequence: 9, carry: true },
  };
  const out = expand(update);
  assert.equal(out.length, 2, "a nested checkpoint or an entry without payload is skipped");
  assert.deepEqual(out[0].payload, { v: 1, kind: "add" });
  assert.equal(out[0].yappers.sender.addr, "ada");
  assert.equal(out[0].yappers.sender.device, "old-phone");
  assert.equal(out[0].yappers.sequence, 3);
  assert.equal(out[1].yappers.sequence, 9, "a made-up entry takes the checkpoint's sequence");
  assert.notEqual(out[0].yappers.carry, true, "a replayed operation is never a carried state");
  const plain = { payload: { v: 1 }, yappers: {} };
  assert.deepEqual(expand(plain), [plain]);
});

test("a large checkpoint splits into parts under the update bound", () => {
  const entries = Array.from({ length: 300 }, (_, index) => ({ p: { v: 1, text: "x".repeat(200), index }, s: index }));
  const split = parts(entries);
  assert.ok(split.length > 1);
  for (const part of split) {
    assert.ok(new TextEncoder().encode(JSON.stringify(part)).length <= PART_BYTES);
  }
  assert.deepEqual(split.flatMap((part) => part[CHECKPOINT_KEY]), entries);
  assert.deepEqual(parts([]), [{ [CHECKPOINT_KEY]: [] }]);
});

function fakeHost({ storage = "open", withCheckpoint = true } = {}) {
  const host = {
    selfAddr: "ada",
    sent: [],
    sendUpdate(payload) {
      this.sent.push({ checkpoint: false, payload });
    },
    yappers: { canWrite: true, storage, listeners: [] },
  };
  if (withCheckpoint) {
    host.yappers.sendCheckpoint = (payload) => host.sent.push({ checkpoint: true, payload });
    host.yappers.onStorageChange = (listener) => host.yappers.listeners.push(listener);
  }
  return host;
}

test("the page checkpoints when the share is nearly full, once the log is in", () => {
  const host = fakeHost();
  const handled = [];
  const checkpoints = createCheckpointer(host, (own) => own.map((item) => item.entry));
  const listener = checkpoints.listen((update) => handled.push(update));
  assert.equal(checkpoints.watch(), true);
  listener({ payload: { v: 1, n: 1 }, serial: 1, max_serial: 2, yappers: { sender: { addr: "ada" }, sequence: 1 } });
  host.yappers.listeners[0]("nearly_full");
  assert.equal(host.sent.length, 0, "the log is still coming in");
  listener({ payload: { v: 1, n: 2 }, serial: 2, max_serial: 2, yappers: { sender: { addr: "emre" }, sequence: 1 } });
  assert.equal(host.sent.length, 1);
  assert.equal(host.sent[0].checkpoint, true);
  assert.deepEqual(host.sent[0].payload[CHECKPOINT_KEY], [{ p: { v: 1, n: 1 }, s: 1 }]);
  host.yappers.listeners[0]("full");
  assert.equal(host.sent.length, 1, "one checkpoint per fill");
  host.yappers.listeners[0]("open");
  host.yappers.listeners[0]("nearly_full");
  assert.equal(host.sent.length, 2, "a later fill sends another");
  assert.equal(handled.length, 2);
});

test("a host without checkpoints, or a read-only page, never sends one", () => {
  const plain = fakeHost({ storage: "nearly_full", withCheckpoint: false });
  const checkpoints = createCheckpointer(plain, () => []);
  checkpoints.listen(() => {})({ payload: {}, serial: 1, max_serial: 1, yappers: {} });
  assert.equal(checkpoints.watch(), false);
  assert.equal(checkpoints.send(), false);
  assert.equal(plain.sent.length, 0);
  const none = createCheckpointer({ sendUpdate() {} }, () => []);
  assert.equal(none.watch(), false);
  const reader = fakeHost({ storage: "nearly_full" });
  reader.yappers.canWrite = false;
  const quiet = createCheckpointer(reader, () => []);
  quiet.listen(() => {})({ payload: {}, serial: 1, max_serial: 1, yappers: {} });
  quiet.watch();
  assert.equal(reader.sent.length, 0);
});

test("checklist: the checkpoint keeps each item's newest own operations", () => {
  const log = new Log();
  const milk = checklist.createAdd("Milk", ADA, 1_000);
  log.add(milk, ADA);
  log.add(checklist.createAdd("Eggs", EMRE, 1_001), EMRE);
  for (let index = 0; index < 20; index += 1) log.add(checklist.createCheck(milk.id, index % 2 === 0, ADA, 1_010 + index), ADA);
  const bread = checklist.createAdd("Bread", ADA, 1_100);
  log.add(bread, ADA);
  log.add(checklist.createRemove(bread.id, ADA, 1_101), ADA);
  const entries = checklist.checkpointEntries(log.own(ADA));
  assert.equal(entries.length, 4, "milk add, its last check, bread add and remove");
  const full = fold(log.updates, checklist.reduce, checklist.initialState());
  const fresh = fold(log.released(ADA, entries), checklist.reduce, checklist.initialState());
  assert.deepEqual(checklist.visibleItems(fresh), checklist.visibleItems(full));
  // A device that holds everything and the checkpoint too stays the same.
  const both = fold([...log.updates, ...log.released(ADA, entries)], checklist.reduce, checklist.initialState());
  assert.deepEqual(checklist.visibleItems(both), checklist.visibleItems(full));
});

test("poll and when: each device's newest vote or mark and the setup survive", () => {
  const log = new Log();
  log.add({ yappersSetup: { question: "Lunch?", options: ["Pizza", "Soup"], mode: "single" } }, ADA);
  const pollState = () => poll.reduce(poll.initialState(), log.updates[0], ADA.addr);
  let state = pollState();
  for (let index = 0; index < 10; index += 1) {
    const vote = poll.createVote(state, ADA.addr, state.options[index % 2].id, 2_000 + index);
    log.add(vote, ADA);
    state = poll.reduce(state, log.updates.at(-1), ADA.addr);
  }
  log.add({ v: 1, kind: "vote", choices: [state.options[1].id], at: 3_000 }, EMRE);
  const entries = poll.checkpointEntries(log.own(ADA));
  assert.equal(entries.length, 2, "the setup and the newest vote");
  const reducePoll = (current, update) => poll.reduce(current, update, ADA.addr);
  const full = fold(log.updates, reducePoll, poll.initialState());
  const fresh = fold(log.released(ADA, entries), reducePoll, poll.initialState());
  assert.deepEqual(poll.results(fresh), poll.results(full));

  const marks = new Log();
  for (let index = 0; index < 5; index += 1) marks.add(when.createMark([[100 + index, 102 + index]], "Ada", 4_000 + index), ADA);
  marks.add(when.createMark([[100, 104]], "Emre", 4_100), EMRE);
  const markEntries = when.checkpointEntries(marks.own(ADA));
  assert.equal(markEntries.length, 1);
  const reduceWhen = (current, update) => when.reduce(current, update, "");
  const fullWhen = fold(marks.updates, reduceWhen, when.initialState());
  const freshWhen = fold(marks.released(ADA, markEntries), reduceWhen, when.initialState());
  assert.deepEqual([...freshWhen.marks.entries()], [...fullWhen.marks.entries()]);
});

test("watch together: the newest durable state is the checkpoint", () => {
  const log = new Log();
  for (let index = 0; index < 6; index += 1) {
    log.add({ v: 1, media: { name: "a", size: 1, hash: "ab" }, playing: index % 2 === 0, position: index, rate: 1, at: 5_000 + index, dev: "d1" }, ADA);
  }
  const entries = watch.checkpointEntries(log.own(ADA));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].p.position, 5);
});

test("dice: a released result is never rolled again, and a member keeps its open requests", () => {
  const log = new Log();
  log.add({ yappersSetup: { title: "Board night" } }, ADA);
  const requests = [];
  for (let index = 0; index < 3; index += 1) {
    requests.push(log.add(dice.createRequest("coin", {}, `r${index}`, "Emre"), EMRE));
  }
  let keeper = dice.hostInitial();
  for (const update of log.updates) keeper = dice.hostFold(keeper, update, ADA.addr);
  for (const result of dice.hostDrain(keeper, () => 0)) log.add(result, ADA);
  const open = log.add(dice.createRequest("coin", {}, "r9", "Emre"), EMRE);
  let member = dice.initialState();
  for (const update of log.updates) member = dice.reduce(member, update, ADA.addr);
  for (const update of log.updates) keeper = dice.hostFold(keeper, update, ADA.addr);

  const hostEntries = dice.checkpointEntries(log.own(ADA), { seen: member.seen, answered: keeper.answered });
  // A host page that reopens on the released log: the three answered requests stay answered.
  let reopened = dice.hostInitial();
  for (const update of log.released(ADA, hostEntries)) {
    for (const one of expand(update)) reopened = dice.hostFold(reopened, one, ADA.addr);
  }
  assert.deepEqual(reopened.pending.map((item) => item.rid), ["r9"]);
  const memberView = fold(log.released(ADA, hostEntries), (state, update) => dice.reduce(state, update, ADA.addr), dice.initialState());
  assert.equal(memberView.results.length, 3);

  const memberEntries = dice.checkpointEntries(log.own(EMRE), { seen: member.seen });
  assert.deepEqual(memberEntries.map((entry) => entry.p.rid), [open.payload.rid]);
  assert.equal(requests.length, 3);
});

test("tic-tac-toe: after rounds of play, the released log derives the same game", () => {
  const ada = { ...ADA };
  const emre = { ...EMRE };
  const log = new Log();
  let state = tictactoe.initialState();
  const play = (payload, who) => {
    state = tictactoe.reduce(state, log.add(payload, who));
  };
  play(tictactoe.createJoin(ada, 1), ada);
  play(tictactoe.createJoin(emre, 2), emre);
  let now = 10;
  for (let round = 0; round < 3; round += 1) {
    for (const cell of [0, 3, 1, 4, 2]) {
      const game = tictactoe.derive(state);
      const who = game.nextAddr === ada.addr ? ada : emre;
      play(tictactoe.createMove(game, cell, who, (now += 1)), who);
    }
    for (const who of [ada, emre]) play(tictactoe.createRematch(tictactoe.derive(state), state, who, (now += 1)), who);
  }
  play(tictactoe.createMove(tictactoe.derive(state), 4, tictactoe.derive(state).nextAddr === ada.addr ? ada : emre, (now += 1)), tictactoe.derive(state).nextAddr === ada.addr ? ada : emre);
  const full = tictactoe.derive(state);
  assert.equal(full.round, 3);
  const entries = tictactoe.checkpointEntries(log.own(ada), state);
  assert.ok(entries.length < log.own(ada).length, "earlier rounds' moves are released");
  const fresh = tictactoe.derive(fold(log.released(ada, entries), tictactoe.reduce, tictactoe.initialState()));
  assert.equal(fresh.round, full.round);
  assert.deepEqual(fresh.board, full.board);
  assert.deepEqual(fresh.players, full.players);
});

test("chess: votes that name a released round's end move the game on; early votes still do not", () => {
  const log = new Log();
  let state = chess.initialState();
  const act = (payload, who) => {
    assert.ok(payload);
    state = chess.reduce(state, log.add(payload, who));
  };
  let now = 1;
  act(chess.createSit(chess.derive(state), state, "w", ADA, (now += 1)), ADA);
  act(chess.createSit(chess.derive(state), state, "b", EMRE, (now += 1)), EMRE);
  const fools = ["f2f3", "e7e5", "g2g4", "d8h4"];
  for (let round = 0; round < 2; round += 1) {
    // Seats swap every round, so the same mate falls to whoever is white.
    for (const uci of fools) {
      const game = chess.derive(state);
      const who = game.turnAddr === ADA.addr ? ADA : EMRE;
      act(chess.createMove(game, uci, who, (now += 1)), who);
    }
    assert.ok(chess.derive(state).result);
    for (const who of [ADA, EMRE]) act(chess.createRematch(chess.derive(state), who, (now += 1)), who);
  }
  const game = chess.derive(state);
  act(chess.createMove(game, "e2e4", game.turnAddr === ADA.addr ? ADA : EMRE, (now += 1)), game.turnAddr === ADA.addr ? ADA : EMRE);
  const full = chess.derive(state);
  assert.equal(full.round, 2);

  // Both players checkpoint: every move of the two finished games is released.
  const adaEntries = chess.checkpointEntries(log.own(ADA), state);
  const emreEntries = chess.checkpointEntries(log.own(EMRE), state);
  assert.ok(adaEntries.length < log.own(ADA).length);
  const fresh = fold(
    [...parts(adaEntries), ...parts(emreEntries)].map((part, index) => ({
      payload: part,
      yappers: { sender: { addr: index < parts(adaEntries).length ? ADA.addr : EMRE.addr, device: "x" }, sequence: 1_000 + index },
    })),
    chess.reduce,
    chess.initialState(),
  );
  const view = chess.derive(fresh);
  assert.equal(view.round, full.round);
  assert.deepEqual(view.history, full.history);
  assert.equal(view.seats.w.addr, full.seats.w.addr);
});

test("xox arena: the referee page continues from its own board when the requests are released", () => {
  let referee = xox.refereeInitial();
  const ann = "ann";
  const bob = "bob";
  for (const [payload, sender] of [
    [xox.createJoin(), ann],
    [xox.createJoin(), bob],
    [{ v: 1, type: "move", kind: "move", cell: 0, round: 0 }, ann],
    [{ v: 1, type: "move", kind: "move", cell: 4, round: 0 }, bob],
  ]) {
    referee = xox.refereeApply(referee, payload, sender, 1_000);
  }
  const board = xox.boardPayload(referee);
  const resumed = xox.refereeResume(xox.refereeInitial(), board);
  assert.deepEqual(xox.boardPayload(resumed), board);
  const next = xox.refereeApply(resumed, { v: 1, type: "move", kind: "move", cell: 1, round: 0 }, ann, 1_001);
  assert.equal(next.board[1], "x");
  // An older board never rolls the referee back.
  assert.equal(xox.refereeResume(next, board), next);

  const log = new Log();
  log.add(xox.createJoin(), ADA);
  log.add({ v: 1, type: "move", kind: "move", cell: 0, round: 0 }, ADA);
  log.add({ v: 1, type: "again", kind: "again", round: 0 }, ADA);
  log.add({ v: 1, type: "move", kind: "move", cell: 2, round: 1 }, ADA);
  const entries = xox.checkpointEntries(log.own(ADA), { round: 1 });
  assert.deepEqual(entries.map((entry) => entry.p.kind), ["join", "move"]);
});

test("draw & guess: the host's newest state and the current round's requests survive", () => {
  const log = new Log();
  log.add({ yappersSetup: { rounds: "3" } }, ADA);
  for (let rev = 1; rev <= 5; rev += 1) log.add({ v: 1, kind: "state", rev, round: rev }, ADA);
  log.add(guess.createJoin("Ada"), ADA);
  log.add(guess.createGuess(4, "cat"), ADA);
  log.add(guess.createGuess(5, "dog"), ADA);
  const entries = guess.checkpointEntries(log.own(ADA), { game: { round: 5 } });
  assert.deepEqual(
    entries.map((entry) => entry.p.yappersSetup ? "setup" : `${entry.p.kind}${entry.p.rev ?? entry.p.w ?? ""}`),
    ["setup", "state5", "join", "guessdog"],
  );
});

test("whiteboard: the checkpoint redraws the live strokes and keeps the undos", () => {
  const log = new Log();
  let state = whiteboard.initialState();
  const draw = (who, id, at) => {
    const strokes = whiteboard.strokesFromPath([10, 10, 200, 200, 400, 100], { id, colour: 1, size: 1, erase: false, at, epoch: 0 });
    for (const batch of whiteboard.packBatches(strokes)) state = whiteboard.reduce(state, log.add(batch, who), ADA.addr);
  };
  for (let index = 0; index < 30; index += 1) draw(ADA, `a${index}`, 100 + index);
  draw(EMRE, "e0", 500);
  state = whiteboard.reduce(state, log.add({ v: 1, kind: "undo", ids: ["a3.0"] }, ADA), ADA.addr);
  const entries = whiteboard.checkpointEntries(log.own(ADA), state, ADA.addr);
  const reduceBoard = (current, update) => whiteboard.reduce(current, update, ADA.addr);
  const full = whiteboard.visibleStrokes(fold(log.updates, reduceBoard, whiteboard.initialState()));
  const fresh = whiteboard.visibleStrokes(fold(log.released(ADA, entries), reduceBoard, whiteboard.initialState()));
  assert.deepEqual(fresh, full);
  assert.ok(entries.some((entry) => entry.p.kind === "undo"));
});

test("boncuk: the keeper keeps the revisions still newest for someone, a member its uncounted claims", () => {
  const log = new Log();
  log.add({ v: 1, kind: "ledger", rev: 1, total: 1, claims: 1, balances: { emre: 1 }, at: 10, upto: 1 }, ADA);
  log.add({ v: 1, kind: "ledger", rev: 2, total: 2, claims: 2, balances: { emre: 2 }, at: 20, upto: 2 }, ADA);
  log.add({ v: 1, kind: "ledger", rev: 3, total: 3, claims: 3, balances: { zoe: 1 }, at: 30, upto: 3 }, ADA);
  let keeper = boncuk.keeperInitial();
  for (const update of log.updates) keeper = boncuk.keeperAbsorb(keeper, update.payload);
  const entries = boncuk.checkpointEntries(log.own(ADA), { keeper });
  assert.deepEqual(entries.map((entry) => entry.p.rev), [2, 3]);
  let reopened = boncuk.keeperInitial();
  for (const entry of entries) reopened = boncuk.keeperAbsorb(reopened, entry.p);
  assert.deepEqual(reopened.balances, keeper.balances);
  assert.equal(reopened.total, keeper.total);

  const claims = new Log();
  claims.add(boncuk.createClaim("Emre", 15), EMRE);
  claims.add(boncuk.createClaim("Emre", 35), EMRE);
  const memberEntries = boncuk.checkpointEntries(claims.own(EMRE), { ledgerAt: 30 });
  assert.deepEqual(memberEntries.map((entry) => entry.p.at), [35]);
});
