// MIT License. Copyright (c) 2026 Yappers contributors.
//
// The whiteboard engine. Finished strokes are shared updates, so everyone who
// opens the board sees the same picture whatever order the updates arrive in:
//
// - a stroke belongs to its author (host-verified) and has an id the author
//   chose; two copies of one stroke collapse to the same one;
// - strokes are drawn in (clock, author, id) order, so every peer paints them
//   in the same order, and an eraser stroke removes what is under it at that
//   point of the order;
// - "clear" is the sender's (the deployer's) alone and carries an epoch: it
//   drops every stroke of an earlier epoch, and a stroke drawn after seeing it
//   carries the new epoch, so a stroke drawn at the same time as a clear is
//   cleared on every peer, not on some; a stroke of a later epoch shows only
//   once that clear is here;
// - "undo" removes the author's own stroke by id; it works whichever of the
//   two arrives first.
//
// Live strokes (a pen still moving) travel on the realtime channel only. They
// are previews: nothing there is stored, and the finished stroke replaces them.

import { newestPerKey } from "./checkpoint.js";
export const VERSION = 1;
export const GRID = 1000;
export const MAX_POINTS = 240;
export const MAX_STROKES = 4000;
export const MAX_BATCH_STROKES = 40;
export const MAX_BATCH_BYTES = 12000;
export const PALETTE = 8;
export const SIZES = [4, 10, 22, 44];
export const MAX_ID = 24;
export const MAX_UNDO_IDS = 32;
export const MAX_TOMBSTONES = 20000;
export const LIVE_MAX_BYTES = 6000;
export const LIVE_TTL_MS = 8000;
export const LIVE_MAX_STROKES = 64;
export const LIVE_MAX_POINTS = 1200;

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

export function byteLength(value) {
  return ENCODER.encode(JSON.stringify(value)).length;
}

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

export function updateSender(update) {
  const verified = update?.yappers?.sender?.addr;
  return typeof verified === "string" ? verified : "";
}

export function initialState() {
  return { epoch: 0, strokes: new Map(), undone: new Set() };
}

function clampInt(value, low, high) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return low;
  return Math.max(low, Math.min(high, number));
}

function pointsOf(value) {
  if (!Array.isArray(value)) return null;
  const length = Math.min(value.length - (value.length % 2), MAX_POINTS * 2);
  if (length < 2) return null;
  const points = new Array(length);
  for (let index = 0; index < length; index += 1) {
    if (typeof value[index] !== "number") return null;
    points[index] = clampInt(value[index], 0, GRID);
  }
  return points;
}

/// One stroke from the wire, bounded, or null when it is not a stroke.
export function cleanStroke(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = stringOrEmpty(raw.i).slice(0, MAX_ID);
  const points = pointsOf(raw.p);
  if (!id || !points) return null;
  return {
    i: id,
    c: clampInt(raw.c, 0, PALETTE - 1),
    w: clampInt(raw.w, 0, SIZES.length - 1),
    e: raw.e === 1 || raw.e === true ? 1 : 0,
    p: points,
    t: typeof raw.t === "number" && Number.isFinite(raw.t) ? Math.round(raw.t) : 0,
    k: clampInt(raw.k, 0, 1_000_000_000),
  };
}

function strokeKey(author, id) {
  return `${author}|${id}`;
}

/// The paint order, the same on every peer.
export function compareStrokes(left, right) {
  if (left.t !== right.t) return left.t - right.t;
  if (left.author !== right.author) return left.author < right.author ? -1 : 1;
  if (left.i !== right.i) return left.i < right.i ? -1 : 1;
  return 0;
}

// Every field of a stroke, so two versions of one stroke compare whole.
function strokeRank(stroke) {
  return JSON.stringify([stroke.p, stroke.c, stroke.w, stroke.e, stroke.t, stroke.k]);
}

function trim(state) {
  if (state.strokes.size <= MAX_STROKES + 200) return;
  const kept = [...state.strokes.values()].sort(compareStrokes).slice(-MAX_STROKES);
  state.strokes = new Map(kept.map((stroke) => [strokeKey(stroke.author, stroke.i), stroke]));
}

