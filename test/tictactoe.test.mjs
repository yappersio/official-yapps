// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";

import {
  createJoin,
  createMove,
  createRematch,
  derive,
  displayName,
  hasVoted,
  initialState,
  reduce,
} from "../yapps/tictactoe/logic.js";
import { loadApp, nodeText } from "./dom.mjs";
import { applyDeliveries, FakePeer, makeUpdate, reverse } from "./host.mjs";

const ada = { addr: "ada", name: "Ada" };
const emre = { addr: "emre", name: "Emre" };
const zoe = { addr: "zoe", name: "Zoe" };

function deliver(state, payload, from, index = 0) {
  return reduce(state, makeUpdate(payload, from, index));
}

function joined() {
  let state = initialState();
  const first = createJoin(ada, 1_000);
  state = deliver(state, first, ada);
  const second = createJoin(emre, 1_001);
  state = deliver(state, second, emre);
  return { state, first, second };
}

function playMoves() {
  const { state: joinedState, first, second } = joined();
  let state = joinedState;
  const moves = [];
  for (const [person, cell, at] of [
    [ada, 0, 2_000],
    [emre, 3, 2_001],
    [ada, 1, 2_002],
    [emre, 4, 2_003],
    [ada, 2, 2_004],
  ]) {
    const move = createMove(derive(state), cell, person, at);
    assert.ok(move, `move ${cell} by ${person.name} must be legal`);
    state = deliver(state, move, person, at);
    moves.push({ payload: move, from: person });
  }
  return { state, joins: [first, second], moves };
}

test("concurrent joins keep both players in either delivery order", () => {
  const first = createJoin(ada, 1_000);
  const second = createJoin(emre, 1_001);
  // Each peer joined before hearing the other; the verified sender and
  // sequence, not a payload predecessor, decide the roster.
  const deliveries = [
    { payload: first, from: ada },
    { payload: second, from: emre },
  ];
  const left = applyDeliveries(reduce, initialState(), deliveries);
  const right = applyDeliveries(reduce, initialState(), reverse(deliveries));
  assert.deepEqual(derive(left).players, derive(right).players);
  assert.deepEqual(
    derive(left).players.map((player) => player.addr),
    ["ada", "emre"],
  );
});

test("a completed game converges when delivered in reverse", () => {
  const { state, joins, moves } = playMoves();
  assert.equal(derive(state).winner, "X");
  const deliveries = [
    ...joins.map((payload, index) => ({ payload, from: index === 0 ? ada : emre })),
    ...moves,
  ];
  const reversed = applyDeliveries(reduce, initialState(), reverse(deliveries));
  assert.deepEqual(derive(state).board, derive(reversed).board);
  assert.equal(derive(reversed).winner, "X");
  assert.equal(derive(reversed).played, 5);
});

test("a spectator's move is never played", () => {
  let { state } = joined();
  const spectatorMove = {
    v: 1,
    kind: "move",
    round: 0,
    prev: null,
    cell: 4,
    by: zoe.addr,
    byName: zoe.name,
    at: 1,
    op: "zoe-spectator-root",
  };
  state = deliver(state, spectatorMove, zoe);
  const game = derive(state);
  assert.equal(game.board[4], null);
  assert.ok(!game.invalid);
  assert.equal(game.played, 0);
});

test("the verified sender, not the payload's by field, decides the turn", () => {
  let { state } = joined();
  const forged = {
    v: 1,
    kind: "move",
    round: 0,
    prev: null,
    cell: 0,
    by: ada.addr,
    byName: ada.name,
    at: 2_000,
    op: "emre-forged-first",
  };
  // Emre delivers a move that claims Ada wrote it. The host metadata says Emre,
  // so it is a wrong-turn root and is ignored, not allowed to freeze the game.
  state = deliver(state, forged, emre);
  const game = derive(state);
  assert.ok(!game.invalid);
  assert.equal(game.board[0], null);
  assert.equal(game.nextAddr, ada.addr);
});

test("an out-of-turn second move is skipped instead of stopping the game", () => {
  let { state } = joined();
  const first = createMove(derive(state), 0, ada, 2_000);
  state = deliver(state, first, ada);
  const second = createMove(derive(state), 4, ada, 2_001);
  assert.equal(second, null, "the helper refuses an out-of-turn move");
  const forged = {
    v: 1,
    kind: "move",
    round: 0,
    prev: first.op,
    cell: 4,
    by: ada.addr,
    byName: ada.name,
    at: 2_001,
    op: "ada-second",
  };
  state = deliver(state, forged, ada);
  const game = derive(state);
  assert.ok(!game.invalid);
  assert.equal(game.board[0], "X");
  assert.equal(game.board[4], null);
  assert.equal(game.nextAddr, emre.addr);
});

