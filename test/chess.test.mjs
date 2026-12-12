// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  checkpointEntries,
  createDrawAccept,
  createDrawOffer,
  createMove,
  createRematch,
  createResign,
  createSit,
  derive,
  exportState,
  fromFen,
  initialState,
  insufficientMaterial,
  legalMoves,
  moveUci,
  newGame,
  perft,
  playUci,
  reduce,
  START_FEN,
  toFen,
  toSan,
} from "../yapps/chess/logic.js";
import { timeline } from "../yapps/chess/review.js";
import { loadApp, nodeText } from "./dom.mjs";
import { makeUpdate, Network } from "./host.mjs";

// ---------------------------------------------------------------------------
// Rules engine.

const PERFT = [
  ["start position", START_FEN, [20, 400, 8902]],
  ["kiwipete", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", [48, 2039, 97862]],
  ["position 3 (en passant, pins)", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", [14, 191, 2812, 43238]],
  ["position 4 (promotions, castling)", "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", [6, 264, 9467]],
  ["position 5", "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", [44, 1486, 62379]],
];

for (const [name, fen, counts] of PERFT) {
  test(`perft: ${name}`, () => {
    const position = fromFen(fen);
    counts.forEach((expected, index) => {
      assert.equal(perft(position, index + 1), expected, `depth ${index + 1}`);
    });
  });
}

function play(line, fen = START_FEN) {
  const game = newGame(fen);
  for (const uci of line) assert.ok(playUci(game, uci), `${uci} must be legal`);
  return game;
}

const ucis = (fen) => legalMoves(fromFen(fen)).map(moveUci);

test("FEN round-trips", () => {
  for (const [, fen] of PERFT) assert.equal(toFen(fromFen(fen)), fen);
  assert.equal(fromFen("not a fen"), null);
  assert.equal(fromFen("8/8/8/8/8/8/8 w - - 0 1"), null);
});

test("castling: both sides, never out of, through or into check, rights lost on moves", () => {
  const open = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
  assert.ok(ucis(open).includes("e1g1"));
  assert.ok(ucis(open).includes("e1c1"));
  const short = play(["e1g1"], open);
  assert.equal(short.history[0].san, "O-O");
  assert.equal(short.position.board[5], "R");
  assert.equal(short.position.board[6], "K");
  assert.equal(short.position.castling.K, false);
  assert.equal(short.position.castling.Q, false);
  const long = play(["e1g1", "e8c8"], open);
  assert.equal(long.history[1].san, "O-O-O");
  assert.equal(long.position.board[59], "r");
  // In check: no castling.
  assert.equal(ucis("4r3/8/8/8/8/8/8/R3K2R w KQ - 0 1").some((m) => m === "e1g1" || m === "e1c1"), false);
  // Through an attacked square (f1) or into one (c1): refused; b1 attacked is fine.
  const through = ucis("5r2/8/8/8/8/8/8/R3K2R w KQ - 0 1");
  assert.equal(through.includes("e1g1"), false);
  assert.equal(through.includes("e1c1"), true);
  const into = ucis("2r5/8/8/8/8/8/8/R3K2R w KQ - 0 1");
  assert.equal(into.includes("e1c1"), false);
  assert.ok(ucis("1r6/8/8/8/8/8/8/R3K2R w KQ - 0 1").includes("e1c1"));
  // A blocked path and a moved rook.
  assert.equal(ucis("4k3/8/8/8/8/8/8/RN2K2R w KQ - 0 1").includes("e1c1"), false);
  const rookMoved = play(["h1h2", "e8d8", "h2h1", "d8e8"], "4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1");
  assert.equal(rookMoved.legalUci.has("e1g1"), false);
  assert.equal(rookMoved.legalUci.has("e1c1"), true);
  // A captured rook takes the right with it.
  const captured = play(["a1a8"], "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  assert.equal(captured.position.castling.q, false);
  assert.equal(captured.position.castling.k, true);
});

test("en passant: only right after the double step, and it removes the pawn", () => {
  const game = play(["e2e4", "a7a6", "e4e5", "d7d5"]);
  assert.ok(game.legalUci.has("e5d6"));
  playUci(game, "e5d6");
  assert.equal(game.history[4].san, "exd6");
  assert.equal(game.position.board[35], null, "the d5 pawn is gone");
  assert.equal(game.position.board[43], "P");
  const late = play(["e2e4", "a7a6", "e4e5", "d7d5", "h2h3", "h7h6"]);
  assert.equal(late.legalUci.has("e5d6"), false);
  // A pinned pawn may not capture en passant (it would expose the king).
  assert.equal(ucis("8/8/8/K2pP2r/8/8/8/7k w - d6 0 1").includes("e5d6"), false);
});

test("promotion: four choices, SAN with =, check and underpromotion", () => {
  const fen = "8/4P3/8/8/8/8/k7/4K3 w - - 0 1";
  const promotions = ucis(fen).filter((uci) => uci.startsWith("e7e8"));
  assert.deepEqual(promotions.sort(), ["e7e8b", "e7e8n", "e7e8q", "e7e8r"]);
  const queen = play(["e7e8q"], fen);
  assert.equal(queen.history[0].san, "e8=Q");
  assert.equal(queen.position.board[60], "Q");
  const knight = play(["e7e8n"], "3k4/4P3/8/8/8/8/8/4K3 w - - 0 1");
  assert.equal(knight.position.board[60], "N");
  const check = play(["e7e8r"], "8/4P3/8/8/8/8/8/k3K3 w - - 0 1");
  assert.equal(check.history[0].san, "e8=R");
  const captureCheck = play(["e7d8q"], "3r4/4P3/8/8/7k/8/8/4K3 w - - 0 1");
  assert.equal(captureCheck.history[0].san, "exd8=Q+");
  // A promotion needs its piece: the bare move is not legal.
  assert.equal(newGame(fen).legalUci.has("e7e8"), false);
});

test("checkmate, stalemate and the SAN mate sign", () => {
  const fools = play(["f2f3", "e7e5", "g2g4", "d8h4"]);
  assert.deepEqual(fools.result, { kind: "checkmate", winner: "b" });
  assert.equal(fools.history[3].san, "Qh4#");
  assert.equal(playUci(fools, "a2a3"), false, "nothing plays after the end");
  const scholars = play(["e2e4", "e7e5", "d1h5", "b8c6", "f1c4", "g8f6", "h5f7"]);
  assert.deepEqual(scholars.result, { kind: "checkmate", winner: "w" });
  assert.equal(scholars.history.map((h) => h.san).join(" "), "e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#");
  const stalemate = newGame("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  assert.deepEqual(stalemate.result, { kind: "stalemate", winner: null });
  const intoStalemate = play(["f6f7"], "7k/8/5QK1/8/8/8/8/8 w - - 0 1");
  assert.deepEqual(intoStalemate.result, { kind: "stalemate", winner: null });
});

test("draws: threefold repetition, fifty moves, insufficient material", () => {
  const shuffle = ["g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1"];
  const game = play(shuffle);
  assert.equal(game.result, null, "the start position has been seen twice");
  playUci(game, "f6g8");
  assert.deepEqual(game.result, { kind: "repetition", winner: null });

  const fifty = play(["a1a2"], "k7/8/8/8/8/8/8/R6K w - - 99 80");
  assert.deepEqual(fifty.result, { kind: "fifty", winner: null });
  // A mate on the hundredth half-move is still a mate.
  const mateFirst = play(["h1h8"], "k7/8/1K6/8/8/8/8/7R w - - 99 80");
  assert.equal(mateFirst.result.kind, "checkmate");

  assert.equal(insufficientMaterial(fromFen("8/8/8/4k3/8/8/8/4K3 w - - 0 1").board), true);
  assert.equal(insufficientMaterial(fromFen("8/8/8/4k3/8/8/8/2B1K3 w - - 0 1").board), true);
  assert.equal(insufficientMaterial(fromFen("8/8/8/4k3/8/8/8/1N2K3 w - - 0 1").board), true);
  assert.equal(insufficientMaterial(fromFen("2b5/8/8/4k3/8/8/8/2B1K3 w - - 0 1").board), false, "bishops on opposite colours");
  assert.equal(insufficientMaterial(fromFen("1b6/8/8/4k3/8/8/8/2B1K3 w - - 0 1").board), true, "bishops on the same colour");
  assert.equal(insufficientMaterial(fromFen("8/8/8/4k3/8/8/8/1NN1K3 w - - 0 1").board), false);
  const captureToBare = play(["e1e2"], "8/8/8/4k3/8/8/4p3/4K3 w - - 0 1");
  assert.deepEqual(captureToBare.result, { kind: "material", winner: null });
});

test("SAN disambiguates by file, rank or both", () => {
  const files = fromFen("4k3/8/8/8/8/8/8/1N1K1N2 w - - 0 1");
  const byFile = legalMoves(files).find((move) => moveUci(move) === "b1d2");
  assert.equal(toSan(files, byFile), "Nbd2");
  const ranks = fromFen("4k3/8/8/R7/8/8/8/R3K3 w - - 0 1");
  const byRank = legalMoves(ranks).find((move) => moveUci(move) === "a1a3");
  assert.equal(toSan(ranks, byRank), "R1a3");
  const both = fromFen("7k/8/8/8/2Q1Q3/8/2Q5/4K3 w - - 0 1");
  const exact = legalMoves(both).find((move) => moveUci(move) === "c4d3");
  assert.equal(toSan(both, exact), "Qc4d3");
});

// ---------------------------------------------------------------------------
// Shared game: N peers, per-peer arrival order, drops.

const ADA = { addr: "ada", name: "Ada" };
const EMRE = { addr: "emre", name: "Emre" };
const ZOE = { addr: "zoe", name: "Zoe" };
const BOT = "referee-bot";

function seeded(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 2 ** 32;
  };
}

function shuffled(list, random) {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const pick = Math.floor(random() * (index + 1));
    [copy[index], copy[pick]] = [copy[pick], copy[index]];
  }
  return copy;
}

class Room {
  constructor(people, { deployer = null } = {}) {
    this.network = new Network();
    this.deployer = deployer;
    this.clock = 1_000;
    this.peers = new Map();
    for (const person of people) {
      const peer = this.network.peer(person.addr, person.name, deployer ? { deployer } : {});
      peer.state = initialState();
      peer.setUpdateListener((update) => {
        peer.state = reduce(peer.state, update, deployer);
      });
      this.peers.set(person.addr, peer);
    }
  }

  peer(person) {
    return this.peers.get(person.addr);
  }

  game(person) {
    return derive(this.peer(person).state);
  }

  /// `person` catches up, then acts on what it sees.
  act(person, make, { catchUp = true } = {}) {
    const peer = this.peer(person);
    if (catchUp) this.network.deliver(peer);
    this.clock += 1;
    const payload = make(derive(peer.state), peer.state, this.clock);
    assert.ok(payload, `${person.name} may act`);
    peer.sendUpdate(payload);
    return payload;
  }

  move(person, uci, options) {
    return this.act(person, (game, _state, now) => createMove(game, uci, person, now), options);
  }

  sit(person, color, options) {
    return this.act(person, (game, state, now) => createSit(game, state, color, person, now), options);
  }

  /// Raw payload from `from`, as a modified client could send it.
  inject(from, payload) {
    const sequence = (this.network.sequences.get(from.addr) ?? 0) + 1;
    this.network.sequences.set(from.addr, sequence);
    this.network.log.push({ payload, from, sequence });
  }

  /// Every peer gets everything, each in its own shuffled order.
  converge(seed = 1) {
    const random = seeded(seed);
    for (const peer of this.peers.values()) {
      this.network.deliver(peer, (pending) => shuffled(pending, random));
    }
    const views = [...this.peers.values()].map((peer) => derive(peer.state));
    for (const view of views.slice(1)) {
      assert.equal(view.fen, views[0].fen);
      assert.deepEqual(view.history, views[0].history);
      assert.deepEqual(view.result, views[0].result);
      assert.deepEqual(view.seats, views[0].seats);
      assert.equal(view.round, views[0].round);
    }
    return views[0];
  }
}

/// Fresh peers that receive a room's log in many orders, with drops that are
/// repaired later, must all derive the same game.
function replays(room, seeds = 12) {
  const reference = room.converge(99);
  for (let seed = 0; seed < seeds; seed += 1) {
    const random = seeded(seed + 7);
    let state = initialState();
    const log = room.network.log.map((entry) => ({ ...entry }));
    const order = shuffled(log, random);
    // First pass drops about a third; the second delivers everything again.
    for (const entry of order) {
      if (random() < 0.33) continue;
      state = reduce(state, makeUpdate(entry.payload, entry.from, entry.sequence), room.deployer);
    }
    for (const entry of shuffled(log, random)) {
      state = reduce(state, makeUpdate(entry.payload, entry.from, entry.sequence), room.deployer);
    }
    const view = derive(state);
    assert.equal(view.fen, reference.fen, `seed ${seed}`);
    assert.deepEqual(view.history, reference.history, `seed ${seed}`);
    assert.deepEqual(view.result, reference.result, `seed ${seed}`);
    assert.equal(view.round, reference.round, `seed ${seed}`);
  }
  return reference;
}

function seated() {
  const room = new Room([ADA, EMRE, ZOE]);
  room.sit(ADA, "w");
  room.sit(EMRE, "b");
  return room;
}

test("the first two seat claims play; a third person watches", () => {
  const room = seated();
  const view = room.converge();
  assert.equal(view.seats.w.addr, "ada");
  assert.equal(view.seats.b.addr, "emre");
  assert.equal(createSit(room.game(ZOE), room.peer(ZOE).state, "w", ZOE), null);
  assert.equal(view.turnAddr, "ada");
});

test("a full game converges for every peer whatever the order, with drops", () => {
  const room = seated();
  const line = ["e2e4", "e7e5", "d1h5", "b8c6", "f1c4", "g8f6", "h5f7"];
  line.forEach((uci, index) => room.move(index % 2 === 0 ? ADA : EMRE, uci));
  const view = replays(room);
  assert.deepEqual(view.result, { kind: "checkmate", winner: "w" });
  assert.equal(view.history.at(-1), "Qxf7#");
});

test("concurrent seat claims settle the same way everywhere; the loser cannot play", () => {
  const room = new Room([ADA, EMRE, ZOE]);
  // Ada and Zoe both take White before hearing of each other.
  room.sit(ZOE, "w", { catchUp: false });
  room.sit(ADA, "w", { catchUp: false });
  room.sit(EMRE, "b", { catchUp: false });
  const view = room.converge(3);
  assert.equal(view.seats.w.addr, "ada", "concurrent claims order by verified sender");
  // Zoe, not having heard, opens at the same time as Ada; Ada's opening is the game.
  const zoePeer = room.peer(ZOE);
  const zoeMove = {
    v: 1, type: "move", kind: "move", round: 0, prev: null, uci: "d2d4",
    roster: [Object.values(zoePeer.state.sits).find((s) => s.by === "zoe").op, Object.values(zoePeer.state.sits).find((s) => s.by === "emre").op],
    by: "zoe", byName: "Zoe", at: 5, op: "zoe-root",
  };
  room.move(ADA, "e2e4");
  room.inject(ZOE, zoeMove);
  room.move(EMRE, "e7e5");
  const after = replays(room);
  assert.deepEqual(after.history, ["e4", "e5"]);
  assert.equal(after.seats.w.addr, "ada");
});

test("a claim made after seeing another claim for the colour loses, whatever the address", () => {
  const room = new Room([ADA, EMRE, ZOE]);
  room.sit(ZOE, "w");
  // Ada (a lower address) had seen Zoe's claim: a modified client claims anyway.
  const late = room.act(ADA, (game, state, now) => ({
    v: 1, type: "sit", kind: "sit", color: "w",
    seen: Object.keys(state.sits), by: "ada", byName: "Ada", at: now, op: "ada-late",
  }));
  assert.ok(late);
  room.sit(EMRE, "b");
  const view = replays(room);
  assert.equal(view.seats.w.addr, "zoe");
});

test("out-of-turn, illegal, forged and spectator moves are ignored by everyone", () => {
  const room = seated();
  room.move(ADA, "e2e4");
  const head = room.game(EMRE).head;
  // Ada moves again out of turn.
  room.inject(ADA, { v: 1, type: "move", kind: "move", round: 0, prev: head, uci: "d2d4", by: "ada", at: 9, op: "ada-twice" });
  // Emre plays an illegal move.
  room.inject(EMRE, { v: 1, type: "move", kind: "move", round: 0, prev: head, uci: "e7e4", by: "emre", at: 9, op: "emre-illegal" });
  // Zoe claims to be Emre in the payload; the verified sender says Zoe.
  room.inject(ZOE, { v: 1, type: "move", kind: "move", round: 0, prev: head, uci: "c7c5", by: "emre", at: 9, op: "zoe-forged" });
  // Zoe moves for Black outright.
  room.inject(ZOE, { v: 1, type: "move", kind: "move", round: 0, prev: head, uci: "a7a6", by: "zoe", at: 9, op: "zoe-spectator" });
  let view = replays(room);
  assert.deepEqual(view.history, ["e4"]);
  assert.equal(view.turnAddr, "emre", "the game is not frozen");
  room.move(EMRE, "e7e5");
  view = replays(room);
  assert.deepEqual(view.history, ["e4", "e5"]);
  // createMove refuses what the rules refuse.
  assert.equal(createMove(room.game(EMRE), "d7d5", EMRE), null, "not Emre's turn");
  assert.equal(createMove(room.game(ADA), "e4e5", ADA), null, "blocked pawn");
  assert.equal(createMove(room.game(ZOE), "d2d4", ZOE), null, "spectator");
});

test("resigning ends the game for both, even concurrently with a move", () => {
  const room = seated();
  room.move(ADA, "e2e4");
  room.network.deliver(room.peer(EMRE));
  // Ada resigns while Emre, not yet aware, answers.
  room.act(ADA, (game, _s, now) => createResign(game, ADA, now));
  room.move(EMRE, "e7e5", { catchUp: false });
  const view = replays(room);
  assert.deepEqual(view.result, { kind: "resign", winner: "b" });
  assert.deepEqual(view.history, ["e4"]);
  assert.equal(createMove(view, "d2d4", ADA), null);
});

test("a draw offer stands until the other side moves; accepting it ends the game", () => {
  const room = seated();
  room.move(ADA, "e2e4");
  room.act(EMRE, (game, _s, now) => createDrawOffer(game, EMRE, now));
  // Emre's own move keeps the offer open for Ada's turn.
  room.move(EMRE, "e7e5");
  room.network.deliver(room.peer(ADA));
  assert.ok(room.game(ADA).offers.b);
  assert.ok(createDrawAccept(room.game(ADA), ADA));
  assert.equal(createDrawOffer(room.game(EMRE), EMRE), null, "one standing offer at a time");
  // Ada declines by moving; the offer lapses.
  room.move(ADA, "d2d4");
  const view = replays(room);
  assert.equal(view.result, null);
  assert.equal(view.offers.b, null, "the offer lapsed once Ada moved");

  const second = seated();
  second.move(ADA, "e2e4");
  second.act(ADA, (game, _s, now) => createDrawOffer(game, ADA, now));
  second.act(EMRE, (game, _s, now) => createDrawAccept(game, EMRE, now));
  const drawn = replays(second);
  assert.deepEqual(drawn.result, { kind: "agreed", winner: null });
});

test("an accept after the accepter moved is not a draw", () => {
  const room = seated();
  room.act(ADA, (game, _s, now) => createDrawOffer(game, ADA, now));
  room.move(ADA, "e2e4");
  room.network.deliver(room.peer(EMRE));
  const offer = room.game(EMRE).offers.w;
  assert.ok(offer, "Ada's offer stands during Emre's turn");
  room.move(EMRE, "e7e5");
  room.network.deliver(room.peer(EMRE));
  // A modified client accepts the lapsed offer at the new head.
  const head = room.game(EMRE).head;
  room.inject(EMRE, { v: 1, type: "accept", kind: "accept", round: 0, prev: head, offer, by: "emre", at: 50, op: "emre-late-accept" });
  const view = replays(room);
  assert.equal(view.result, null);
});

test("rematch: both players vote, colours swap, the round advances everywhere", () => {
  const room = seated();
  ["f2f3", "e7e5", "g2g4", "d8h4"].forEach((uci, index) => room.move(index % 2 === 0 ? ADA : EMRE, uci));
  assert.equal(createRematch(room.game(ZOE), ZOE), null, "spectators do not vote");
  room.act(ADA, (game, _s, now) => createRematch(game, ADA, now));
  let view = room.converge();
  assert.equal(view.round, 0, "one vote is not enough");
  room.act(EMRE, (game, _s, now) => createRematch(game, EMRE, now));
  view = replays(room);
  assert.equal(view.round, 1);
  assert.equal(view.seats.w.addr, "emre");
  assert.equal(view.seats.b.addr, "ada");
  assert.equal(view.history.length, 0);
  room.move(EMRE, "e2e4");
  room.move(ADA, "c7c5");
  view = replays(room);
  assert.deepEqual(view.history, ["e4", "c5"]);
  assert.equal(view.round, 1);
});

test("a rematch vote before the game ends changes nothing", () => {
  const room = seated();
  room.move(ADA, "e2e4");
  for (const person of [ADA, EMRE]) {
    room.inject(person, { v: 1, type: "rematch", kind: "rematch", round: 0, by: person.addr, at: 1, op: `${person.addr}-early` });
  }
  const view = replays(room);
  assert.equal(view.round, 0);
  assert.deepEqual(view.history, ["e4"]);
});

test("a compacted room carries the players and the current game", () => {
  const room = seated();
  ["e2e4", "e7e5", "g1f3"].forEach((uci, index) => room.move(index % 2 === 0 ? ADA : EMRE, uci));
  const before = room.converge();
  const carried = exportState(room.peer(ZOE).state);
  const restored = reduce(initialState(), {
    payload: structuredClone(carried),
    yappers: { sender: { addr: "host" }, sequence: 1, carry: true },
  });
  const after = derive(restored);
  assert.equal(after.fen, before.fen);
  assert.deepEqual(after.history, before.history);
  assert.equal(after.seats.w.addr, "ada");
  const next = createMove(after, "b8c6", EMRE, 10_000);
  assert.ok(next);
  reduce(restored, makeUpdate(next, EMRE, 99));
  assert.deepEqual(derive(restored).history, ["e4", "e5", "Nf3", "Nc6"]);
  // A carry that is not the room's first update changes nothing.
  const again = reduce(restored, { payload: carried, yappers: { sender: { addr: "x" }, carry: true } });
  assert.deepEqual(derive(again).history, ["e4", "e5", "Nf3", "Nc6"]);
});

test("this device's own move applies at once and keeps one order after the echo", () => {
  let state = initialState();
  const sitW = createSit(derive(state), state, "w", ADA, 1);
  state = reduce(state, makeUpdate(sitW, ADA, 1));
  const sitB = createSit(derive(state), state, "b", EMRE, 2);
  state = reduce(state, makeUpdate(sitB, EMRE, 1));
  const move = createMove(derive(state), "e2e4", ADA, 3);
  state = reduce(state, { payload: move, yappers: { sender: { addr: "ada" } } });
  assert.deepEqual(derive(state).history, ["e4"]);
  assert.equal(state.ops[move.op].provisional, true);
  state = reduce(state, makeUpdate(move, ADA, 2));
  assert.equal(state.ops[move.op].provisional, false);
  assert.equal(state.ops[move.op].sequence, 2);
  assert.deepEqual(derive(state).history, ["e4"]);
});

// ---------------------------------------------------------------------------
// Refereed by the deployer bot.

function boardUpdate(fields, sequence) {
  return makeUpdate(
    { v: 1, type: "board", kind: "board", round: 0, seats: { w: "ada", b: "emre" }, moves: [], result: null, ...fields },
    { addr: BOT },
    sequence,
  );
}

test("referee: only the deployer's newest board counts, whatever the arrival order", () => {
  const updates = [
    boardUpdate({ moves: [] }, 1),
    boardUpdate({ moves: ["e2e4"] }, 2),
    boardUpdate({ moves: ["e2e4", "e7e5"] }, 3),
  ];
  const forged = makeUpdate(
    { v: 1, kind: "board", round: 0, seats: { w: "zoe", b: "emre" }, moves: ["d2d4"], result: { kind: "resign", winner: "w" } },
    { addr: "zoe" },
    50,
  );
  for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
    let state = initialState();
    for (const index of order) state = reduce(state, updates[index], BOT);
    state = reduce(state, forged, BOT);
    const view = derive(state);
    assert.equal(view.mode, "referee");
    assert.deepEqual(view.history, ["e4", "e5"]);
    assert.equal(view.seats.w.addr, "ada");
    assert.equal(view.result, null);
  }
  // Without a deployer named by the host, no board is trusted.
  assert.equal(derive(reduce(initialState(), updates[2], null)).mode, "p2p");
});

test("referee: requests are plain and peer operations are ignored", () => {
  let state = reduce(initialState(), boardUpdate({ moves: ["e2e4"], offer: "w" }, 4), BOT);
  const game = derive(state);
  assert.deepEqual(createMove(game, "e7e5", EMRE), { v: 1, type: "move", kind: "move", uci: "e7e5", round: 0, ply: 1 });
  assert.equal(createMove(game, "d2d4", ADA), null);
  assert.deepEqual(createDrawAccept(game, EMRE), { v: 1, type: "accept", kind: "accept", round: 0 });
  assert.deepEqual(createResign(game, ADA), { v: 1, type: "resign", kind: "resign", round: 0 });
  const p2pMove = { v: 1, type: "move", kind: "move", round: 0, prev: null, uci: "e7e5", by: "emre", at: 1, op: "emre-x" };
  state = reduce(state, makeUpdate(p2pMove, EMRE, 2), BOT);
  assert.deepEqual(derive(state).history, ["e4"]);
  // Seats are requested before the game starts.
  const empty = derive(reduce(initialState(), boardUpdate({ seats: { w: "ada", b: null } }, 1), BOT));
  assert.deepEqual(createSit(empty, initialState(), "b", EMRE), { v: 1, type: "join", kind: "join", color: "b" });
  assert.equal(createSit(empty, initialState(), "w", EMRE), null);
  const finished = derive(
    reduce(initialState(), boardUpdate({ moves: ["f2f3", "e7e5", "g2g4", "d8h4"] }, 1), BOT),
  );
  assert.deepEqual(finished.result, { kind: "checkmate", winner: "b" });
  assert.deepEqual(createRematch(finished, ADA), { v: 1, type: "rematch", kind: "rematch", round: 0 });
});

test("referee: N peers converge on the bot's board", () => {
  const room = new Room([ADA, EMRE, ZOE], { deployer: BOT });
  const bot = { addr: BOT, name: "Referee" };
  const board = (moves) => ({ v: 1, type: "board", kind: "board", round: 0, seats: { w: "ada", b: "emre" }, moves });
  room.inject(bot, board([]));
  room.move(ADA, "e2e4");
  room.inject(bot, board(["e2e4"]));
  room.move(EMRE, "e7e5");
  room.inject(bot, board(["e2e4", "e7e5"]));
  const view = replays(room);
  assert.equal(view.mode, "referee");
  assert.deepEqual(view.history, ["e4", "e5"]);
});

// ---------------------------------------------------------------------------
// The app itself, through the fake DOM.

async function openApp(person, options = {}) {
  const network = options.network ?? new Network();
  const peer = network.peer(person.addr, person.name, options.peer ?? {});
  const app = await loadApp("../yapps/chess/app.js", peer, options.language ?? "en");
  return { app, peer, network };
}

const square = (app, name) =>
  app.document
    .getElementById("board")
    .children.find((node) => node.getAttribute("aria-label").startsWith(`${name},`));

test("app: take a seat, move by click, flip for Black", async () => {
  const network = new Network();
  const { app, peer } = await openApp(ADA, { network });
  const emre = network.peer(EMRE.addr, EMRE.name);
  app.flushFrames();
  const doc = app.document;
  assert.match(nodeText(doc.getElementById("status")), /Pick a side/);
  assert.equal(doc.getElementById("sit-w").hidden, false);
  doc.getElementById("sit-w").emit("click");
  assert.equal(peer.sent[0].kind, "sit");
  assert.match(nodeText(doc.getElementById("status")), /Waiting for an opponent/);
  // Emre takes Black after hearing Ada.
  let emreState = initialState();
  network.deliver(peer);
  for (const entry of network.log) emreState = reduce(emreState, makeUpdate(entry.payload, entry.from, entry.sequence));
  emre.sendUpdate(createSit(derive(emreState), emreState, "b", EMRE, 5));
  network.deliver(peer);
  app.flushFrames();
  assert.match(nodeText(doc.getElementById("status")), /Your move \(White\)/);
  assert.equal(doc.getElementById("board").children[0].getAttribute("aria-label").startsWith("a8,"), true);
  square(app, "e2").emit("click");
  assert.match(square(app, "e2").getAttribute("aria-label"), /selected/);
  assert.match(square(app, "e4").getAttribute("aria-label"), /possible move/);
  square(app, "e4").emit("click");
  const move = peer.sent.at(-1);
  assert.equal(move.kind, "move");
  assert.equal(move.uci, "e2e4");
  assert.equal(move.roster.length, 2);
  assert.match(nodeText(doc.getElementById("history")), /1\. e4/);
  assert.match(nodeText(doc.getElementById("status")), /Waiting for Emre/);
  app.restore();

  // Emre's own view is flipped.
  const second = await openApp(EMRE, { network });
  network.deliver(second.peer);
  second.app.flushFrames();
  const first = second.app.document.getElementById("board").children[0];
  assert.equal(first.getAttribute("aria-label").startsWith("h1,"), true);
  assert.match(nodeText(second.app.document.getElementById("seat-bottom")), /Black: You/);
  second.app.restore();
});

test("app: promotion asks for the piece; keyboard moves focus; Turkish copy", async () => {
  const network = new Network();
  const { app, peer } = await openApp(ADA, { network, language: "tr" });
  const doc = app.document;
  // Build a game where White promotes: a known line to a7xb8.
  const emre = network.peer(EMRE.addr, EMRE.name);
  let emreState = initialState();
  const sync = () => {
    for (const entry of network.log.slice(emre.seenCount ?? 0)) {
      emreState = reduce(emreState, makeUpdate(entry.payload, entry.from, entry.sequence));
    }
    emre.seenCount = network.log.length;
  };
  doc.getElementById("sit-w").emit("click");
  sync();
  emre.sendUpdate(createSit(derive(emreState), emreState, "b", EMRE, 2));
  const line = ["a2a4", "h7h6", "a4a5", "h6h5", "a5a6", "h5h4", "a6b7", "h4h3"];
  for (let index = 0; index < line.length; index += 1) {
    network.deliver(peer);
    app.flushFrames();
    if (index % 2 === 0) {
      square(app, line[index].slice(0, 2)).emit("click");
      square(app, line[index].slice(2, 4)).emit("click");
    } else {
      sync();
      emre.sendUpdate(createMove(derive(emreState), line[index], EMRE, 10 + index));
    }
  }
  network.deliver(peer);
  app.flushFrames();
  assert.match(nodeText(doc.getElementById("status")), /Hamle sende \(Beyaz\)/);
  square(app, "b7").emit("click");
  square(app, "a8").emit("click");
  assert.equal(doc.getElementById("promotion").hidden, false);
  const sentBefore = peer.sent.length;
  const choices = doc.getElementById("promotion-choices").children;
  assert.equal(choices.length, 4);
  assert.equal(choices[3].getAttribute("aria-label"), "beyaz at");
  choices[3].emit("click");
  assert.equal(peer.sent.length, sentBefore + 1);
  assert.equal(peer.sent.at(-1).uci, "b7a8n");
  assert.equal(doc.getElementById("promotion").hidden, true);
  assert.match(nodeText(doc.getElementById("history")), /bxa8=N/);

  // Arrow keys move the roving focus square.
  const e2 = square(app, "e2");
  e2.emit("focus");
  e2.emit("keydown", { key: "ArrowUp", preventDefault() {} });
  assert.equal(square(app, "e3").getAttribute("tabindex"), "0");
  assert.equal(e2.getAttribute("tabindex"), "-1");
  square(app, "e3").emit("keydown", { key: "ArrowLeft", preventDefault() {} });
  assert.equal(square(app, "d3").getAttribute("tabindex"), "0");
  app.restore();
});

test("app: resign needs a second tap; a draw offer shows to the opponent", async () => {
  const network = new Network();
  const { app, peer } = await openApp(ADA, { network });
  const doc = app.document;
  const emre = network.peer(EMRE.addr, EMRE.name);
  let emreState = initialState();
  doc.getElementById("sit-w").emit("click");
  for (const entry of network.log) emreState = reduce(emreState, makeUpdate(entry.payload, entry.from, entry.sequence));
  emre.sendUpdate(createSit(derive(emreState), emreState, "b", EMRE, 2));
  emreState = reduce(emreState, makeUpdate(network.log.at(-1).payload, EMRE, 1));
  emre.sendUpdate(createDrawOffer(derive(emreState), EMRE, 3));
  network.deliver(peer);
  app.flushFrames();
  assert.match(nodeText(doc.getElementById("status")), /offers a draw/);
  assert.equal(doc.getElementById("draw").textContent, "Accept the draw");
  const resign = doc.getElementById("resign");
  resign.emit("click");
  assert.equal(peer.sent.some((op) => op.kind === "resign"), false);
  assert.equal(resign.textContent, "Tap again to resign");
  doc.getElementById("resign-cancel").emit("click");
  assert.equal(resign.textContent, "Resign");
  resign.emit("click");
  resign.emit("click");
  assert.equal(peer.sent.at(-1).kind, "resign");
  assert.match(nodeText(doc.getElementById("status")), /White resigned\. Black wins\./);
  assert.equal(doc.getElementById("rematch").hidden, false);
  app.restore();
});

test("app: refereed game sends requests and waits for the bot's board", async () => {
  const { app, peer } = await openApp(EMRE, { peer: { deployer: BOT, deployerIsBot: true } });
  const doc = app.document;
  peer.receive(
    { v: 1, type: "board", kind: "board", round: 0, seats: { w: "ada", b: null }, moves: [] },
    { addr: BOT, name: "Referee" },
    { sequence: 1 },
  );
  app.flushFrames();
  assert.equal(doc.getElementById("sit-w").hidden, true);
  doc.getElementById("sit-b").emit("click");
  assert.deepEqual(peer.sent.at(-1), { v: 1, type: "join", kind: "join", color: "b" });
  app.flushFrames();
  assert.match(nodeText(doc.getElementById("status")), /referee is seating/);
  peer.receive(
    { v: 1, type: "board", kind: "board", round: 0, seats: { w: "ada", b: "emre" }, moves: ["e2e4"] },
    { addr: BOT, name: "Referee" },
    { sequence: 2 },
  );
  app.flushFrames();
  assert.match(nodeText(doc.getElementById("status")), /Your move \(Black\)/);
  square(app, "c7").emit("click");
  square(app, "c5").emit("click");
  assert.deepEqual(peer.sent.at(-1), { v: 1, type: "move", kind: "move", uci: "c7c5", round: 0, ply: 1 });
  app.flushFrames();
  assert.deepEqual(nodeText(doc.getElementById("history")), "1. e4");
  app.restore();
});

test("a carried board counts only in a refereed room", () => {
  const board = { v: 1, kind: "board", round: 0, seats: { w: "ada", b: "emre" }, moves: ["e2e4"], result: { kind: "resign", winner: "w" } };
  const carry = { payload: { v: 1, kind: "carry", referee: JSON.stringify(board) }, yappers: { sender: { addr: "ada" }, sequence: 1, carry: true } };
  assert.equal(derive(reduce(initialState(), structuredClone(carry), BOT)).mode, "referee");
  const person = derive(reduce(initialState(), structuredClone(carry), null));
  assert.equal(person.mode, "p2p");
  assert.equal(person.result, null);
});

test("app: a person who sent the game cannot declare a result with a forged board", async () => {
  // Ada sent the game: the host names her the deployer, but not a bot.
  const network = new Network();
  const options = { deployer: ADA.addr, deployerName: ADA.name, deployerIsBot: false };
  const { app, peer } = await openApp(EMRE, { network, peer: options });
  const ada = network.peer(ADA.addr, ADA.name, { ...options, isHost: true });
  const doc = app.document;
  let adaState = initialState();
  const adaSync = () => {
    for (const entry of network.log.slice(ada.seenCount ?? 0)) {
      adaState = reduce(adaState, makeUpdate(entry.payload, entry.from, entry.sequence));
    }
    ada.seenCount = network.log.length;
  };
  ada.sendUpdate(createSit(derive(adaState), adaState, "w", ADA, 1));
  network.deliver(peer);
  app.flushFrames();
  doc.getElementById("sit-b").emit("click");
  adaSync();
  ada.sendUpdate(createMove(derive(adaState), "e2e4", ADA, 3));
  network.deliver(peer);
  app.flushFrames();
  assert.match(nodeText(doc.getElementById("status")), /Your move \(Black\)/);
  // Ada's modified client publishes a board that says she won by checkmate.
  ada.sendUpdate({
    v: 1,
    type: "board",
    kind: "board",
    round: 0,
    seats: { w: "ada", b: "emre" },
    moves: ["f2f3", "e7e5", "g2g4", "d8h4"],
    result: { kind: "checkmate", winner: "w" },
  });
  network.deliver(peer);
  app.flushFrames();
  assert.match(nodeText(doc.getElementById("status")), /Your move \(Black\)/);
  assert.equal(nodeText(doc.getElementById("history")), "1. e4");
  assert.equal(doc.getElementById("rematch").hidden, true);
  // The game goes on from moves alone.
  square(app, "e7").emit("click");
  square(app, "e5").emit("click");
  assert.equal(peer.sent.at(-1).kind, "move");
  app.flushFrames();
  assert.equal(nodeText(doc.getElementById("history")), "1. e4 e5");
  app.restore();
});

// ---------------------------------------------------------------------------
// Final review: replays by another member, stale accepts, compaction, languages.

test("a member who re-sends a player's move under its own address changes nothing, in any order", () => {
  const room = seated();
  const move = room.move(ADA, "e2e4");
  room.inject(ZOE, structuredClone(move));
  for (const copyFirst of [false, true]) {
    const log = [...room.network.log];
    const copy = log.pop();
    if (copyFirst) log.splice(log.length - 1, 0, copy);
    else log.push(copy);
    let state = initialState();
    for (const entry of log) state = reduce(state, makeUpdate(entry.payload, entry.from, entry.sequence));
    const view = derive(state);
    assert.deepEqual(view.history, ["e4"], copyFirst ? "copy first" : "original first");
    assert.equal(view.turnAddr, "emre");
  }
});

test("an accept that points back at an offer the accepter already answered by moving is not a draw", () => {
  const room = seated();
  room.act(ADA, (game, _s, now) => createDrawOffer(game, ADA, now));
  room.move(ADA, "e2e4");
  room.network.deliver(room.peer(EMRE));
  const offer = room.game(EMRE).offers.w;
  assert.ok(offer);
  // Emre declines by moving; the game goes on.
  room.move(EMRE, "e7e5");
  room.move(ADA, "d2d4");
  room.network.deliver(room.peer(EMRE));
  const moves = Object.values(room.peer(EMRE).state.rounds[0].moves);
  const e4 = moves.find((move) => move.uci === "e2e4").op;
  // A modified client accepts the old offer, naming the ply where it stood.
  for (const [index, prev] of [e4, null].entries()) {
    room.inject(EMRE, { v: 1, type: "accept", kind: "accept", round: 0, prev, offer, by: "emre", at: 60 + index, op: `emre-stale-${index}` });
  }
  const view = replays(room);
  assert.equal(view.result, null);
  assert.deepEqual(view.history, ["e4", "e5", "d4"]);
});

test("app: the page hands its state to the host's frozen exportState accessor", async () => {
  const network = new Network();
  const peer = network.peer(ADA.addr, ADA.name);
  let exported = null;
  const yappers = { ...peer.yappers };
  Object.defineProperty(yappers, "exportState", {
    enumerable: true,
    get: () => exported,
    set: (value) => {
      exported = typeof value === "function" ? value : null;
    },
  });
  peer.yappers = Object.freeze(yappers);
  const app = await loadApp("../yapps/chess/app.js", peer);
  assert.equal(typeof exported, "function", "exportState is registered");
  assert.equal(exported().kind, "carry");
  app.restore();
});

test("app: the page speaks the six languages", async () => {
  for (const [language, title, white] of [
    ["en", "Chess", "Play White"],
    ["tr", "Satranç", "Beyazla oyna"],
    ["de", "Schach", "Weiß spielen"],
    ["es", "Ajedrez", "Jugar con blancas"],
    ["fr", "Échecs", "Jouer les blancs"],
    ["pt-BR", "Xadrez", "Jogar de brancas"],
  ]) {
    const { app } = await openApp(ADA, { language });
    const doc = app.document;
    assert.equal(doc.getElementById("title").textContent, title, language);
    assert.equal(doc.getElementById("sit-w").textContent, white, language);
    assert.equal(doc.documentElement.lang, language);
    app.flushFrames();
    const label = doc.getElementById("board").children[0].getAttribute("aria-label");
    assert.ok(label && !/undefined/.test(label), `${language}: ${label}`);
    app.restore();
  }
});

test("hostile payloads never throw, never pollute a prototype and never change the game", () => {
  const room = seated();
  room.move(ADA, "e2e4");
  const head = room.game(EMRE).head;
  for (const payload of [
    null, 7, "move", [], { v: 1 }, { v: 1, kind: "move" },
    { v: 1, kind: "move", op: "__proto__", round: 0, prev: head, uci: "e7e5" },
    { v: 1, kind: "move", op: "constructor", round: 0, prev: head, uci: "e7e5" },
    { v: 1, kind: "move", op: "zoe-nan", round: Number.NaN, prev: head, uci: "e7e5" },
    { v: 1, kind: "move", op: "zoe-obj", round: 0, prev: { a: 1 }, uci: { toString: "x" }, roster: "x" },
    { v: 1, kind: "sit", op: "zoe-sit", color: "w", seen: { length: 1e9 } },
    { v: 1, kind: "accept", op: "zoe-acc", round: 0, prev: head, offer: ["x"] },
    { v: 1, kind: "rematch", op: "zoe-vote", round: 1e12 },
    { v: 1, kind: "board", op: "zoe-board", moves: ["e7e5"], result: { kind: "checkmate", winner: "b" } },
  ]) {
    room.inject(ZOE, payload);
  }
  room.inject(ZOE, { kind: "carry", nodes: "x", players: 5 });
  const view = replays(room);
  assert.deepEqual(view.history, ["e4"]);
  assert.equal(view.mode, "p2p");
  assert.equal(view.turnAddr, "emre");
  assert.equal({}.uci, undefined);
  assert.equal(Object.prototype.kind, undefined);
});

test("both seats reopen after mate, a spectator starts the next game and the old line survives", () => {
  const room = seated();
  ["f2f3", "e7e5", "g2g4", "d8h4"].forEach((uci, i) => room.move(i % 2 ? EMRE : ADA, uci));
  const finished = room.converge();
  assert.deepEqual(finished.nextSeats, { w: null, b: null });
  const claim = room.sit(ZOE, "w");
  assert.equal(claim.kind, "sit");
  assert.equal(claim.seen[0], finished.end);
  const waiting = room.converge();
  assert.equal(waiting.nextSeats.w.addr, ZOE.addr);
  assert.equal(waiting.fen, finished.fen);
  assert.equal(createSit(waiting, room.peer(ZOE).state, "b", ZOE), null);
  const carried = reduce(initialState(), {
    payload: exportState(room.peer(ADA).state), yappers: { carry: true },
  });
  assert.deepEqual(derive(carried).nextSeats, waiting.nextSeats);
  const second = room.sit(ADA, "b");
  reduce(carried, makeUpdate(second, ADA, 14));
  assert.equal(derive(carried).turnAddr, ZOE.addr);
  assert.equal(room.converge().round, 1);
  room.move(ZOE, "e2e4");
  room.move(ADA, "e7e5");
  const live = replays(room);
  assert.equal(live.seats.w.addr, ZOE.addr);
  assert.equal(live.seats.b.addr, ADA.addr);
  assert.equal(createMove(live, "g1f3", EMRE), null);
  const archive = new Map();
  derive(room.peer(ADA).state, archive);
  assert.deepEqual(archive.get(0).history, ["f3", "e5", "g4", "Qh4#"]);
  assert.equal(archive.get(0).fen, finished.fen);

  const restored = reduce(initialState(), {
    payload: exportState(room.peer(ZOE).state), yappers: { carry: true },
  });
  assert.deepEqual(derive(restored).seats, live.seats);
  const own = room.network.log.map(({ payload, from, sequence }) => {
    const update = makeUpdate(payload, from, sequence);
    return { update, entry: update };
  });
  const entries = checkpointEntries(own, room.peer(ZOE).state);
  const fresh = entries.reverse().reduce((state, update) => reduce(state, update), initialState());
  assert.deepEqual(derive(fresh).seats, live.seats);
  assert.equal(derive(fresh).fen, live.fen);
});

test("replacement claims are tied to one result, including draws and a zero-move resignation", () => {
  const room = seated();
  room.act(EMRE, (game) => createResign(game, EMRE));
  room.converge();
  room.sit(ADA, "w", { catchUp: false });
  room.sit(ZOE, "w", { catchUp: false });
  room.sit(EMRE, "b");
  assert.equal(replays(room).seats.w.addr, ADA.addr);
  room.act(ADA, (game) => createDrawOffer(game, ADA));
  room.act(EMRE, (game) => createDrawAccept(game, EMRE));
  const ended = replays(room);
  assert.equal(ended.result.kind, "agreed");
  assert.deepEqual(ended.nextSeats, { w: null, b: null });
  room.sit(ZOE, "b");
  room.sit(EMRE, "w");
  room.move(EMRE, "d2d4");
  const next = replays(room);
  assert.equal(next.round, 2);
  assert.equal(next.seats.b.addr, ZOE.addr);
  assert.deepEqual(next.history, ["d4"]);
});

test("review tracks en passant, promotion material and check without changing earlier frames", () => {
  const ep = timeline(["e2e4", "a7a6", "e4e5", "d7d5", "e5d6"]);
  assert.equal(ep[4].balance, 0);
  assert.equal(ep[5].balance, 1);
  assert.equal(ep[5].captured.w, "p");
  assert.equal(ep[5].position.board[35], null);
  const promoted = timeline(["a2a4", "h7h6", "a4a5", "h6h5", "a5a6", "h5h4", "a6b7", "h4h3", "b7a8n"]);
  assert.equal(promoted[9].captured.w, "pr");
  assert.equal(promoted[9].balance, 8);
  assert.equal(promoted[9].position.board[56], "N");
  assert.equal(timeline(["f2f3", "e7e5", "g2g4", "d8h4"])[4].check, true);
});

test("app: spectators review the final board, take a new seat and revisit the old game", async () => {
  const room = seated();
  ["f2f3", "e7e5", "g2g4"].forEach((uci, i) => room.move(i % 2 ? EMRE : ADA, uci));
  const { app, peer } = await openApp(ZOE, { network: room.network });
  const el = (id) => app.document.getElementById(id);
  const sync = () => { room.network.deliver(peer); app.flushFrames(); };
  try {
    sync();
    assert.match(nodeText(el("status")), /You are watching/);
    assert.equal(el("resign").hidden, true);
    assert.equal(el("sit-w").hidden, true);
    square(app, "d8").emit("click");
    square(app, "h4").emit("click");
    assert.equal(peer.sent.length, 0);
    room.move(EMRE, "d8h4");
    sync();
    assert.equal(el("result").hidden, false);
    assert.equal(el("again").hidden, true);
    assert.equal(el("next-white").hidden, false);
    assert.match(nodeText(el("reason")), /Checkmate/);
    assert.match(nodeText(el("outcome")), /Emre/);
    assert.match(square(app, "e1").className, /check/);
    el("close").emit("click");
    assert.equal(el("result").hidden, true);
    el("sit-b").emit("click");
    assert.equal(peer.sent[0].kind, "sit");
    assert.match(nodeText(el("status")), /Waiting for an opponent/);
    room.sit(ADA, "w");
    sync();
    assert.equal(el("games").hidden, false);
    assert.equal(el("games").children.length, 2);
    assert.match(nodeText(el("seat-bottom")), /Black: You/);
    el("games").value = "0";
    el("games").emit("change");
    assert.match(nodeText(el("status")), /Review only/);
    assert.match(nodeText(el("history")), /Qh4#/);
    assert.equal(el("resign").hidden, true);
    room.move(ADA, "e2e4");
    sync();
    assert.match(nodeText(el("history")), /Qh4#/);
    el("back").emit("click");
    assert.equal(nodeText(el("history")), "1. e4");
    assert.match(nodeText(el("status")), /Your move/);
  } finally {
    app.restore();
  }
});

test("app: check, capture, back to game and resignation while waiting for the opponent", async () => {
  const room = seated();
  ["e2e4", "d7d5", "f1b5"].forEach((uci, i) => room.move(i % 2 ? EMRE : ADA, uci));
  const { app, peer } = await openApp(EMRE, { network: room.network });
  const el = (id) => app.document.getElementById(id);
  try {
    room.network.deliver(peer);
    app.flushFrames();
    assert.equal(el("check").hidden, false);
    assert.match(nodeText(el("check")), /Check!/);
    assert.match(square(app, "e8").className, /check/);
    assert.match(square(app, "b5").className, /last/);
    assert.match(square(app, "f1").className, /last/);
    el("history").children[0].children[1].emit("click");
    assert.equal(el("check").hidden, true);
    assert.match(nodeText(el("status")), /Review only/);
    assert.equal(el("history").children[0].children[1].getAttribute("aria-current"), "true");
    assert.equal(square(app, "d7").getAttribute("aria-disabled"), "true");
    square(app, "b8").emit("click");
    square(app, "c6").emit("click");
    assert.equal(peer.sent.length, 0);
    el("previous").emit("click");
    assert.match(nodeText(el("status")), /Starting position/);
    el("next").emit("click");
    el("back").emit("click");
    square(app, "b8").emit("click");
    square(app, "c6").emit("click");
    assert.equal(peer.sent.at(-1).uci, "b8c6");
    el("resign").emit("click");
    el("resign").emit("click");
    assert.equal(el("result").hidden, false);
    assert.match(nodeText(el("reason")), /Black resigned/);
    el("again").emit("click");
    assert.equal(peer.sent.at(-1).kind, "rematch");
    assert.equal(el("result").hidden, true);
  } finally {
    app.restore();
  }
});

test("app: a read-only referee viewer sees a draw, no seats, no rematch and no requests", async () => {
  const { app, peer } = await openApp(ZOE, { peer: { deployer: BOT, deployerIsBot: true, canWrite: false } });
  const el = (id) => app.document.getElementById(id);
  try {
    peer.receive({ v: 1, kind: "board", seats: { w: "ada", b: "emre" }, moves: [],
      result: { kind: "stalemate", winner: null } }, { addr: BOT });
    app.flushFrames();
    assert.match(nodeText(el("status")), /read only/);
    assert.equal(nodeText(el("outcome")), "Draw");
    assert.match(nodeText(el("reason")), /Stalemate/);
    assert.equal(el("next-seats").hidden, true);
    assert.equal(el("again").hidden, true);
    el("next-black").emit("click");
    el("again").emit("click");
    assert.deepEqual(peer.sent, []);
  } finally {
    app.restore();
  }
});
