// MIT License. Copyright (c) 2026 Yappers contributors.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loadApp } from "./dom.mjs";
import { FakePeer } from "./host.mjs";
import { linkMedia, LinkPlayer } from "../yapps/watch-together/links.js";
import { cleanControl, WatchSync } from "../yapps/watch-together/logic.js";

const film = { url: "https://cdn.example.org/film.mp4" };
const clip = { url: "https://clips.twitch.tv/Clip-01" };
const waitForLoad = () => new Promise((resolve) => setTimeout(resolve, 200));

function player() {
  const calls = [];
  let listener, id = 0;
  return {
    calls,
    api: {
      onState(fn) { listener = fn; },
      load(url) { calls.push(["load", url]); return ++id; },
      close() { calls.push(["close"]); },
      play() { calls.push(["play"]); },
      pause() { calls.push(["pause"]); },
      seek(t) { calls.push(["seek", t]); },
      setRate(r) { calls.push(["rate", r]); },
    },
    state(change = {}) {
      listener({ id, phase: "ready", duration: 500, position: 0, rate: 1, seekable: true, adjustable: true, ...change });
    },
  };
}

test("shared links are canonical HTTPS media resources only", () => {
  for (const [input, expected] of [
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&tracking=foo", "https://youtu.be/dQw4w9WgXcQ"],
    ["https://vimeo.com/8274", "https://vimeo.com/8274"],
    ["https://twitch.tv/videos/12", "https://www.twitch.tv/videos/12"],
    ["https://www.twitch.tv/name/clip/Clip-01", clip.url],
    [clip.url, clip.url], [film.url, film.url],
    ["https://media.example.org/a.webm?token=b", "https://media.example.org/a.webm?token=b"],
  ]) assert.deepEqual(linkMedia(input), { url: expected });
  for (const url of ["http://media.example.org/a.mp4", "https://example.org/", "file:///a.mp4",
    "https://www.twitch.tv/live", "https://127.0.0.1/a.mp4", "https://localhost/a.webm",
    "https://x:y@media.example.org/a.mp4", "https://evil.example/watch?v=dQw4w9WgXcQ"]) {
    assert.equal(linkMedia(url), null);
    assert.equal(cleanControl({ v: 1, media: { url }, at: 1, position: 0 }, "other"), null);
  }
});

test("a late joiner loads only the newest durable link, seeks once and follows realtime transport", async () => {
  const video = player();
  let now = 12000;
  const links = new LinkPlayer(video.api, () => sync.apply(), () => now);
  const sync = new WatchSync({ addr: "a", device: "d", now: () => now, sendUpdate: assert.fail, links });
  const control = { v: 1, media: film, playing: true, at: 10000, position: 30, rate: 1.5, dev: "remote" };
  const update = (data) => sync.update({ payload: data, yappers: { sender: { addr: "b" } } });
  const frame = (changes) => sync.frame(new TextEncoder().encode(JSON.stringify({
    ...control, t: "ctl", from: "b", at: now, ...changes,
  })));
  frame({});
  assert.equal(sync.control, null, "an unverified frame cannot choose a URL");
  update({ ...control, media: clip, at: 100 });
  update(control);
  frame({ media: clip });
  await waitForLoad();
  video.state();
  assert.deepEqual(video.calls, [["load", film.url], ["seek", 33], ["rate", 1.5], ["play"]]);
  for (let i = 0; i < 8; i++) { now += 250; sync.tick(); }
  assert.equal(video.calls.length, 4, "a slow provider does not receive a seek loop");
  video.state({ phase: "playing", position: 35.7, rate: 1.5 });
  now += 2000;
  sync.tick();
  assert.equal(video.calls.length, 4, "sub-threshold drift is left alone");
  frame({ playing: false, position: 70 });
  assert.deepEqual(video.calls.slice(-2), [["seek", 70], ["pause"]]);
  now += 1000;
  frame({ position: 70, rate: 1 });
  assert.deepEqual(video.calls.slice(-2), [["rate", 1], ["play"]]);
  links.close();
});

test("the link form shares transport through the host and rejects non-video URLs locally", async () => {
  const peer = new FakePeer("a", "Ada");
  const video = player();
  peer.yappers.linkVideo = video.api;
  const page = await loadApp("../yapps/watch-together/app.js", peer);
  const el = (key) => page.document.getElementById(key);
  try {
    el("video").pause = () => {};
    const submit = (value) => {
      el("link").value = value;
      el("links").emit("submit", { preventDefault() {} });
    };
    submit("https://example.com");
    assert.equal(peer.sent.length, 0);
    assert.equal(el("link-error").hidden, false);
    submit(film.url);
    await waitForLoad();
    video.state();
    assert.deepEqual(peer.sent[0].media, film);
    assert.equal(el("video").hidden, true);
    el("seek").value = "60";
    el("seek").emit("change");
    el("play").emit("click");
    assert.equal(peer.sent.at(-1).position, 60);
    assert.equal(peer.sent.at(-1).playing, true);
    assert.equal(typeof peer.sent.at(-1).at, "number");
    video.state({ phase: "playing", position: 62 });
    el("play").emit("click");
    assert.equal(peer.sent.at(-1).playing, false);
    el("clip").emit("click");
    assert.deepEqual(video.calls.at(-1), ["close"]);
    assert.equal(el("video").src, "clip.wav");
  } finally { page.restore(); }
});

test("the manifest opts in and the link comes before local selection", () => {
  const source = (file) => readFileSync(new URL("../yapps/watch-together/" + file, import.meta.url), "utf8");
  assert.match(source("manifest.toml"), /\[yappers\]\s+link_video = true/);
  assert.ok(source("index.html").indexOf('id="link"') < source("index.html").indexOf('id="file"'));
});