test("both rematch votes advance the round in either order", () => {
  const { state } = playMoves();
  const game = derive(state);
  assert.equal(game.winner, "X");
  const adaVote = createRematch(game, state, ada, 3_000);
  const emreVote = createRematch(game, state, emre, 3_001);
  assert.ok(adaVote);
  assert.ok(emreVote);
  assert.equal(createRematch(game, state, zoe, 3_002), null);
  const voted = deliver(structuredClone(state), adaVote, ada);
  assert.equal(
    createRematch(derive(voted), voted, ada, 3_003),
    null,
    "one vote per player per round",
  );

  const deliveries = [
    { payload: adaVote, from: ada },
    { payload: emreVote, from: emre },
  ];
  const left = applyDeliveries(reduce, state, deliveries);
  const right = applyDeliveries(reduce, state, reverse(deliveries));
  assert.equal(derive(left).round, 1);
  assert.equal(derive(right).round, 1);
  assert.deepEqual(derive(left).board, Array(9).fill(null));
  assert.equal(hasVoted(left, 1, ada.addr), false);
});

test("only the two players can move and vote", () => {
  const { state } = joined();
  assert.equal(createMove(derive(state), 0, zoe, 2_000), null);
  assert.equal(createMove(derive(state), 0, emre, 2_000), null, "O cannot move first");
  assert.ok(createMove(derive(state), 0, ada, 2_000));
  assert.equal(displayName("", "abcdefghij"), "abcdefgh");
});

test("a later root join with an early at cannot displace a player", () => {
  let state = initialState();
  state = deliver(state, createJoin(ada, 1_000), ada);
  state = deliver(state, createJoin(emre, 1_001), emre);
  const zoeRoot = {
    v: 1,
    kind: "join",
    prev: null,
    at: 1,
    op: "zoe-root",
  };
  state = deliver(state, zoeRoot, zoe);
  assert.deepEqual(
    derive(state).players.map((player) => player.addr),
    ["ada", "emre"],
  );
});

test("a later root move with an early at cannot truncate the board", () => {
  const { state: joinedState } = joined();
  const first = createMove(derive(joinedState), 0, ada, 2_000);
  assert.ok(first);
  let state = deliver(joinedState, first, ada);
  const lateRoot = {
    v: 1,
    kind: "move",
    round: 0,
    prev: null,
    cell: 4,
    by: ada.addr,
    byName: ada.name,
    at: 0,
    op: "ada-root-2",
  };
  state = deliver(state, lateRoot, ada);
  const game = derive(state);
  assert.equal(game.board[0], "X");
  assert.equal(game.board[4], null);
  assert.equal(game.played, 1);
});

test("an out-of-turn child is skipped instead of freezing the game", () => {
  const { state: joinedState } = joined();
  const first = createMove(derive(joinedState), 0, ada, 2_000);
  assert.ok(first);
  let state = deliver(joinedState, first, ada);
  const outOfTurn = {
    v: 1,
    kind: "move",
    round: 0,
    prev: first.op,
    cell: 4,
    by: ada.addr,
    byName: ada.name,
    at: 0,
    op: "ada-second",
  };
  state = deliver(state, outOfTurn, ada);
  const game = derive(state);
  assert.ok(!game.invalid, "the wrong-turn sibling must not freeze the game");
  assert.equal(game.board[0], "X");
  assert.equal(game.nextAddr, emre.addr);
  const reply = createMove(derive(state), 3, emre, 2_001);
  assert.ok(reply, "the opponent can still play");
  state = deliver(state, reply, emre);
  assert.equal(derive(state).board[3], "O");
});

test("the roster freezes at the first move and ignores a later join", () => {
  const { state: joinedState } = joined();
  const first = createMove(derive(joinedState), 0, ada, 2_000);
  assert.ok(first);
  let state = deliver(joinedState, first, ada);
  const earlyJoiner = { addr: "aaa", name: "Zoe" };
  const late = {
    v: 1,
    kind: "join",
    prev: null,
    at: 1,
    op: "aaa-late-join",
  };
  state = deliver(state, late, earlyJoiner);
  const game = derive(state);
  assert.deepEqual(
    game.players.map((player) => player.addr),
    ["ada", "emre"],
  );
  assert.equal(game.board[0], "X");
});