function addStroke(state, author, raw) {
  const stroke = cleanStroke(raw);
  if (!stroke || stroke.k < state.epoch) return;
  const key = strokeKey(author, stroke.i);
  if (state.undone.has(key)) return;
  const held = state.strokes.get(key);
  // Two different strokes under one key: the same one wins on every peer.
  if (held && strokeRank(held) <= strokeRank(stroke)) return;
  state.strokes.set(key, { ...stroke, author });
}

/// Folds one update. `clearer` is the address allowed to clear the board; with
/// none (a standard host) anyone may.
export function reduce(state, update, clearer = "") {
  const payload = update?.payload ?? update;
  if (!payload || typeof payload !== "object" || payload.v !== VERSION) return state;
  const author = updateSender(update);
  if (!author) return state;

  if (payload.kind === "strokes" && Array.isArray(payload.strokes)) {
    for (const raw of payload.strokes.slice(0, MAX_BATCH_STROKES)) addStroke(state, author, raw);
    trim(state);
    return state;
  }

  if (payload.kind === "undo" && Array.isArray(payload.ids)) {
    for (const id of payload.ids.slice(0, MAX_UNDO_IDS)) {
      if (typeof id !== "string" || !id || id.length > MAX_ID) continue;
      const key = strokeKey(author, id);
      state.strokes.delete(key);
      if (state.undone.size < MAX_TOMBSTONES) state.undone.add(key);
    }
    return state;
  }

  if (payload.kind === "clear") {
    if (clearer && author !== clearer) return state;
    const epoch = clampInt(payload.k, 0, 1_000_000_000);
    if (epoch <= state.epoch) return state;
    state.epoch = epoch;
    for (const [key, stroke] of state.strokes) {
      if (stroke.k < epoch) state.strokes.delete(key);
    }
    return state;
  }
  return state;
}

/// The strokes to paint, oldest first. A stroke of a later epoch than the
/// board's waits for its clear: a forged epoch no clear reaches never shows,
/// so it cannot outlive the sender's clear.
export function visibleStrokes(state) {
  return [...state.strokes.values()]
    .filter((stroke) => stroke.k <= state.epoch)
    .sort(compareStrokes)
    .slice(-MAX_STROKES);
}

/// Drops points closer than `step` to the one before and keeps the last point.
export function simplify(points, step = 3) {
  const out = [];
  for (let index = 0; index + 1 < points.length; index += 2) {
    const x = clampInt(points[index], 0, GRID);
    const y = clampInt(points[index + 1], 0, GRID);
    const length = out.length;
    if (length >= 2 && Math.hypot(x - out[length - 2], y - out[length - 1]) < step) continue;
    out.push(x, y);
  }
  const lastX = clampInt(points[points.length - 2], 0, GRID);
  const lastY = clampInt(points[points.length - 1], 0, GRID);
  if (out.length >= 2 && (out[out.length - 2] !== lastX || out[out.length - 1] !== lastY)) {
    out.push(lastX, lastY);
  }
  if (out.length === 2) out.push(out[0], out[1]);
  return out;
}

/// A drawn path as one or more strokes of at most MAX_POINTS points, each
/// continuing from the previous one's last point.
export function strokesFromPath(path, { id, colour, size, erase, at, epoch }) {
  const points = simplify(path);
  if (points.length < 2) return [];
  const strokes = [];
  let start = 0;
  let part = 0;
  for (;;) {
    const end = Math.min(points.length, start + MAX_POINTS * 2);
    let slice = points.slice(start, end);
    if (slice.length === 2) slice = [...slice, ...slice];
    strokes.push({
      i: `${id}.${part}`.slice(0, MAX_ID),
      c: colour,
      w: size,
      e: erase ? 1 : 0,
      p: slice,
      t: at + part,
      k: epoch,
    });
    if (end >= points.length) break;
    start = end - 2;
    part += 1;
  }
  return strokes;
}

/// Groups strokes into update payloads, each under the byte and count limits.
export function packBatches(strokes) {
  const batches = [];
  let current = [];
  for (const stroke of strokes) {
    const next = [...current, stroke];
    const payload = { v: VERSION, kind: "strokes", strokes: next };
    if (current.length > 0 && (next.length > MAX_BATCH_STROKES || byteLength(payload) > MAX_BATCH_BYTES)) {
      batches.push({ v: VERSION, kind: "strokes", strokes: current });
      current = [stroke];
    } else {
      current = next;
    }
  }
  if (current.length > 0) batches.push({ v: VERSION, kind: "strokes", strokes: current });
  return batches;
}

