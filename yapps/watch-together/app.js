// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Watch together: everyone picks the same local file (or plays the bundled
// clip); play, pause, seek and speed are shared. The sync engine is
// `logic.js`; this file is the page, the media element and the host wiring.

import { shortHash, WatchSync } from "./logic.js";

const COPY = {
  en: {
    title: "Watch together",
    subtitle: "Everyone picks the same file. Play, pause and seek are shared.",
    pick: "Pick a video or audio file",
    clip: "Play the sample clip",
    clipName: "Sample clip",
    none: "No file yet. Pick the same file everyone else has.",
    media: (name, size, hash) => `${name} · ${size} · ${hash}`,
    shared: (name, hash) => `The others play ${name} (${hash}).`,
    mismatch: "Your file is not the same as the one being played. Pick the same file.",
    play: "Play",
    pause: "Pause",
    back: "Back 10 s",
    forward: "Forward 10 s",
    seek: "Position",
    rate: "Speed",
    live: "Live sync is on.",
    liveOff: "Live sync is off: changes arrive more slowly.",
    joining: "Connecting live sync…",
    following: "Following someone else's controls.",
    readOnly: "This chat is read only here: you can watch, not control.",
    pickFailed: "That file could not be opened.",
    preview: "Preview — open this app in Yappers to watch with others.",
  },
  tr: {
    title: "Birlikte izle",
    subtitle: "Herkes aynı dosyayı seçer. Oynat, duraklat ve sar herkes için ortaktır.",
    pick: "Bir video ya da ses dosyası seç",
    clip: "Örnek klibi oynat",
    clipName: "Örnek klip",
    none: "Henüz dosya yok. Diğerlerinin elindeki dosyanın aynısını seç.",
    media: (name, size, hash) => `${name} · ${size} · ${hash}`,
    shared: (name, hash) => `Diğerleri ${name} (${hash}) oynatıyor.`,
    mismatch: "Senin dosyan oynatılanla aynı değil. Aynı dosyayı seç.",
    play: "Oynat",
    pause: "Duraklat",
    back: "10 sn geri",
    forward: "10 sn ileri",
    seek: "Konum",
    rate: "Hız",
    live: "Canlı eşitleme açık.",
    liveOff: "Canlı eşitleme kapalı: değişiklikler daha yavaş gelir.",
    joining: "Canlı eşitleme bağlanıyor…",
    following: "Başka birinin kontrollerini izliyorsun.",
    readOnly: "Bu sohbet burada salt okunur: izleyebilirsin, yönetemezsin.",
    pickFailed: "Bu dosya açılamadı.",
    preview: "Önizleme — başkalarıyla izlemek için bu uygulamayı Yappers'ta aç.",
  },
};

const locale = (navigator.language || "en").toLowerCase().startsWith("tr") ? "tr" : "en";
const text = COPY[locale];
const live = Boolean(window.webxdc);
const host = window.webxdc ?? previewHost();
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;

document.documentElement.lang = locale;
document.title = text.title;

const $ = (id) => document.getElementById(id);
const video = $("video");
const nodes = {
  title: $("title"),
  subtitle: $("subtitle"),
  preview: $("preview"),
  pick: $("pick"),
  clip: $("clip"),
  media: $("media"),
  shared: $("shared"),
  mismatch: $("mismatch"),
  play: $("play"),
  back: $("back"),
  forward: $("forward"),
  seek: $("seek"),
  seekLabel: $("seek-label"),
  rate: $("rate"),
  rateLabel: $("rate-label"),
  sync: $("sync"),
  status: $("status"),
};

nodes.title.textContent = text.title;
nodes.subtitle.textContent = text.subtitle;
nodes.preview.textContent = text.preview;
nodes.preview.hidden = live;
nodes.pick.textContent = text.pick;
nodes.clip.textContent = text.clip;
nodes.back.textContent = text.back;
nodes.forward.textContent = text.forward;
nodes.seekLabel.textContent = text.seek;
nodes.rateLabel.textContent = text.rate;

// The media element as the engine sees it.
const player = {
  get currentTime() {
    return video.currentTime || 0;
  },
  get paused() {
    return video.paused;
  },
  get playbackRate() {
    return video.playbackRate;
  },
  set playbackRate(rate) {
    if (Math.abs(video.playbackRate - rate) > 0.001) video.playbackRate = rate;
  },
  play() {
    video.play().catch(() => {});
  },
  pause() {
    video.pause();
  },
  seek(position) {
    video.currentTime = position;
  },
};

const sync = new WatchSync({
  addr: host.selfAddr || "local",
  now: () => Date.now(),
  sendUpdate: (payload) => {
    if (canWrite) host.sendUpdate(payload, "");
  },
  player,
  onChange: render,
});

let objectUrl = null;

