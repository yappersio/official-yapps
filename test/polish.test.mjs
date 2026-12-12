// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import test from "node:test";
import { loadApp } from "./dom.mjs";
import { FakePeer } from "./host.mjs";

for (const app of ["whiteboard", "guess", "watch-together", "tictactoe"]) {
  test(`${app} explains why realtime was refused`, async () => {
    for (const [reason, message] of [
      ["busy", /call is in progress/],
      ["full", /session is full/],
      ["unavailable", /Check your connection/],
    ]) {
      const peer = new FakePeer("ada", "Ada");
      peer.joinRealtimeChannel = () => ({
        setListener() {},
        joined: Promise.reject(Object.assign(new Error(), { name: "RealtimeRefused", reason })),
      });
      const page = await loadApp(`../yapps/${app}/app.js`, peer);
      try {
        await Promise.resolve();
        page.flushFrames();
        const id = app === "tictactoe" ? "presence" : "status";
        assert.match(page.document.getElementById(id).textContent, message);
      } finally {
        page.restore();
      }
    }
  });
}

test("keyboard strokes use the selected pen and the pointer stroke format", async () => {
  const peer = new FakePeer("ada", "Ada");
  const page = await loadApp("../yapps/whiteboard/app.js", peer);
  try {
    const canvas = page.document.getElementById("board").children[0];
    page.document.getElementById("colours").children[2].emit("click");
    for (const key of [" ", "ArrowRight", " "]) canvas.emit("keydown", { key, preventDefault() {} });
    page.document.getElementById("tools").children[2].emit("click"); // Flush and undo.
    assert.equal(peer.sent[0].kind, "strokes");
    assert.equal(peer.sent[0].strokes[0].c, 2);
    assert.deepEqual(peer.sent[0].strokes[0].p, [500, 500, 510, 500]);
    assert.equal(peer.sent[1].kind, "undo");
  } finally {
    page.restore();
  }
});

test("a read-only viewer sees peer files before picking, and compares without sending controls", async () => {
  const peer = new FakePeer("ada", "Ada", { canWrite: false });
  const page = await loadApp("../yapps/watch-together/app.js", peer);
  const el = (id) => page.document.getElementById(id);
  try {
    const video = el("video");
    video.pause = () => { video.paused = true; };
    video.readyState = 1;
    video.duration = 5;
    const report = (by, at, name, hash, bytes) => peer.receive({
      v: 1, media: { name, bytes, hash }, playing: false, position: 0, rate: 1, at, dev: by,
    }, { addr: by });
    report("deniz", 3, "film.mp4", "a".repeat(64), 2048);
    report("deniz", 1, "old.mp4", "b".repeat(64), 100);
    page.flushFrames();
    assert.match(el("status").textContent, /film.mp4 · 2 KB/);
    assert.doesNotMatch(el("shared").textContent, /old.mp4/);
    el("clip").emit("click");
    assert.match(el("status").textContent, /Loading file/);
    video.emit("loadedmetadata");
    assert.match(el("shared").textContent, /deniz.*Different file/);
    assert.equal(el("play").disabled, true);
    assert.equal(el("share").hidden, true);
    report("emre", 4, "sample.wav", "86063b06ddcc1ebdd872952dc91666884d85f2a2609515bd9b27a8e9d063e188", 80044);
    assert.match(el("shared").textContent, /emre.*Match/);
    assert.match(el("status").textContent, /read only/);
    assert.deepEqual(peer.sent, []);
  } finally {
    page.restore();
  }
});
