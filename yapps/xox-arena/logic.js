// MIT License. Copyright (c) 2026 Yappers contributors.
//
// XOX Arena's state is the referee bot's board. Players send joins and moves
// as requests; only the deployer bot's "board" update changes the game, so a
// client cannot forge a win. The deployer may also play as the opponent.

import { newestPerKey } from "./checkpoint.js";
export const VERSION = 1;

const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function seat(value) {
  return typeof value === "string" && value.length > 0 ? value.slice(0, 128) : null;
}

export function winnerOf(board) {
  for (const [a, b, c] of LINES) {
    const value = board[a];
    if (value && value === board[b] && value === board[c]) return value;
  }
  return board.every(Boolean) ? "draw" : null;
}

export function initialState() {
  return {
    board: Array(9).fill(null),
    seats: { x: null, o: null },
    turn: "x",
    result: null,
    round: 0,
    ready: false,
    localJoin: false,
  };
}

export function updateSender(update) {
  const verified = update?.yappers?.sender?.addr;
  return typeof verified === "string" ? verified : "";
}

export function isDeployer(update, deployer) {
  return Boolean(deployer) && updateSender(update) === deployer;
}

function normaliseBoard(value) {
  if (!Array.isArray(value) || value.length !== 9) return null;
  return value.map((cell) => (cell === "x" || cell === "o" ? cell : null));
}

export function reduce(state, update, deployer) {
  const payload = update?.payload ?? update;
  if (!payload || payload.v !== VERSION) return state;
  if (!isDeployer(update, deployer)) return state;
  if (payload.kind !== "board") return state;
  const board = normaliseBoard(payload.board) ?? Array(9).fill(null);
  const round = Number.isSafeInteger(payload.round) && payload.round >= 0 ? payload.round : 0;
  const result =
    payload.result === "x" || payload.result === "o" || payload.result === "draw"
      ? payload.result
      : winnerOf(board);
  return {
    ...state,
    board,
    seats: {
      x: seat(payload.seats?.x),
      o: seat(payload.seats?.o),
    },
    turn: payload.turn === "o" ? "o" : "x",
    result,
    round,
    ready: true,
  };
}

export function markJoined(state) {
  return { ...state, localJoin: true };
}

export function createJoin() {
  return { v: VERSION, type: "join", kind: "join" };
}

export function createMove(state, cell) {
  if (!Number.isInteger(cell) || cell < 0 || cell > 8) return null;
  if (state.result || !state.ready || state.board[cell]) return null;
  return {
    v: VERSION,
    type: "move",
    kind: "move",
    cell,
    round: state.round,
  };
}

/// A seated player's request for the next round, once this one has a result.
export function createAgain(state) {
  return { v: VERSION, type: "again", kind: "again", round: state.round };
}

export function selfSeat(state, self) {
  if (state.seats.x === self) return "x";
  if (state.seats.o === self) return "o";
  return null;
}

export function playable(state, self) {
  const mine = selfSeat(state, self);
  return Boolean(mine) && !state.result && state.turn === mine;
}

// The referee. A bot runs it in its own process; when a person sent the arena,
// that person's own page runs it (`webxdc.yappers.deployer === selfAddr`). The
// referee folds the requests in this device's arrival order, which never changes
// on replay, and publishes a board only when it differs from the last one it
// published. Members still accept only the deployer's boards, so nobody else can
// forge a win.

/// A seat whose player has sent nothing for this long is free for someone who wants to play: a
/// player who left the chat must not keep a seat forever.
export const SEAT_IDLE_MS = 10 * 60 * 1000;

export function refereeInitial() {
  return {
    board: Array(9).fill(null),
    seats: { x: null, o: null },
    // When each seated player last sent the referee a request, by the referee's own clock (never a
    // claim a player makes), or null before the referee saw one.
    activity: { x: null, o: null },
    turn: "x",
    result: null,
    round: 0,
  };
}

function seatOf(referee, sender) {
  if (referee.seats.x === sender) return "x";
  if (referee.seats.o === sender) return "o";
  return null;
}

function nextRound(referee, seats, activity) {
  return {
    board: Array(9).fill(null),
    seats,
    activity,
    turn: "x",
    result: null,
    round: referee.round + 1,
  };
}

/// One request from `sender` (a host-verified address) applied to the referee's state. `now` is the
/// referee's own clock at the request's arrival: the one input a seat's idleness is judged by, so
/// the same requests with the same arrival times always give the same board.
export function refereeApply(referee, payload, sender, now = 0) {
  if (!payload || payload.v !== VERSION || !sender) return referee;
  const touched = touch(referee, sender, now);
  const applied = applyRequest(touched, payload, sender, now);
  return applied;
}