/// The undo for `self`'s newest path on the board (every part of it), or null.
export function createUndo(state, self) {
  const own = visibleStrokes(state).filter((stroke) => stroke.author === self);
  const last = own[own.length - 1];
  if (!last) return null;
  const group = last.i.slice(0, last.i.lastIndexOf(".") + 1);
  const ids = own
    .filter((stroke) => (group ? stroke.i.startsWith(group) : stroke.i === last.i))
    .map((stroke) => stroke.i)
    .slice(0, MAX_UNDO_IDS);
  return { v: VERSION, kind: "undo", ids };
}

export function createClear(state) {
  return { v: VERSION, kind: "clear", k: state.epoch + 1 };
}

export function canClear(self, clearer) {
  return !clearer || self === clearer;
}

// Live strokes -------------------------------------------------------------

export function encodeLive(frame) {
  const bytes = ENCODER.encode(JSON.stringify(frame));
  return bytes.length <= LIVE_MAX_BYTES ? bytes : null;
}

/// A live frame from the channel, bounded, or null.
export function decodeLive(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > LIVE_MAX_BYTES) return null;
  let frame;
  try {
    frame = JSON.parse(DECODER.decode(bytes));
  } catch (_) {
    return null;
  }
  if (!frame || frame.v !== VERSION || frame.t !== "p") return null;
  const id = stringOrEmpty(frame.i).slice(0, MAX_ID);
  if (!id || !Array.isArray(frame.p)) return null;
  const points = [];
  for (const value of frame.p.slice(0, MAX_POINTS * 2)) {
    if (typeof value !== "number") return null;
    points.push(clampInt(value, 0, GRID));
  }
  if (points.length < 2) return null;
  return {
    i: id,
    n: stringOrEmpty(frame.n).slice(0, 40),
    c: clampInt(frame.c, 0, PALETTE - 1),
    w: clampInt(frame.w, 0, SIZES.length - 1),
    e: frame.e === 1 ? 1 : 0,
    p: points.slice(0, points.length - (points.length % 2)),
  };
}

export function liveFrame({ id, name, colour, size, erase, points }) {
  return { v: VERSION, t: "p", i: id, n: String(name ?? "").slice(0, 40), c: colour, w: size, e: erase ? 1 : 0, p: points };
}

export function initialLive() {
  return new Map();
}

/// Adds a chunk to the live strokes (previews, bounded and short-lived).
export function applyLive(live, frame, now) {
  const held = live.get(frame.i);
  if (held) {
    if (held.p.length + frame.p.length <= LIVE_MAX_POINTS * 2) held.p.push(...frame.p);
    held.seen = now;
    return live;
  }
  if (live.size >= LIVE_MAX_STROKES) return live;
  live.set(frame.i, { ...frame, p: frame.p.slice(), seen: now });
  return live;
}

export function expireLive(live, now) {
  for (const [id, stroke] of live) {
    if (now - stroke.seen > LIVE_TTL_MS) live.delete(id);
  }
  return live;
}

/// A finished stroke replaces its preview.
export function settleLive(live, ids) {
  for (const id of ids) live.delete(id);
  return live;
}

// Checkpoints (`checkpoint.js`) --------------------------------------------------------

/// What `self`'s checkpoint carries: its newest clear (the deployer's), every stroke of its that
/// is still on the board, made up into fresh batches (a stroke is keyed by its author and id, so
/// a copy of one is the same stroke), and every stroke of its it undid, as made-up undos, so a
/// stroke a sibling device drew stays undone.
export function checkpointEntries(own, state, self) {
  const clear = newestPerKey(own, ({ payload }) => (payload?.v === VERSION && payload.kind === "clear" ? "clear" : null));
  const mine = [...state.strokes.values()]
    .filter((stroke) => stroke.author === self)
    .sort(compareStrokes)
    .map(({ author: _author, ...stroke }) => stroke);
  const strokes = packBatches(mine).map((p) => ({ p }));
  const prefix = `${self}|`;
  const undone = [...state.undone].filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
  const undos = [];
  for (let start = 0; start < undone.length; start += MAX_UNDO_IDS) {
    undos.push({ p: { v: VERSION, kind: "undo", ids: undone.slice(start, start + MAX_UNDO_IDS) } });
  }
  return [...clear, ...strokes, ...undos];
}
