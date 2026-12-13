// MIT License. Copyright (c) 2026 Yappers contributors.
import assert from "node:assert/strict";
import test from "node:test";
import * as chess from "../yapps/chess/logic.js";
import * as tic from "../yapps/tictactoe/logic.js";
import * as arena from "../yapps/xox-arena/logic.js";
import * as guess from "../yapps/guess/logic.js";

const phone = { addr: "ada", name: "Ada", device: "phone" };
const mac = { ...phone, device: "mac", name: "Laptop" };
const peer = { addr: "bob", name: "Bob", device: "desktop" };
const bot = { addr: "bot", device: "bot" };
const event = (sender, payload, sequence = 1) => ({ payload, yappers: { sender, sequence } });
const carry = (payload) => ({ payload: { v: 1, kind: "carry", ...payload }, yappers: { carry: true } });
const sides = (list) => [list, [...list].reverse(), [...list.slice(1), list[0]]];

test("chess resolves opposite device claims for one address before assigning colors", () => {
  const sit = (sender, color, sequence, id) => event(sender, {
    v: 1, kind: "sit", color, op: sender.addr + "-" + id, seen: [],
  }, sequence);
  for (const seq of [1, 2]) {
    const claims = [sit(phone, "b", 1, "a"), sit(mac, "w", seq, "z"), sit(peer, "w", 1, "p")];
    for (const order of sides(claims)) {
      const state = order.reduce((s, entry) => chess.reduce(s, entry), chess.initialState());
      const game = chess.derive(state);
      assert.equal(game.seats.b?.addr, phone.addr);
      assert.equal(game.seats.w?.addr, peer.addr);
      assert.equal(chess.createSit(game, state, "w", mac), null);
      assert.equal(chess.createMove(game, "e2e4", mac), null);
      const move = chess.createMove(game, "e2e4", peer);
      chess.reduce(state, event(peer, move, 2));
      assert.ok(chess.createMove(chess.derive(state), "e7e5", mac));
    }
  }
});

test("losing a contested seat does not prevent a later claim for an empty one", () => {
  const state = chess.initialState();
  for (const who of [phone, peer]) {
    const bid = chess.createSit(chess.derive(chess.initialState()), chess.initialState(), "w", who);
    chess.reduce(state, event(who, bid));
  }
  const other = chess.createSit(chess.derive(state), state, "b", peer);
  assert.ok(other);
  chess.reduce(state, event(peer, other, 2));
  assert.equal(chess.derive(state).seats.b.addr, peer.addr);
});

test("chess rejects duplicate referee seats in live boards and checkpoints", () => {
  const board = { v: 1, kind: "board", seats: { w: phone.addr, b: mac.addr }, moves: ["e2e4"] };
  for (const report of [event(bot, board), carry({ referee: JSON.stringify(board) })]) {
    const state = chess.reduce(chess.initialState(), report, bot.addr);
    const game = chess.derive(state);
    assert.equal(game.active, false);
    assert.equal(chess.createResign(game, mac), null);
    assert.equal(chess.createMove(game, "e7e5", mac), null);
  }
});

test("tic-tac-toe joins converge for sibling devices and a carried roster cannot seat one player twice", () => {
  const joins = [phone, mac, peer].map((who) => event(who, tic.createJoin(who)));
  for (const order of sides(joins)) {
    const state = order.reduce(tic.reduce, tic.initialState());
    const game = tic.derive(state);
    assert.deepEqual(game.players.map((p) => p.addr), [phone.addr, peer.addr]);
    const move = tic.createMove(game, 0, mac);
    assert.ok(move);
    tic.reduce(state, event(mac, move, 2));
    assert.equal(tic.createMove(tic.derive(state), 4, phone), null);
  }
  const state = tic.reduce(tic.initialState(), carry({ players: [phone, mac] }));
  assert.equal(tic.derive(state).active, false);
});

test("XOX seats each address once and ignores duplicate boards on live and restored paths", () => {
  let ref = arena.refereeInitial();
  for (const actor of [mac, phone, peer]) ref = arena.refereeApply(ref, arena.createJoin(), actor.addr, 100);
  assert.deepEqual(ref.seats, { x: phone.addr, o: peer.addr });
  const played = arena.refereeApply(ref, arena.createMove({ ...ref, ready: true }, 4), mac.addr, 101);
  assert.equal(played.board[4], "x");
  const duplicate = { ...arena.boardPayload(played), seats: { x: phone.addr, o: mac.addr } };
  assert.equal(arena.reduce(arena.initialState(), event(bot, duplicate), bot.addr).ready, false);
  const empty = arena.refereeInitial();
  assert.equal(arena.refereeResume(empty, duplicate), empty);
});

test("XOX resolves simultaneous joins and out-of-order referee reports consistently", () => {
  for (const order of sides([peer, phone, mac])) {
    let ref = arena.refereeInitial();
    for (const actor of order) ref = arena.refereeApply(ref, arena.createJoin(), actor.addr, 100);
    assert.deepEqual(ref.seats, { x: phone.addr, o: peer.addr });
    const early = event(bot, arena.boardPayload(arena.refereeInitial()), 1);
    const seated = event(bot, arena.boardPayload(ref), 2);
    const apply = (s, u) => arena.reduce(s, u, bot.addr);
    assert.deepEqual([seated, early].reduce(apply, arena.initialState()).seats, ref.seats);
    const swapped = event(bot, { ...seated.payload, seats: { x: peer.addr, o: phone.addr } }, 2);
    assert.deepEqual([swapped, seated].reduce(apply, arena.initialState()), [seated, swapped].reduce(apply, arena.initialState()));
  }
});

test("Draw & Guess counts sibling devices once even after restoring a published game", () => {
  const host = guess.hostInitial();
  for (const actor of [phone, mac, peer]) {
    guess.hostFold(host, event(actor, guess.createJoin(actor.name)), 1, phone.addr);
  }
  assert.equal(host.game.players.length, 2);
  const published = guess.publicGame(host.game);
  published.players.splice(1, 0, { ...published.players[0] });
  assert.deepEqual(guess.cleanGame(published).players.map((p) => p.a), [phone.addr, peer.addr]);
});

test("a reopened XOX referee retains both players before move one", () => {
  const seats = { x: peer.addr, o: phone.addr };
  const saved = arena.boardPayload({ ...arena.refereeInitial(), seats });
  const resumed = arena.refereeResume(arena.refereeInitial(), saved);
  assert.deepEqual(arena.refereeApply(resumed, arena.createJoin(), mac.addr, 55).seats, seats);
});

test("Draw & Guess breaks simultaneous seat ties consistently without moving earlier players", () => {
  for (const order of sides([peer, phone, mac])) {
    const host = guess.hostInitial();
    guess.hostFold(host, event(bot, guess.createJoin("Host")), 1, bot.addr);
    for (const actor of order) guess.hostFold(host, event(actor, guess.createJoin(actor.name)), 2, bot.addr);
    assert.deepEqual(host.game.players.map((p) => p.a), [bot.addr, phone.addr, peer.addr]);
  }
});
