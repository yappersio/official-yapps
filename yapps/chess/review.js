// MIT License. Copyright (c) 2026 Yappers contributors.

import { inCheck, moveUci, newGame, playUci } from "./logic.js";

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

// Replay the accepted line, never the incoming requests. playUci replaces
// the position, so the snapshots share no mutable board with the live game.
export function timeline(moves) {
  const game = newGame();
  const taken = { w: "", b: "" };
  let balance = 0; // Positive favors White. Promotion gains material too.
  const snapshot = (move) => ({
    position: game.position,
    check: inCheck(game.position),
    move,
    captured: { ...taken },
    balance,
  });
  const frames = [snapshot(null)];
  for (const uci of moves) {
    const move = game.legal.find((candidate) => moveUci(candidate) === uci);
    const color = game.position.turn;
    if (!move || !playUci(game, uci)) break;
    const gain = move.promotion ? VALUE[move.promotion] - VALUE.p : 0;
    const capture = move.captured?.toLowerCase();
    if (capture) taken[color] += capture;
    balance += (color === "w" ? 1 : -1) * (gain + (VALUE[capture] ?? 0));
    frames.push(snapshot(move));
  }
  return frames;
}
