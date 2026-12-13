// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fingerprint } from "../yapps/watch-together/fingerprint.js";

import {
  ClockOffsets,
  WatchSync,
  correction,
  positionAt,
  shortHash,
} from "../yapps/watch-together/logic.js";
import { FakeClock, Network, RealtimeHub } from "./host.mjs";

const FILM = { name: "film.mp4", bytes: 31_000_000, hash: "a".repeat(64) };
const OTHER = { name: "film.mp4", bytes: 31_000_000, hash: "b".repeat(64) };

/// A media element on a clock that may run ahead of or behind the shared
/// test clock (`skewMs`); it plays at its rate and counts its seeks.
class FakePlayer {
  constructor(clock) {
    this.clock = clock;
    this.base = 0;
    this.since = clock.now();
    this.paused = true;
    this.rate = 1;
    this.seeks = 0;
  }

  get currentTime() {
    const elapsed = this.paused ? 0 : (this.rate * (this.clock.now() - this.since)) / 1000;
    return this.base + elapsed;
  }

  settle() {
    this.base = this.currentTime;
    this.since = this.clock.now();
  }

  get playbackRate() {
    return this.rate;
  }

  set playbackRate(rate) {
    this.settle();
    this.rate = rate;
  }

  play() {
    this.settle();
    this.paused = false;
  }

  pause() {
    this.settle();
    this.paused = true;
  }

  seek(position) {
    this.seeks += 1;
    this.base = position;
    this.since = this.clock.now();
  }
}

/// Devices on one network and one realtime hub; each device's clock is the
/// shared one shifted by its skew. Updates reach a device when the test
/// delivers them.
function room({ skews, refuse = false, latencyMs = 60, drop } = {}) {
  const clock = new FakeClock();
  const network = new Network();
  const hub = new RealtimeHub(clock, { latencyMs, refuse, drop });
  const devices = skews.map((skew, index) => {
    const addr = `peer-${index}`;
    const peer = network.peer(addr, addr);
    const player = new FakePlayer(clock);
    const sync = new WatchSync({
      addr,
      device: `dev-${index}`,
      now: () => clock.now() + skew,
      sendUpdate: (payload) => peer.sendUpdate(payload),
      player,
    });
    peer.setUpdateListener((update) => sync.update(update));
    return { peer, player, sync, join: () => sync.attach(hub.join(addr)) };
  });
  return { clock, network, hub, devices };
}

/// Runs every device's tick each 250 ms for `ms`, flushing the promise queue
/// so joins settle.
async function run(clock, devices, ms) {
  for (let step = 0; step < ms; step += 250) {
    await Promise.resolve();
    for (const device of devices) device.sync.tick();
    clock.advance(250);
  }
}

test("positions follow the control on the sender's clock", () => {
  const control = { playing: true, position: 10, rate: 2, at: 1_000 };
  assert.equal(positionAt(control, 2_000, 0), 12);
  assert.equal(positionAt(control, 2_000, -500), 11);
  assert.equal(positionAt({ ...control, playing: false }, 9_000, 0), 10);
  assert.equal(shortHash(FILM), "aaaaaaaa");
});

test("the clock offset comes from the shortest round trip", () => {
  const clocks = new ClockOffsets();
  // The peer runs 5 s ahead; one slow round trip says otherwise.
  clocks.sample("p", 0, 5_400, 600);
  clocks.sample("p", 1_000, 6_050, 1_100);
  assert.equal(clocks.offset("p"), 5_000);
  assert.equal(clocks.offset("unknown"), 0);
});

test("a_late_joiner_lands_within_half_a_second_of_the_others", async () => {
  // The late joiner's clock runs 4 s ahead; its `at` alone would put it 4 s off.
  const { clock, network, devices } = room({ skews: [0, -300, 4_000] });
  const [leader, other, late] = devices;
  leader.join();
  other.join();
  leader.sync.load(FILM);
  other.sync.load(FILM);
  network.deliverAll();
  leader.sync.play();
  network.deliverAll();
  await run(clock, [leader, other], 20_000);

  late.sync.load(FILM);
  network.deliver(late.peer);
  late.join();
  await run(clock, devices, 8_000);
  for (const device of [other, late]) {
    const gap = Math.abs(device.player.currentTime - leader.player.currentTime);
    assert.ok(gap < 0.5, `${device.peer.selfAddr} is ${gap.toFixed(2)} s off`);
  }
  assert.equal(late.player.paused, false);
});

test("drift_under_the_threshold_never_seeks", () => {
  const control = { playing: true, position: 30, rate: 1, at: 0 };
  const player = { currentTime: 30.2 };
  assert.deepEqual(correction(control, player, 0, 0), { rate: 1 });
  player.currentTime = 29.4;
  const nudged = correction(control, player, 0, 0);
  assert.equal(nudged.seek, undefined);
  assert.ok(nudged.rate > 1 && nudged.rate <= 1.05);
  player.currentTime = 28;
  assert.equal(correction(control, player, 0, 0).seek, 30);
});

