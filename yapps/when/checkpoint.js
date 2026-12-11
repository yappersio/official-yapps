// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Yappers checkpoints, shared by every official Yapp (each Yapp ships an identical copy; a test
// keeps them equal).
//
// A Yappers host keeps 32 MiB of live updates per device and Yapp. A checkpoint
// (`webxdc.yappers.sendCheckpoint`) releases every earlier update of the device that sends it,
// so a device that checkpoints when its share is nearly full never fills it.
//
// What a checkpoint carries: this account's own operations that the current state still needs,
// as the app's own payloads (`compact`). Every receiver replays them through the app's normal
// reducer as updates of the checkpoint's verified sender, with the author sequence and device
// each operation first had, so a receiver that still holds the original treats the copy as the
// duplicate it is, and one that never saw it applies it as if it had arrived then. A checkpoint
// can only restate its own sender's operations: a member can never put words in another's mouth.
// Each receiver therefore merges, never replaces: another member's newer update that arrives
// first is never lost to a checkpoint that predates it.
//
// A checkpoint that does not fit one update is sent in parts: the first as the checkpoint, the
// rest as ordinary updates after it (the host keeps them, they name the checkpoint). Every part
// is replayed on its own. A host or webxdc page without `sendCheckpoint` never sends one, and an
// older page ignores the payload.

/// The payload key that marks a checkpoint part.
export const CHECKPOINT_KEY = "yappersCheckpoint";

/// The JSON text one part may take, under the 16,000-byte update bound.
export const PART_BYTES = 15_000;

function numberOrNull(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function senderOf(update) {
  const addr = update?.yappers?.sender?.addr;
  return typeof addr === "string" ? addr : "";
}

/// Whether `payload` is a checkpoint part.
export function isCheckpoint(payload) {
  return Boolean(payload) && typeof payload === "object" && Array.isArray(payload[CHECKPOINT_KEY]);
}

/// The updates one checkpoint part stands for: each operation as an update of the part's
/// verified sender, with its own author sequence and device when it names them. A payload that
/// is not a checkpoint is the one update it is.
export function expand(update) {
  const payload = update?.payload;
  if (!isCheckpoint(payload)) return [update];
  const yappers = update.yappers ?? {};
  const sender = yappers.sender ?? {};
  const out = [];
  for (const entry of payload[CHECKPOINT_KEY]) {
    if (!entry || typeof entry !== "object" || !entry.p || typeof entry.p !== "object") continue;
    if (isCheckpoint(entry.p)) continue;
    const sequence = numberOrNull(entry.s) ?? numberOrNull(yappers.sequence);
    const device = typeof entry.d === "string" && entry.d ? entry.d : sender.device;
    out.push({
      ...update,
      payload: entry.p,
      yappers: {
        ...yappers,
        sender: { ...sender, ...(device ? { device } : {}) },
        ...(sequence !== null ? { sequence } : {}),
        seen: Array.isArray(entry.seen) ? entry.seen : [],
        carry: undefined,
      },
    });
  }
  return out;
}

/// One own operation as a checkpoint entry: its payload, author sequence and device.
export function entryOf(update) {
  const yappers = update?.yappers ?? {};
  const entry = { p: update.payload };
  const sequence = numberOrNull(yappers.sequence);
  if (sequence !== null) entry.s = sequence;
  if (typeof yappers.sender?.device === "string" && yappers.sender.device) entry.d = yappers.sender.device;
  return entry;
}

/// Splits `entries` into checkpoint payloads of at most `limit` bytes of JSON each. An entry
/// that alone is too large is left out (an app's own update is never that large).
export function parts(entries, limit = PART_BYTES) {
  const out = [];
  let current = [];
  let size = 0;
  const overhead = JSON.stringify({ [CHECKPOINT_KEY]: [] }).length;
  for (const entry of entries) {
    const bytes = new TextEncoder().encode(JSON.stringify(entry)).length + 1;
    if (overhead + bytes > limit) continue;
    if (current.length > 0 && overhead + size + bytes > limit) {
      out.push({ [CHECKPOINT_KEY]: current });
      current = [];
      size = 0;
    }
    current.push(entry);
    size += bytes;
  }
  if (current.length > 0 || out.length === 0) out.push({ [CHECKPOINT_KEY]: current });
  return out;
}

/// The checkpointer one page runs. `compact(own)` gets this account's own operations so far
/// (the updates this page saw from its own address, newest last, each with `entry`) and returns
/// the entries the current state still needs; it may also return entries it makes up (`{ p }`),
/// which take the checkpoint's own sequence.
///
/// `listen(handler)` wraps the app's update handler: every checkpoint part reaches it as the
/// operations it carries. `watch()` sends a checkpoint when the host says the share is nearly
/// full (`webxdc.yappers.storage`, `onStorageChange`), once the page has replayed the whole log.
export function createCheckpointer(host, compact) {
  const own = [];
  const ownKeys = new Set();
  let caughtUp = false;
  let wanted = false;
  let sent = false;

  function remember(update, index) {
    const yappers = update.yappers ?? {};
    const key = `${yappers.sender?.device ?? ""}|${yappers.sequence ?? ""}|${index}|${
      yappers.sequence === undefined ? JSON.stringify(update.payload) : ""
    }`;
    if (ownKeys.has(key)) return;
    ownKeys.add(key);
    own.push({ update, entry: entryOf(update) });
  }

  function send() {
    const yappers = host?.yappers;
    if (!yappers || typeof yappers.sendCheckpoint !== "function" || !caughtUp || sent) return false;
    if (yappers.canWrite === false) return false;
    const entries = compact(own.slice());
    const [first, ...rest] = parts(entries);
    yappers.sendCheckpoint(first, "");
    for (const part of rest) host.sendUpdate(part, "");
    sent = true;
    return true;
  }

  function onStorage(state) {
    if (state === "nearly_full" || state === "full") {
      wanted = true;
      send();
    } else {
      // The share is open again (a checkpoint landed): a later fill sends another.
      wanted = false;
      sent = false;
    }
  }

  return {
    own,
    send,
    listen(handler) {
      return (update) => {
        const serial = numberOrNull(update?.serial) ?? numberOrNull(update?.info?.serial);
        const max = numberOrNull(update?.max_serial) ?? numberOrNull(update?.info?.max_serial);
        const mine = Boolean(host?.selfAddr) && senderOf(update) === host.selfAddr;
        const updates = expand(update);
        updates.forEach((one, index) => {
          if (mine) remember(one, isCheckpoint(update.payload) ? index : 0);
          handler(one);
        });
        if (serial !== null && max !== null && serial >= max) {
          caughtUp = true;
          if (wanted) send();
        }
      };
    },
    watch() {
      const yappers = host?.yappers;
      if (!yappers || typeof yappers.sendCheckpoint !== "function") return false;
      if (typeof yappers.onStorageChange === "function") yappers.onStorageChange(onStorage);
      if (yappers.storage) onStorage(yappers.storage);
      return true;
    },
  };
}

/// The newest of `own` per key (`keyOf(update)`, null to skip) and author device, by author
/// sequence: the operations a "newest wins" state still needs.
export function newestPerKey(own, keyOf) {
  const best = new Map();
  for (const item of own) {
    const key = keyOf(item.update);
    if (key === null || key === undefined) continue;
    const slot = `${key}\u0000${item.entry.d ?? ""}`;
    const held = best.get(slot);
    if (!held || (item.entry.s ?? 0) >= (held.entry.s ?? 0)) best.set(slot, item);
  }
  const kept = new Set(best.values());
  return own.filter((item) => kept.has(item)).map((item) => item.entry);
}
