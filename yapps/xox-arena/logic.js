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
  const round = Number.isInteger(payload.round) && payload.round >= 0 ? payload.round : 0;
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

export function selfSeat(state, self) {
  if (state.seats.x === self) return "x";
  if (state.seats.o === self) return "o";
  return null;
}

export function playable(state, self) {
  const mine = selfSeat(state, self);
  return Boolean(mine) && !state.result && state.turn === mine;
}