function formatSize(bytes) {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

async function sha256(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// A film can be gigabytes: reading it whole to hash it would hold it all in memory. Past
// `WHOLE_HASH_BYTES` the fingerprint is the SHA-256 of its size and three 4 MB samples (start,
// middle, end), read with `slice`, so two people holding the same file still see the same
// short hash.
const WHOLE_HASH_BYTES = 64 * 1024 * 1024;
const SAMPLE_BYTES = 4 * 1024 * 1024;

async function fingerprint(blob) {
  if (blob.size <= WHOLE_HASH_BYTES) return sha256(await blob.arrayBuffer());
  const middle = Math.floor(blob.size / 2 - SAMPLE_BYTES / 2);
  const parts = [
    new TextEncoder().encode(String(blob.size)),
    blob.slice(0, SAMPLE_BYTES),
    blob.slice(middle, middle + SAMPLE_BYTES),
    blob.slice(blob.size - SAMPLE_BYTES),
  ];
  return sha256(await new Blob(parts).arrayBuffer());
}

async function open(blob, name) {
  const media = { name, bytes: blob.size, hash: await fingerprint(blob) };
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(blob);
  video.src = objectUrl;
  if (canWrite) sync.load(media);
  else sync.media = media;
  render();
}

nodes.pick.addEventListener("click", async () => {
  try {
    const picker = host.importFiles;
    if (typeof picker !== "function") return;
    const [file] = await picker.call(host, {
      mimeTypes: ["video/*", "audio/*"],
      extensions: [".mp4", ".webm", ".mov", ".m4v", ".mp3", ".m4a", ".ogg", ".wav"],
    });
    if (file) await open(file, file.name);
  } catch (_) {
    nodes.status.textContent = text.pickFailed;
  }
});

nodes.clip.addEventListener("click", async () => {
  try {
    const response = await fetch("clip.wav");
    await open(await response.blob(), text.clipName);
  } catch (_) {
    nodes.status.textContent = text.pickFailed;
  }
});

nodes.play.addEventListener("click", () => {
  if (!canWrite) return;
  if (sync.control?.playing) sync.pause();
  else sync.play();
  render();
});
nodes.back.addEventListener("click", () => canWrite && sync.seek(player.currentTime - 10));
nodes.forward.addEventListener("click", () => canWrite && sync.seek(player.currentTime + 10));
nodes.seek.addEventListener("change", () => {
  if (canWrite) sync.seek(Number(nodes.seek.value));
});
nodes.rate.addEventListener("change", () => {
  if (canWrite) sync.setRate(Number(nodes.rate.value));
});

function render() {
  const control = sync.control;
  nodes.media.textContent = sync.media
    ? text.media(sync.media.name, formatSize(sync.media.bytes), shortHash(sync.media))
    : text.none;
  const sharedMedia = control?.media;
  nodes.shared.hidden = !sharedMedia || !sync.media || !sync.mismatch();
  if (sharedMedia) nodes.shared.textContent = text.shared(sharedMedia.name, shortHash(sharedMedia));
  nodes.mismatch.hidden = !sync.mismatch();
  nodes.mismatch.textContent = text.mismatch;
  const ready = Boolean(sync.media) && !sync.mismatch();
  for (const button of [nodes.play, nodes.back, nodes.forward, nodes.seek, nodes.rate]) {
    button.disabled = !ready || !canWrite;
  }
  nodes.play.textContent = control?.playing ? text.pause : text.play;
  if (control) nodes.rate.value = String(control.rate);
  nodes.sync.textContent = !live
    ? ""
    : sync.live
      ? text.live
      : sync.liveOff
        ? text.liveOff
        : text.joining;
  if (!canWrite) {
    nodes.status.textContent = text.readOnly;
  } else if (control && control.dev !== sync.device && control.playing) {
    nodes.status.textContent = text.following;
  } else {
    nodes.status.textContent = "";
  }
}

video.addEventListener("loadedmetadata", () => {
  nodes.seek.max = String(Math.floor(video.duration || 0));
  sync.apply();
});
video.addEventListener("timeupdate", () => {
  nodes.seek.value = String(Math.floor(video.currentTime));
});
video.addEventListener("ended", () => {
  if (canWrite && sync.control?.dev === sync.device) sync.pause();
});

host.setUpdateListener((update) => sync.update(update));
if (live && typeof host.joinRealtimeChannel === "function") {
  try {
    sync.attach(host.joinRealtimeChannel());
  } catch (_) {
    sync.liveOff = true;
  }
} else if (live) {
  sync.liveOff = true;
}
setInterval(() => sync.tick(), 250);
render();

function previewHost() {
  return {
    selfAddr: "preview-you",
    selfName: "",
    yappers: { api: 1, context: "dm", canWrite: true },
    sendUpdate() {},
    setUpdateListener() {
      return Promise.resolve();
    },
  };
}