test("a follower that only drifts is corrected by rate, never by a seek", async () => {
  const { clock, network, devices } = room({ skews: [0, 0] });
  const [leader, follower] = devices;
  for (const device of devices) {
    device.join();
    device.sync.load(FILM);
  }
  network.deliverAll();
  leader.sync.play();
  network.deliverAll();
  await run(clock, devices, 3_000);
  const seeks = follower.player.seeks;
  // The follower's player runs 1 % fast for a minute, whatever rate it is told.
  Object.defineProperty(follower.player, "playbackRate", {
    get: () => follower.player.rate,
    set: (rate) => {
      follower.player.settle();
      follower.player.rate = rate * 1.01;
    },
  });
  await run(clock, devices, 60_000);
  assert.equal(follower.player.seeks, seeks, "drift is corrected without seeking");
  const gap = Math.abs(follower.player.currentTime - leader.player.currentTime);
  assert.ok(gap < 0.5, `drift held to ${gap.toFixed(2)} s`);
});

test("it_still_syncs_with_realtime_refused", async () => {
  const { clock, network, devices } = room({ skews: [0, 0], refuse: true });
  const [leader, follower] = devices;
  for (const device of devices) {
    device.join();
    device.sync.load(FILM);
  }
  await run(clock, devices, 500);
  assert.equal(follower.sync.liveOff, true, "the page says live sync is off");
  network.deliverAll();
  leader.sync.play();
  await run(clock, devices, 2_000);
  network.deliverAll();
  await run(clock, devices, 1_000);
  assert.equal(follower.player.paused, false);
  assert.ok(Math.abs(follower.player.currentTime - leader.player.currentTime) < 0.5);
  leader.sync.seek(120);
  leader.sync.pause();
  network.deliverAll();
  await run(clock, devices, 1_000);
  assert.equal(follower.player.paused, true);
  assert.ok(Math.abs(follower.player.currentTime - 120) < 0.1);
});

test("two_different_files_are_flagged", async () => {
  const { clock, network, devices } = room({ skews: [0, 0] });
  const [first, second] = devices;
  for (const device of devices) device.join();
  first.sync.load(FILM);
  network.deliverAll();
  second.sync.load(OTHER);
  network.deliver(second.peer);
  // The second loaded last: the shared file is now its own, the first is told.
  network.deliverAll();
  await run(clock, devices, 1_000);
  assert.equal(first.sync.mismatch(), true);
  first.sync.load(OTHER);
  network.deliverAll();
  await run(clock, devices, 500);
  assert.equal(first.sync.mismatch(), false);
  assert.equal(second.sync.mismatch(), false);
});

test("hostile frames and updates never throw and never move the player", async () => {
  const { clock, devices } = room({ skews: [0] });
  const [device] = devices;
  device.join();
  device.sync.load(FILM);
  await run(clock, devices, 250);
  const encoder = new TextEncoder();
  for (const bytes of [
    new Uint8Array([0xff, 0x00]),
    encoder.encode("null"),
    encoder.encode(JSON.stringify({ t: "ctl", from: "x", dev: "y", v: 1, position: -5, at: 1 })),
    encoder.encode(JSON.stringify({ t: "pong", from: "x", dev: "y", to: "dev-0", id: 99, t0: 1, t1: 2 })),
    encoder.encode("x".repeat(16_000)),
  ]) {
    device.sync.frame(bytes);
  }
  for (const payload of [null, 3, "x", { v: 1, position: "a" }, { v: 2, position: 1, at: 1 }]) {
    device.sync.update({ payload, yappers: { sender: { addr: "x" } } });
  }
  assert.equal(device.player.paused, true);
  assert.equal(device.player.currentTime, 0);
});

test("streamed fingerprints match 0.0.2 across padding and chunk boundaries", async () => {
  for (const size of [0, 1, 55, 56, 63, 64, 65, 262145]) {
    const bytes = Buffer.alloc(size, 42);
    assert.equal(await fingerprint(new Blob([bytes])), createHash("sha256").update(bytes).digest("hex"));
  }
  const clip = readFileSync(new URL("../yapps/watch-together/clip.wav", import.meta.url));
  const source = readFileSync(new URL("../yapps/watch-together/app.js", import.meta.url), "utf8");
  assert.ok(source.includes(await fingerprint(new Blob([clip]))));
  assert.ok(source.includes(`bytes: ${clip.length}`));
});

test("a multi-gigabyte file reads only three bounded samples from disk", async () => {
  const sample = 4 * 1024 * 1024;
  const size = 5_000_000_001;
  const starts = [0, Math.floor((size - sample) / 2), size - sample];
  const expected = createHash("sha256").update(String(size));
  starts.forEach((_, i) => expected.update(Buffer.alloc(sample, i)));
  let read = 0;
  const actual = await fingerprint({
    size,
    slice(start, end) {
      const index = starts.findIndex((offset) => start >= offset && end <= offset + sample);
      assert.ok(index >= 0 && end - start <= 256 * 1024);
      read += end - start;
      return new Blob([Buffer.alloc(end - start, index)]);
    },
  });
  assert.equal(read, 3 * sample);
  assert.equal(actual, expected.digest("hex"));
});

test("file selection is a native input and playback owns only a revocable object URL", () => {
  const html = readFileSync(new URL("../yapps/watch-together/index.html", import.meta.url), "utf8");
  const js = readFileSync(new URL("../yapps/watch-together/app.js", import.meta.url), "utf8");
  assert.match(html, /<label class="picker">[\s\S]*?<input type="file"[^>]*id="file" \/>/);
  assert.doesNotMatch(js, /\.importFiles\(|fileInput\.click\(|\.arrayBuffer\(|FileReader/);
  assert.match(js, /URL\.createObjectURL\(file\)/);
  assert.match(js, /URL\.revokeObjectURL\(objectUrl\)/);
});