test("a claimed name is shown beside the verified address", async () => {
  const host = new FakePeer("peer", "Peer");
  const app = await loadApp("../yapps/tictactoe/app.js", host);
  const mallory = { addr: "mallory0123456789", name: "Ada" };
  let state = initialState();
  const first = createJoin(mallory, 1_000);
  state = deliver(state, first, mallory);
  const second = createJoin(emre, 1_001);
  state = deliver(state, second, emre);
  host.receive(first, mallory, { sequence: 1 });
  host.receive(second, emre, { sequence: 1 });
  app.flushFrames();
  assert.equal(displayName("Ada", "mallory0123456789"), "Ada (mallory0)");
  assert.match(nodeText(app.document.getElementById("legend")), /Ada \(mallory0\)/);
  app.restore();
});

test("a refused send leaves the board unchanged and can be retried", async () => {
  const host = new FakePeer("ada", "Ada");
  const app = await loadApp("../yapps/tictactoe/app.js", host);
  const adaJoin = createJoin(ada, 1_000);
  const emreJoin = createJoin(emre, 1_001);
  host.receive(adaJoin, ada, { sequence: 1 });
  host.receive(emreJoin, emre, { sequence: 1 });
  app.flushFrames();
  const board = app.document.getElementById("board");
  const deliverUpdate = host.sendUpdate.bind(host);
  host.sendUpdate = () => {
    throw new Error("webxdc sendUpdate queue is full");
  };
  board.children[0].emit("click");
  app.flushFrames();
  assert.equal(nodeText(board.children[0]), "");
  assert.equal(
    app.document.getElementById("status").textContent,
    "That move could not be sent. Try again.",
  );
  host.sendUpdate = deliverUpdate;
  board.children[0].emit("click");
  app.flushFrames();
  assert.equal(nodeText(board.children[0]), "X");
  app.restore();
});

test("ten thousand joins replay in linear time", () => {
  const start = performance.now();
  let state = initialState();
  for (let index = 0; index < 10_000; index += 1) {
    const payload = createJoin(ada, 1_000 + index);
    state = reduce(state, {
      payload,
      yappers: { sender: { addr: ada.addr }, sequence: index + 1 },
    });
  }
  const elapsed = performance.now() - start;
  assert.equal(Object.keys(state.joins).length, 10_000);
  assert.ok(elapsed < 2_000, `10,000 joins took ${elapsed.toFixed(0)} ms`);
});

test("the app paints a replay once, not once per update", async () => {
  const host = new FakePeer("peer", "Peer");
  const app = await loadApp("../yapps/tictactoe/app.js", host);
  const board = app.document.getElementById("board");
  let paints = 0;
  const paint = board.replaceChildren.bind(board);
  board.replaceChildren = (...children) => {
    paints += 1;
    paint(...children);
  };
  host.receive(createJoin(ada, 1_000), ada, { sequence: 1 });
  host.receive(createJoin(emre, 1_001), emre, { sequence: 1 });
  for (let index = 0; index < 200; index += 1) {
    const junk = {
      v: 1,
      kind: "move",
      round: 0,
      prev: `missing-${index}`,
      cell: index % 9,
      by: ada.addr,
      byName: ada.name,
      at: 2_000 + index,
      op: `ada-junk-${index}`,
      roster: [],
    };
    host.receive(junk, ada, { sequence: index + 2 });
  }
  app.flushFrames();
  assert.equal(board.children.length, 9);
  assert.ok(paints <= 1, `the replay painted ${paints} times`);
  app.restore();
});

test("the app keeps an earlier join that arrives after a newer move from the same sender", async () => {
  const host = new FakePeer("peer", "Peer");
  const app = await loadApp("../yapps/tictactoe/app.js", host);
  let state = initialState();
  const adaJoin = createJoin(ada, 1_000);
  state = deliver(state, adaJoin, ada);
  const emreJoin = createJoin(emre, 1_001);
  state = deliver(state, emreJoin, emre);
  const adaMove = createMove(derive(state), 0, ada, 2_000);
  assert.ok(adaMove);
  // Ada authored join sequence 1 and move sequence 2, but the move arrives first.
  host.receive(adaMove, ada, { sequence: 2 });
  host.receive(adaJoin, ada, { sequence: 1 });
  host.receive(emreJoin, emre, { sequence: 1 });
  app.flushFrames();
  const board = app.document.getElementById("board");
  assert.equal(nodeText(board.children[0]), "X");
  assert.match(nodeText(app.document.getElementById("legend")), /Ada/);
  app.restore();
});

