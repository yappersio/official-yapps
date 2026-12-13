// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Watch together: a shared HTTPS video or a matching local file. The room
// shares the source descriptor and timestamped transport controls.
//
// - Durable state rides updates: `{ media, playing, position, rate, at }`,
//   `at` being the sender's clock. It is sent on load, play, pause, seek and
//   rate only. A late joiner starts from the newest one.
// - Realtime is the fast path: the same control the moment it happens, a
//   position beat once a second from whoever acted last, and ping/pong frames
//   that estimate each peer's clock offset. `at` is never trusted alone.
// - A follower corrects drift over 0.3 s with a small rate change and seeks
//   only past 1.5 s.
//
// The clock and the player are passed in, so the tests drive the engine with
// a fake clock, fake players and a fake network.

import { linkMedia } from "./links.js";
import { newestPerKey } from "./checkpoint.js";
export const VERSION = 1;
export const BEAT_MS = 1_000;
export const PING_MS = 5_000;
export const DRIFT_S = 0.3;
export const SEEK_S = 1.5;
export const NUDGE = 0.05;
export const MIN_RATE = 0.25;
export const MAX_RATE = 4;

const MAX_TEXT = 200;
const MAX_SAMPLES = 8;

function finite(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function text(value, max = MAX_TEXT) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

/// A shared link or the name, size and SHA-256 fingerprint of a local file.
export function cleanMedia(media) {
  if (!media || typeof media !== "object") return null;
  if ("url" in media) return linkMedia(media.url);
  const hash = text(media.hash, 64).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  const bytes = Number.isSafeInteger(media.bytes) && media.bytes >= 0 ? media.bytes : 0;
  return { name: text(media.name), bytes, hash };
}

/// The few characters people compare to see they hold the same file.
export function shortHash(media) {
  return media?.hash ? media.hash.slice(0, 8) : "";
}

export function sameMedia(left, right) {
  if (left?.url || right?.url) return left?.url === right?.url;
  return Boolean(left && right && left.hash === right.hash && left.bytes === right.bytes);
}

/// A control as both carriers hold it, or null when it is not one. `by` is
/// the update's verified sender, or the realtime frame's claimed one (a
/// realtime frame carries no verified sender). `dev` names the sending device
/// for its clock offset only.
export function cleanControl(payload, by) {
  if (!payload || typeof payload !== "object" || payload.v !== VERSION) return null;
  if (typeof by !== "string" || !by || by.length > 128) return null;
  if (!finite(payload.position) || !finite(payload.at) || payload.position < 0) return null;
  const media = cleanMedia(payload.media);
  if (!media || (media.url && payload.position > 604800)) return null;
  const rate = finite(payload.rate) ? Math.min(MAX_RATE, Math.max(MIN_RATE, payload.rate)) : 1;
  return {
    media,
    playing: payload.playing === true,
    position: payload.position,
    rate,
    at: payload.at,
    by,
    dev: text(payload.dev, 64),
  };
}

/// Clock offsets to each peer from ping/pong round trips: `peer clock =
/// local clock + offset`, taken from the sample with the shortest round trip,
/// the standard NTP-style estimate.
export class ClockOffsets {
  constructor() {
    this.samples = new Map();
  }

  /// One round trip: sent at `t0` and back at `t3` on the local clock, the
  /// peer's clock reading `t1` in between.
  sample(peer, t0, t1, t3) {
    if (!finite(t0) || !finite(t1) || !finite(t3) || t3 < t0) return;
    const list = this.samples.get(peer) ?? [];
    list.push({ rtt: t3 - t0, offset: t1 - (t0 + t3) / 2 });
    list.sort((a, b) => a.rtt - b.rtt);
    this.samples.set(peer, list.slice(0, MAX_SAMPLES));
  }

  /// The best estimate for `peer`, 0 when none yet.
  offset(peer) {
    return this.samples.get(peer)?.[0]?.offset ?? 0;
  }

  known(peer) {
    return this.samples.has(peer);
  }
}

/// Where `control` puts the media at `localNow`, given the sender's clock
/// offset.
export function positionAt(control, localNow, offset = 0) {
  if (!control) return 0;
  if (!control.playing) return control.position;
  const senderNow = localNow + offset;
  return Math.max(0, control.position + (control.rate * (senderNow - control.at)) / 1000);
}

/// What a follower does to its player: seek past `SEEK_S`, nudge the rate past
/// `DRIFT_S`, else play at the shared rate. Returns the action taken.
export function correction(control, player, localNow, offset = 0) {
  const target = positionAt(control, localNow, offset);
  const drift = target - player.currentTime;
  if (!control.playing) {
    return Math.abs(drift) > 0.05 ? { seek: target, rate: control.rate } : { rate: control.rate };
  }
  if (Math.abs(drift) > SEEK_S) return { seek: target, rate: control.rate };
  if (Math.abs(drift) > DRIFT_S) {
    return { rate: control.rate * (1 + Math.sign(drift) * NUDGE) };
  }
  return { rate: control.rate };
}

function randomDevice() {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function encode(frame) {
  return encoder.encode(JSON.stringify(frame));
}

function decode(bytes) {
  try {
    const frame = JSON.parse(decoder.decode(bytes));
    return frame && typeof frame === "object" ? frame : null;
  } catch (_) {
    return null;
  }
}

/// One device's sync. `host` is `{ addr, now(), sendUpdate(payload) }`;
/// `player` is `{ currentTime, paused, playbackRate, play(), pause(), seek(t) }`;
/// `channel` is the realtime channel, or null while there is none.
export class WatchSync {
  constructor({ addr, device, now, sendUpdate, player, links, onSource = () => {}, onChange = () => {} }) {
    this.addr = addr;
    // One account's devices share `addr`; `device` tells this one apart.
    this.device = device || randomDevice();
    this.now = now;
    this.sendUpdate = sendUpdate;
    this.player = player;
    this.links = links;
    this.onSource = onSource;
    this.onChange = onChange;
    this.control = null;
    this.controlLocalAt = -Infinity;
    this.media = null;
    this.channel = null;
    this.live = false;
    this.liveOff = false;
    this.clocks = new ClockOffsets();
    this.pings = new Map();
    this.pingId = 0;
    this.lastBeat = -Infinity;
    this.lastPing = -Infinity;
  }

  /// The realtime channel joined; `channel.joined` settling says if it is live.
  attach(channel) {
    this.channel = channel;
    channel.setListener((bytes) => this.frame(bytes));
    Promise.resolve(channel.joined).then(
      () => {
        this.live = true;
        this.ping();
        this.onChange();
      },
      () => {
        this.channel = null;
        this.liveOff = true;
        this.onChange();
      },
    );
  }

  /// A link, a local file or the bundled clip.
  load(media) {
    const source = cleanMedia(media);
    if (!source) return;
    this.media = source;
    this.act({ playing: false, position: 0, rate: 1 }, true);
  }

  /// Whether the shared media is a different file from the one loaded here.
  mismatch() {
    return Boolean(this.media && this.control?.media && !sameMedia(this.media, this.control.media));
  }

  get currentTime() {
    if (!this.media?.url) return this.player.currentTime;
    if (this.control && !this.control.playing) return this.control.position;
    return this.links?.currentTime ?? 0;
  }

  play() {
    this.act({ playing: true, position: this.links?.state?.phase === "ended" ? 0 : this.currentTime });
  }

  pause() {
    this.act({ playing: false, position: this.currentTime });
  }

  seek(position) {
    this.act({ playing: this.control?.playing ?? false, position: Math.max(0, position) });
  }

  setRate(rate) {
    this.act({ playing: this.control?.playing ?? false, position: this.currentTime, rate });
  }

  // A local control: applied here, sent at once on realtime and kept as the
  // durable state in an update.
  act(change, withMedia = false) {
    const payload = {
      v: VERSION,
      media: withMedia || !this.control?.media ? this.media : this.control.media,
      playing: change.playing,
      position: change.position,
      rate: change.rate ?? this.control?.rate ?? 1,
      at: this.now(),
      dev: this.device,
    };
    const control = cleanControl(payload, this.addr);
    if (!control) return;
    if (!this.adopt(control, 0)) return;
    this.broadcast({ t: "ctl", ...payload });
    this.lastBeat = this.now();
    try {
      this.sendUpdate(payload);
    } catch (_) {}
    this.apply();
  }

  // Takes `control` when it is newer than the one held, on the local
  // timeline (its `at` corrected by the sender's clock offset).
  adopt(control, offset) {
    const localAt = control.at - offset;
    if (localAt < this.controlLocalAt) return false;
    if (localAt === this.controlLocalAt && this.control && control.by < this.control.by) {
      return false;
    }
    const changed = !sameMedia(control.media, this.control?.media);
    this.control = control;
    this.controlLocalAt = localAt;
    if (control.media.url && (changed || (this.media?.url && this.links?.url !== control.media.url))) {
      this.media = control.media;
      this.onSource(control.media);
      this.links?.open(control.media.url);
    } else if (changed && this.links?.url) {
      this.links.close();
      if (this.media?.url) this.media = null;
    }
    return true;
  }

  /// An update from the host's listener: the durable path.
  update(update) {
    const by = update?.yappers?.sender?.addr;
    const control = cleanControl(update?.payload, by);
    if (!control || control.dev === this.device) return;
    if (this.adopt(control, this.clocks.offset(control.dev))) {
      this.apply();
      this.onChange();
    }
  }

  /// A realtime frame: a control or beat, or a clock ping/pong.
  frame(bytes) {
    const frame = decode(bytes);
    if (!frame) return;
    const from = text(frame.from, 128);
    const dev = text(frame.dev, 64);
    if (!from || !dev || dev === this.device) return;
    if (frame.t === "ping" && finite(frame.t0)) {
      this.broadcast({ t: "pong", to: dev, id: frame.id, t0: frame.t0, t1: this.now() });
      return;
    }
    if (frame.t === "pong") {
      if (frame.to !== this.device) return;
      const sent = this.pings.get(frame.id);
      if (sent === undefined || sent !== frame.t0) return;
      this.clocks.sample(dev, frame.t0, frame.t1, this.now());
      // The held control was placed before this device's offset was known.
      if (this.control?.dev === dev) {
        this.controlLocalAt = this.control.at - this.clocks.offset(dev);
      }
      return;
    }
    if (frame.t === "ctl" || frame.t === "beat") {
      const control = cleanControl(frame, from);
      // Realtime frames have no verified sender. Never let one select a
      // network address or replace a link with an unrelated source.
      if ((control?.media.url || this.control?.media.url) &&
          !sameMedia(control?.media, this.control?.media)) return;
      if (control && this.adopt(control, this.clocks.offset(dev))) {
        this.apply();
        this.onChange();
      }
    }
  }

  send(frame) {
    if (!this.channel || !this.live) return;
    try {
      this.channel.send(encode(frame));
    } catch (_) {}
  }

  broadcast(frame) {
    this.send({ ...frame, from: this.addr, dev: this.device });
  }

  ping() {
    this.pingId += 1;
    const t0 = this.now();
    this.pings.set(this.pingId, t0);
    if (this.pings.size > 16) this.pings.delete(this.pings.keys().next().value);
    this.lastPing = t0;
    this.broadcast({ t: "ping", id: this.pingId, t0 });
  }

  /// Called a few times a second: the leader's beat, the pings, and the
  /// player's correction.
  tick() {
    const now = this.now();
    if (this.live && now - this.lastPing >= PING_MS) this.ping();
    const leading = this.control?.dev === this.device;
    if (leading && this.control.playing && now - this.lastBeat >= BEAT_MS) {
      this.lastBeat = now;
      this.broadcast({
        t: "beat",
        v: VERSION,
        media: this.control.media,
        playing: true,
        position: positionAt(this.control, now, 0),
        rate: this.control.rate,
        at: now,
      });
    }
    this.apply();
  }

  // Moves the player toward the shared state.
  apply() {
    if (!this.control || !this.media || this.mismatch()) return;
    const offset = this.control.dev === this.device ? 0 : this.clocks.offset(this.control.dev);
    if (this.media.url) {
      this.links?.follow(this.control, positionAt(this.control, this.now(), offset));
      return;
    }
    const action = correction(this.control, this.player, this.now(), offset);
    if (action.seek !== undefined) this.player.seek(action.seek);
    this.player.playbackRate = action.rate;
    if (this.control.playing && this.player.paused) this.player.play();
    if (!this.control.playing && !this.player.paused) this.player.pause();
  }
}

// Checkpoints (`checkpoint.js`) --------------------------------------------------------

/// What this account's checkpoint carries: each device's newest durable state, the only one a
/// late joiner starts from.
export function checkpointEntries(own) {
  return newestPerKey(own, ({ payload }) =>
    payload?.v === VERSION && typeof payload.playing === "boolean" ? "control" : null,
  );
}