/// A seated player's request shows they are still here.
function touch(referee, sender, now) {
  const mine = seatOf(referee, sender);
  if (!mine || !now) return referee;
  return { ...referee, activity: { ...referee.activity, [mine]: now } };
}

function idleSeat(referee, now) {
  if (!now) return null;
  let found = null;
  for (const symbol of ["x", "o"]) {
    const seen = referee.activity?.[symbol];
    if (typeof seen !== "number" || now - seen < SEAT_IDLE_MS) continue;
    if (found === null || seen < referee.activity[found]) found = symbol;
  }
  return found;
}

function applyRequest(referee, payload, sender, now) {
  const kind = payload.type ?? payload.kind;
  if (kind === "join") {
    if (seatOf(referee, sender)) return referee;
    const taken = (symbol) => ({
      ...referee,
      seats: { ...referee.seats, [symbol]: sender.slice(0, 128) },
      activity: { ...referee.activity, [symbol]: now || null },
    });
    if (!referee.seats.x) return taken("x");
    if (!referee.seats.o) return taken("o");
    // Both seats are taken: one whose player has been silent for SEAT_IDLE_MS goes to the newcomer,
    // and the game starts over (a half-played board is not the newcomer's to finish).
    const idle = idleSeat(referee, now);
    if (idle === null) return referee;
    return nextRound(
      referee,
      { ...referee.seats, [idle]: sender.slice(0, 128) },
      { ...referee.activity, [idle]: now }
    );
  }
  if (kind === "again") {
    // The next round, asked by a player of this one after its result: the
    // seats swap, so each player opens every other round.
    if (!referee.result || payload.round !== referee.round) return referee;
    if (!seatOf(referee, sender)) return referee;
    return nextRound(
      referee,
      { x: referee.seats.o, o: referee.seats.x },
      { x: referee.activity?.o ?? null, o: referee.activity?.x ?? null }
    );
  }
  if (kind !== "move" || referee.result) return referee;
  if (sender !== referee.seats[referee.turn]) return referee;
  const cell = payload.cell;
  if (!Number.isInteger(cell) || cell < 0 || cell > 8 || referee.board[cell]) return referee;
  if (payload.round !== referee.round) return referee;
  const board = referee.board.slice();
  board[cell] = referee.turn;
  return {
    ...referee,
    board,
    turn: referee.turn === "x" ? "o" : "x",
    result: winnerOf(board),
  };
}

/// The board update the referee publishes.
export function boardPayload(referee) {
  return {
    v: VERSION,
    type: "board",
    kind: "board",
    board: referee.board,
    seats: referee.seats,
    turn: referee.turn,
    result: referee.result,
    round: referee.round,
  };
}

/// Whether `payload` is a request the referee reads.
export function isRequest(payload) {
  const kind = payload?.type ?? payload?.kind;
  return payload?.v === VERSION && (kind === "join" || kind === "move" || kind === "again");
}

// Checkpoints (`checkpoint.js`) --------------------------------------------------------

/// What this account's checkpoint carries: its newest join, its requests of the board's round
/// and, from the arena's own referee page, its newest board, which that referee resumes from
/// (`refereeResume`). A request of an earlier round is in that board already.
export function checkpointEntries(own, state) {
  const kindOf = (payload) => payload?.type ?? payload?.kind;
  const newest = newestPerKey(own, ({ payload }) => {
    if (payload?.v !== VERSION) return null;
    const kind = kindOf(payload);
    return kind === "join" || kind === "board" ? kind : null;
  });
  const current = own
    .filter(({ update }) => {
      const payload = update.payload;
      const kind = kindOf(payload);
      return payload?.v === VERSION && (kind === "move" || kind === "again") && payload.round === state.round;
    })
    .map((item) => item.entry);
  return [...newest, ...current];
}

/// The referee page reads back one of its own boards: when it is ahead of what the requests
/// replayed so far gave (a checkpoint released those requests), the referee continues from it.
export function refereeResume(referee, payload) {
  if (!payload || payload.v !== VERSION || (payload.type ?? payload.kind) !== "board") return referee;
  const board = normaliseBoard(payload.board);
  const round = Number.isSafeInteger(payload.round) && payload.round >= 0 ? payload.round : 0;
  if (!board) return referee;
  const filled = (cells) => cells.filter(Boolean).length;
  if (round < referee.round || (round === referee.round && filled(board) <= filled(referee.board))) return referee;
  return {
    ...referee,
    board,
    seats: { x: seat(payload.seats?.x), o: seat(payload.seats?.o) },
    turn: payload.turn === "o" ? "o" : "x",
    result: payload.result === "x" || payload.result === "o" || payload.result === "draw" ? payload.result : winnerOf(board),
    round,
  };
}
