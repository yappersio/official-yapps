// MIT License. Copyright (c) 2026 Yappers contributors.
//
// XOX Arena's state is the referee bot's board. Players send joins and moves
// as requests; only the deployer bot's "board" update changes the game, so a
// client cannot forge a win. The deployer may also play as the opponent.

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

export function refereeInitial() {
  return {
    board: Array(9).fill(null),
    seats: { x: null, o: null },
    turn: "x",
    result: null,
    round: 0,
  };
}

/// One request from `sender` (a host-verified address) applied to the referee's state.
export function refereeApply(referee, payload, sender) {
  if (!payload || payload.v !== VERSION || !sender) return referee;
  const kind = payload.type ?? payload.kind;
  if (kind === "join") {
    if (referee.seats.x === sender || referee.seats.o === sender) return referee;
    if (!referee.seats.x) return { ...referee, seats: { ...referee.seats, x: sender.slice(0, 128) } };
    if (!referee.seats.o) return { ...referee, seats: { ...referee.seats, o: sender.slice(0, 128) } };
    return referee;
  }
  if (kind === "again") {
    // The next round, asked by a player of this one after its result: the
    // seats swap, so each player opens every other round.
    if (!referee.result || payload.round !== referee.round) return referee;
    if (sender !== referee.seats.x && sender !== referee.seats.o) return referee;
    return {
      board: Array(9).fill(null),
      seats: { x: referee.seats.o, o: referee.seats.x },
      turn: "x",
      result: null,
      round: referee.round + 1,
    };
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