// Lane 7: three peers on one network, the carry, and hostile input.

import { exportState } from "../yapps/tictactoe/logic.js";
import { Network } from "./host.mjs";

function threePeers() {
  const network = new Network();
  const peers = [ada, emre, zoe].map((person) => {
    const peer = network.peer(person.addr, person.name);
    peer.state = initialState();
    peer.setUpdateListener((update) => {
      peer.state = reduce(peer.state, update);
    });
    return peer;
  });
  return { network, peers };
}

function sendAs(network, peer, payload) {
  if (payload) peer.sendUpdate(payload);
  return payload;
}

test("a_third_persons_move_is_ignored_everywhere", () => {
  const { network, peers } = threePeers();
  const [a, e, z] = peers;
  sendAs(network, a, createJoin(ada, 1_000));
  sendAs(network, e, createJoin(emre, 1_001));
  network.deliverAll();
  sendAs(network, a, createMove(derive(a.state), 4, ada, 2_000));
  network.deliverAll();
  // Zoe joins late and forges a move as if it were her turn, naming the head.
  sendAs(network, z, createJoin(zoe, 2_500));
  const game = derive(z.state);
  sendAs(network, z, {
    v: 1,
    kind: "move",
    round: game.round,
    prev: game.head,
    cell: 0,
    roster: game.players.map((player) => player.join),
    by: zoe.addr,
    byName: "Zoe",
    at: 2_600,
    op: "zoe-forged",
  });
  // Out of turn: Ada moves again before Emre.
  sendAs(network, a, {
    ...createMove({ ...derive(a.state), nextAddr: ada.addr }, 8, ada, 2_700),
  });
  network.deliver(a);
  network.deliver(e, "reverse");
  network.deliver(z, (pending) => [...pending].sort(() => 0).reverse());
  for (const peer of peers) {
    const board = derive(peer.state).board;
    assert.deepEqual(board, [null, null, null, null, "X", null, null, null, null], peer.selfAddr);
    assert.equal(derive(peer.state).nextAddr, emre.addr);
  }
});

test("two_devices_with_opposite_arrival_order_show_the_same_board", () => {
  const network = new Network();
  const players = [ada, emre].map((person) => {
    const peer = network.peer(person.addr, person.name);
    peer.state = initialState();
    return { peer, person };
  });
  const [first, second] = players;
  first.peer.sendUpdate(createJoin(ada, 1_000));
  second.peer.sendUpdate(createJoin(emre, 1_001));
  // Both play the whole game from the log in log order, as the authors did.
  let state = initialState();
  for (const entry of network.log) {
    state = reduce(state, makeUpdate(entry.payload, entry.from, entry.sequence));
  }
  for (const [person, cell] of [
    [ada, 0],
    [emre, 3],
    [ada, 1],
    [emre, 4],
    [ada, 8],
    [emre, 5],
  ]) {
    const move = createMove(derive(state), cell, person, 2_000 + cell);
    assert.ok(move);
    (person === ada ? first : second).peer.sendUpdate(move);
    state = reduce(state, makeUpdate(move, person, 0));
  }
  const left = new Network();
  left.log = network.log;
  const watchers = [left.peer("w1", "W1"), left.peer("w2", "W2")];
  for (const watcher of watchers) {
    watcher.state = initialState();
    watcher.setUpdateListener((update) => {
      watcher.state = reduce(watcher.state, update);
    });
  }
  left.deliver(watchers[0]);
  left.deliver(watchers[1], "reverse");
  assert.deepEqual(derive(watchers[0].state).board, derive(watchers[1].state).board);
  assert.equal(derive(watchers[0].state).winner, "O");
  assert.deepEqual(derive(watchers[0].state), derive(state));
});

