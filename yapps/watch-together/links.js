// MIT License. Copyright (c) 2026 Yappers contributors.
// Parse on both receipt and submission. The host independently checks the
// source before it contacts any site. Share provider ids without tracking data.
export function linkMedia(input) {
  if (typeof input !== "string" || !/^https:\/\//i.test(input) ||
      /[\s\\\u0000-\u001f\u007f]/u.test(input) || new TextEncoder().encode(input).length > 2048) return null;
  let url;
  try { url = new URL(input); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/^www\./, "");
  const path = url.pathname;
  const provider = (hostname, pathname) => {
    url.hostname = hostname;
    url.pathname = pathname;
    url.search = "";
    url.hash = "";
    return { url: url.href };
  };
  if (["youtube.com", "m.youtube.com", "youtu.be"].includes(host)) {
    const id = host === "youtu.be" ? path.slice(1).replace(/\/$/, "") :
      path === "/watch" ? url.searchParams.get("v") : /^\/(?:shorts|embed)\/([^/]+)\/?$/.exec(path)?.[1];
    return id && /^[\w-]{11}$/.test(id) ? provider("youtu.be", "/" + id) : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = /^\/(?:channels\/[^/]+\/|video\/)?(\d{1,20})\/?$/.exec(path)?.[1];
    return id ? provider("vimeo.com", "/" + id) : null;
  }
  if (host === "twitch.tv" || host === "clips.twitch.tv") {
    const clip = host === "clips.twitch.tv" ? /^\/([\w-]{1,100})\/?$/.exec(path)
      : /^\/[\w]{1,25}\/clip\/([\w-]{1,100})\/?$/.exec(path);
    if (clip) return provider("clips.twitch.tv", "/" + clip[1]);
    const vod = host === "twitch.tv" && /^\/videos\/(\d{1,20})\/?$/.exec(path);
    return vod ? provider("www.twitch.tv", "/videos/" + vod[1]) : null;
  }
  if (!/\.(mp4|webm)$/i.test(path) || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host) ||
      /\.(?:local|internal|localhost|lan|home|arpa|onion)$/i.test(host)) return null;
  url.hash = "";
  return url.href.length <= 2048 ? { url: url.href } : null;
}

// Playback facts arrive asynchronously. Extrapolate between reports and never
// turn an observation into another shared control. Corrections are local only.
export class LinkPlayer {
  constructor(api, changed, now = Date.now) {
    this.api = api;
    this.changed = changed;
    this.now = now;
    this.id = null;
    this.api?.onState((state) => {
      if (state.id !== this.id) return;
      clearTimeout(this.timeout);
      this.state = state;
      this.at = this.now();
      this.changed(state.phase);
    });
  }

  open(url) {
    this.close();
    this.url = url;
    this.motion = null;
    this.lastMotion = -Infinity;
    this.speed = null;
    this.lastSeek = -Infinity;
    this.lastTarget = null;
    this.state = { phase: "loading", position: 0, duration: 0, rate: 1, seekable: false, adjustable: false };
    if (!this.api) { this.state.phase = "unavailable"; return; }
    // Coalesce a replay before it can open superseded providers.
    const state = this.state;
    this.start = setTimeout(() => {
      if (state !== this.state) return;
      this.id = this.api.load(url);
      this.timeout = setTimeout(() => {
        if (state !== this.state) return;
        this.api.close();
        this.id = null;
        this.state.phase = "unavailable";
        this.changed("unavailable");
      }, 45000);
      this.timeout?.unref?.();
    }, 150);
    this.start?.unref?.();
  }

  close() {
    clearTimeout(this.start);
    clearTimeout(this.timeout);
    if (this.id !== null) this.api.close();
    this.id = null;
    this.url = null;
    this.state = null;
  }

  get currentTime() {
    const state = this.state;
    if (!state) return 0;
    const elapsed = state.phase === "playing" ? (this.now() - this.at) * state.rate / 1000 : 0;
    return Math.max(0, Math.min(state.duration || Infinity, state.position + elapsed));
  }

  follow(control, target) {
    const state = this.state;
    if (!state || !["ready", "paused", "playing", "ended"].includes(state.phase)) return;
    const now = this.now();
    const playing = control.playing;
    const goal = Math.min(state.duration || 604800, target);
    if (state.phase === "ended" && goal >= state.duration - 0.3) {
      this.motion = false;
      this.lastSeek = -Infinity;
      return;
    }
    const drift = Math.abs(goal - this.currentTime);
    // Provider seek granularity is often a keyframe. A delayed acknowledgement
    // must not cause four seeks a second. Explicit paused seeks act immediately.
    if (state.seekable && drift > (playing ? 1.5 : 0.3) &&
        (now - this.lastSeek >= 3000 || (!playing && goal !== this.lastTarget))) {
      this.lastSeek = now;
      this.lastTarget = goal;
      this.api.seek(goal);
    }
    if (state.adjustable && this.speed !== control.rate) {
      this.speed = control.rate;
      if (Math.abs(state.rate - control.rate) > 0.001) this.api.setRate(control.rate);
    }
    // A native control or buffering can change the player independently.
    // Restore the room state after a grace period, never broadcast that echo.
    const diverged = (state.phase === "paused" && playing) || (state.phase === "playing" && !playing);
    if (this.motion !== playing || (diverged && now - this.lastMotion >= 5000)) {
      this.motion = playing;
      this.lastMotion = now;
      if (playing) this.api.play();
      else if (state.phase !== "ready" || goal > 0) this.api.pause();
    }
  }
}