test("a_carry_restores_the_board", () => {
  const { state } = (() => {
    const { state: joinedState } = joined();
    let current = joinedState;
    for (const [person, cell] of [
      [ada, 4],
      [emre, 0],
      [ada, 8],
    ]) {
      current = deliver(current, createMove(derive(current), cell, person, 3_000 + cell), person);
    }
    return { state: current };
  })();
  const carried = exportState(state);
  assert.ok(JSON.stringify(carried).length < 16_000, "a carry fits one update");
  const fresh = reduce(initialState(), makeUpdate(carried, ada, 1, [], { carry: true }));
  const before = derive(state);
  const after = derive(fresh);
  assert.deepEqual(after.board, before.board);
  assert.deepEqual(after.players, before.players);
  assert.equal(after.nextAddr, emre.addr);
  // Play goes on from the carried board.
  const next = createMove(after, 2, emre, 4_000);
  assert.ok(next);
  const continued = derive(reduce(fresh, makeUpdate(next, emre, 2)));
  assert.equal(continued.board[2], "O");
  // A carry without the host's mark is just a payload, and changes nothing.
  assert.deepEqual(derive(reduce(initialState(), makeUpdate(carried, zoe, 1))).board, Array(9).fill(null));
});

test("hostile payloads never throw out of the reducer", () => {
  let state = joined().state;
  for (const payload of [null, 7, "x", [], { v: 1 }, { v: 1, kind: "move", op: "a".repeat(16_000) }]) {
    state = reduce(state, makeUpdate(payload, zoe, 1));
  }
  state = reduce(state, makeUpdate({ kind: "carry", round: "x", players: 5 }, zoe, 2, [], { carry: true }));
  assert.equal(derive(state).players.length, 2);
});

// Final review: replays by another member, the own echo, compaction, languages.

test("a member who re-sends a player's move under its own address changes nothing, in any order", () => {
  const boards = [];
  for (const copyFirst of [false, true]) {
    let { state } = joined();
    const move = createMove(derive(state), 4, ada, 2_000);
    const original = makeUpdate(move, ada, 3);
    const copy = makeUpdate(structuredClone(move), zoe, 1);
    for (const update of copyFirst ? [copy, original] : [original, copy]) {
      state = reduce(state, update);
    }
    const game = derive(state);
    assert.equal(game.board[4], "X", copyFirst ? "copy first" : "original first");
    assert.equal(game.nextAddr, emre.addr);
    boards.push(game.board);
  }
  assert.deepEqual(boards[0], boards[1]);
});

test("this device's own move takes the verified sequence when its echo arrives", () => {
  let { state } = joined();
  const move = createMove(derive(state), 4, ada, 2_000);
  // The page applies its own move at once, without a host sequence.
  state = reduce(state, { payload: move, yappers: { sender: { addr: ada.addr } } });
  state = reduce(state, makeUpdate(move, ada, 7));
  assert.equal(exportState(state).moves[0].sequence, 7);
  assert.equal(derive(state).board[4], "X");
});

/// A host whose `webxdc.yappers` is frozen with an `exportState` accessor, as
/// the Yappers shim builds it.
function frozenExportHost(addr, name) {
  const peer = new FakePeer(addr, name);
  const holder = { fn: null };
  const yappers = { ...peer.yappers };
  Object.defineProperty(yappers, "exportState", {
    enumerable: true,
    get: () => holder.fn,
    set: (value) => {
      holder.fn = typeof value === "function" ? value : null;
    },
  });
  peer.yappers = Object.freeze(yappers);
  return { peer, holder };
}

test("the page hands its state to the host's frozen exportState accessor", async () => {
  const { peer, holder } = frozenExportHost("ada", "Ada");
  const app = await loadApp("../yapps/tictactoe/app.js", peer);
  receiveJoins(peer);
  app.flushFrames();
  assert.equal(typeof holder.fn, "function", "exportState is registered");
  const carried = holder.fn();
  assert.equal(carried.kind, "carry");
  assert.equal(carried.players.length, 2);
  app.restore();
});

function receiveJoins(peer) {
  peer.receive(createJoin(ada, 1_000), ada, { sequence: 1 });
  peer.receive(createJoin(emre, 1_001), emre, { sequence: 1 });
}

test("the page speaks the six languages", async () => {
  for (const [language, title] of [
    ["en", "Tic-tac-toe"],
    ["tr", "XOX"],
    ["de", "Tic-Tac-Toe"],
    ["es", "Tres en raya"],
    ["fr", "Morpion"],
    ["pt-BR", "Jogo da velha"],
  ]) {
    const peer = new FakePeer("ada", "Ada");
    const app = await loadApp("../yapps/tictactoe/app.js", peer, language);
    assert.equal(app.document.getElementById("title").textContent, title, language);
    assert.equal(app.document.documentElement.lang, language);
    app.restore();
  }
});
