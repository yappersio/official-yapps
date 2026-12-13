// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Watch together: everyone picks the same local file (or plays the bundled
// clip); play, pause, seek and speed are shared. The sync engine is
// `logic.js`; this file is the page, the media element and the host wiring.

import { fingerprint } from "./fingerprint.js";
import { cleanControl, sameMedia, shortHash, WatchSync } from "./logic.js";
import { checkpointEntries } from "./logic.js";
import { createCheckpointer } from "./checkpoint.js";

const COPY = {
  en: {
    blocked: "Playback blocked. Press Play to retry.",
    failed: "Sync failed. Try again.",
    ended: "Finished",
    playing: "Playing",
    paused: "Paused",
    share: "Switch everyone to my file",
    last: "Last reported files",
    differs: "Different file",
    match: "Match",
    local: "Your file",
    loading: "Loading file…",
    unavailable: "Check your connection and reopen the chat.",
    full: "The live session is full.",
    busy: "A call is in progress.",
    title: "Watch together",
    subtitle: "Everyone chooses the same local video or audio file on their device. Links don’t work here.",
    pick: "Pick a video or audio file",
    clip: "Choose sample clip",
    clipName: "Sample clip",
    none: "No file yet. Pick the same file everyone else has.",
    media: (name, size, hash) => `${name} · ${size} · ${hash}`,
    shared: "Shared file",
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
    blocked: "Oynatma engellendi. Tekrar denemek için Oynat’a bas.",
    failed: "Eşitlenemedi. Tekrar dene.",
    ended: "Bitti",
    playing: "Oynatılıyor",
    paused: "Duraklatıldı",
    share: "Herkesi benim dosyama geçir",
    last: "Son bildirilen dosyalar",
    differs: "Farklı dosya",
    match: "Eşleşiyor",
    local: "Dosyan",
    loading: "Dosya yükleniyor…",
    unavailable: "Bağlantını kontrol edip sohbeti yeniden aç.",
    full: "Canlı oturum dolu.",
    busy: "Bir görüşme sürüyor.",
    title: "Birlikte izle",
    subtitle: "Herkes kendi cihazından aynı yerel video veya ses dosyasını seçer. Bağlantılar burada çalışmaz.",
    pick: "Bir video ya da ses dosyası seç",
    clip: "Örnek klibi seç",
    clipName: "Örnek klip",
    none: "Henüz dosya yok. Diğerlerinin elindeki dosyanın aynısını seç.",
    media: (name, size, hash) => `${name} · ${size} · ${hash}`,
    shared: "Ortak dosya",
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
  de: {
    blocked: "Wiedergabe blockiert. Drücke erneut auf Abspielen.",
    failed: "Abgleich fehlgeschlagen. Versuche es erneut.",
    ended: "Beendet",
    playing: "Wiedergabe läuft",
    paused: "Pausiert",
    share: "Für alle zu meiner Datei wechseln",
    last: "Zuletzt gemeldete Dateien",
    differs: "Andere Datei",
    match: "Identisch",
    local: "Deine Datei",
    loading: "Datei wird geladen…",
    unavailable: "Prüfe die Verbindung und öffne den Chat erneut.",
    full: "Die Live-Sitzung ist voll.",
    busy: "Ein Anruf läuft.",
    title: "Gemeinsam schauen",
    subtitle: "Alle wählen dieselbe lokale Video- oder Audiodatei auf ihrem Gerät. Links funktionieren hier nicht.",
    pick: "Video- oder Audiodatei wählen",
    clip: "Beispielclip wählen",
    clipName: "Beispielclip",
    none: "Noch keine Datei. Wähl dieselbe Datei, die die anderen haben.",
    media: (name, size, hash) => `${name} · ${size} · ${hash}`,
    shared: "Gemeinsame Datei",
    mismatch: "Deine Datei ist nicht die, die gerade läuft. Wähl dieselbe Datei.",
    play: "Abspielen",
    pause: "Pause",
    back: "10 s zurück",
    forward: "10 s vor",
    seek: "Position",
    rate: "Tempo",
    live: "Live-Abgleich ist an.",
    liveOff: "Live-Abgleich ist aus: Änderungen kommen langsamer an.",
    joining: "Live-Abgleich verbindet…",
    following: "Du folgst der Steuerung von jemand anderem.",
    readOnly: "Dieser Chat ist hier schreibgeschützt: Du kannst zuschauen, aber nicht steuern.",
    pickFailed: "Diese Datei konnte nicht geöffnet werden.",
    preview: "Vorschau — öffne diese App in Yappers, um mit anderen zu schauen.",
  },
  es: {
    blocked: "Reproducción bloqueada. Pulsa Reproducir de nuevo.",
    failed: "Error de sincronización. Vuelve a intentarlo.",
    ended: "Finalizado",
    playing: "Reproduciendo",
    paused: "En pausa",
    share: "Cambiar todos a mi archivo",
    last: "Últimos archivos indicados",
    differs: "Archivo distinto",
    match: "Coincide",
    local: "Tu archivo",
    loading: "Cargando archivo…",
    unavailable: "Revisa tu conexión y vuelve a abrir el chat.",
    full: "La sesión en vivo está llena.",
    busy: "Hay una llamada en curso.",
    title: "Ver juntos",
    subtitle: "Cada persona elige el mismo archivo local de video o audio en su dispositivo. Los enlaces no funcionan aquí.",
    pick: "Elige un archivo de video o audio",
    clip: "Elegir clip de ejemplo",
    clipName: "Clip de ejemplo",
    none: "Todavía no hay archivo. Elige el mismo archivo que tienen los demás.",
    media: (name, size, hash) => `${name} · ${size} · ${hash}`,
    shared: "Archivo compartido",
    mismatch: "Tu archivo no es el que se está reproduciendo. Elige el mismo archivo.",
    play: "Reproducir",
    pause: "Pausa",
    back: "10 s atrás",
    forward: "10 s adelante",
    seek: "Posición",
    rate: "Velocidad",
    live: "La sincronización en vivo está activa.",
    liveOff: "La sincronización en vivo está desactivada: los cambios llegan más despacio.",
    joining: "Conectando la sincronización en vivo…",
    following: "Sigues los controles de otra persona.",
    readOnly: "Este chat es de solo lectura aquí: puedes mirar, no controlar.",
    pickFailed: "No se pudo abrir ese archivo.",
    preview: "Vista previa — abre esta app en Yappers para ver con otros.",
  },
  fr: {
    blocked: "Lecture bloquée. Appuie de nouveau sur Lire.",
    failed: "Échec de la synchronisation. Réessaie.",
    ended: "Terminé",
    playing: "Lecture en cours",
    paused: "En pause",
    share: "Passer tout le monde à mon fichier",
    last: "Derniers fichiers signalés",
    differs: "Fichier différent",
    match: "Identique",
    local: "Ton fichier",
    loading: "Chargement du fichier…",
    unavailable: "Vérifie ta connexion et rouvre la discussion.",
    full: "La session en direct est complète.",
    busy: "Un appel est en cours.",
    title: "Regarder ensemble",
    subtitle: "Chacun choisit le même fichier vidéo ou audio sur son appareil. Les liens ne fonctionnent pas ici.",
    pick: "Choisir un fichier vidéo ou audio",
    clip: "Choisir l’extrait fourni",
    clipName: "Extrait d'exemple",
    none: "Pas encore de fichier. Choisis le même fichier que les autres.",
    media: (name, size, hash) => `${name} · ${size} · ${hash}`,
    shared: "Fichier commun",
    mismatch: "Ton fichier n'est pas celui en cours de lecture. Choisis le même fichier.",
    play: "Lire",
    pause: "Pause",
    back: "Reculer de 10 s",
    forward: "Avancer de 10 s",
    seek: "Position",
    rate: "Vitesse",
    live: "La synchro en direct est active.",
    liveOff: "La synchro en direct est coupée : les changements arrivent plus lentement.",
    joining: "Connexion de la synchro en direct…",
    following: "Tu suis les commandes de quelqu'un d'autre.",
    readOnly: "Cette discussion est en lecture seule ici : tu peux regarder, pas piloter.",
    pickFailed: "Ce fichier n'a pas pu être ouvert.",
    preview: "Aperçu — ouvre cette appli dans Yappers pour regarder avec d'autres.",
  },
  "pt-BR": {
    blocked: "Reprodução bloqueada. Pressione Reproduzir novamente.",
    failed: "Falha na sincronização. Tente de novo.",
    ended: "Fim",
    playing: "Reproduzindo",
    paused: "Em pausa",
    share: "Mudar para meu arquivo para todos",
    last: "Últimos arquivos informados",
    differs: "Arquivo diferente",
    match: "Igual",
    local: "Seu arquivo",
    loading: "Carregando arquivo…",
    unavailable: "Verifique sua conexão e reabra a conversa.",
    full: "A sessão ao vivo está lotada.",
    busy: "Há uma chamada em andamento.",
    title: "Assistir juntos",
    subtitle: "Cada pessoa escolhe o mesmo arquivo local de vídeo ou áudio em seu dispositivo. Links não funcionam aqui.",
    pick: "Escolha um arquivo de vídeo ou áudio",
    clip: "Escolher clipe de exemplo",
    clipName: "Clipe de exemplo",
    none: "Ainda não há arquivo. Escolha o mesmo arquivo que os outros têm.",
    media: (name, size, hash) => `${name} · ${size} · ${hash}`,
    shared: "Arquivo compartilhado",
    mismatch: "Seu arquivo não é o que está tocando. Escolha o mesmo arquivo.",
    play: "Reproduzir",
    pause: "Pausar",
    back: "Voltar 10 s",
    forward: "Avançar 10 s",
    seek: "Posição",
    rate: "Velocidade",
    live: "A sincronização ao vivo está ligada.",
    liveOff: "A sincronização ao vivo está desligada: as mudanças chegam mais devagar.",
    joining: "Conectando a sincronização ao vivo…",
    following: "Você está seguindo os controles de outra pessoa.",
    readOnly: "Esta conversa é somente leitura aqui: você pode assistir, não controlar.",
    pickFailed: "Não foi possível abrir esse arquivo.",
    preview: "Prévia — abra este app no Yappers para assistir com outras pessoas.",
  },
};

function pickLocale(language) {
  const tag = String(language || "en").toLowerCase();
  if (tag.startsWith("pt")) return "pt-BR";
  const base = tag.split("-")[0];
  return Object.prototype.hasOwnProperty.call(COPY, base) ? base : "en";
}

const locale = pickLocale(globalThis.navigator?.language);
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
  shared: $("shared"),
  play: $("play"),
  back: $("back"),
  forward: $("forward"),
  seek: $("seek"),
  seekLabel: $("seek-label"),
  rate: $("rate"),
  rateLabel: $("rate-label"),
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
    if (!sync.media || loading || playbackFailed || video.ended) return;
    const source = video.src;
    video.play().catch((error) => {
      if (error.name === "AbortError" || source !== video.src) return;
      playbackFailed = true;
      render();
    });
  },
  pause() {
    video.pause();
  },
  seek(position) {
    if (sync.media && !loading) video.currentTime = Math.min(position, video.duration || position);
  },
};

const sync = new WatchSync({
  addr: host.selfAddr || "local",
  now: () => Date.now(),
  sendUpdate: (payload) => {
    if (!canWrite) return;
    try {
      sendFailed = false;
      host.sendUpdate(payload, "");
    } catch {
      sendFailed = true;
    }
    render();
  },
  player,
  onChange: render,
});

let objectUrl = null;
let pending = null;
let loading = "";
let errorText = "";
let playbackFailed = false;
let sendFailed = false;
let refusal = "";
const reports = new Map();
let reportFrame = null;
const fileInput = $("file");
const share = $("share");
share.textContent = text.share;

function formatSize(bytes) {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function release() {
  clearTimeout(pending?.timeout);
  pending?.worker?.terminate();
  pending = null;
  if (objectUrl) {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
  objectUrl = null;
}

function fail() {
  release();
  sync.media = null;
  loading = "";
  errorText = text.pickFailed;
  render();
}

function ready(job) {
  if (pending !== job || !job.hash || !job.metadata) return;
  clearTimeout(job.timeout);
  pending = null;
  loading = "";
  const { name, bytes, hash } = job;
  sync.media = { name, bytes, hash };
  // Joining a session must not reset it or silently replace another file.
  if (canWrite && !sync.control?.media) sync.load(sync.media);
  else sync.apply();
  render();
}

function checkFile(job, file) {
  const complete = (hash) => {
    if (pending !== job) return;
    job.worker?.terminate();
    if (!hash) return fail();
    job.hash = hash;
    ready(job);
  };
  const fallback = () => {
    job.worker?.terminate();
    if (pending !== job) return;
    fingerprint(file, () => pending !== job).then(complete, () => complete(null));
  };
  try {
    job.worker = new Worker("./fingerprint.js", { type: "module" });
    job.worker.onmessage = ({ data }) => complete(data);
    job.worker.onerror = fallback;
    job.worker.postMessage(file);
  } catch {
    fallback();
  }
}

function open(file) {
  video.pause();
  release();
  sync.media = null;
  errorText = "";
  playbackFailed = false;
  // The bundled clip has a fixed fingerprint. Play it directly from the bundle.
  const job = file ? { name: file.name, bytes: file.size } : {
    name: text.clipName, bytes: 80044,
    hash: "86063b06ddcc1ebdd872952dc91666884d85f2a2609515bd9b27a8e9d063e188",
  };
  pending = job;
  // A webview may never signal a decoder failure or a refused worker.
  job.timeout = setTimeout(() => {
    if (pending === job) fail();
  }, 60_000);
  job.timeout?.unref?.();
  loading = `${text.loading} ${job.name} · ${formatSize(job.bytes)}`;
  render();
  try {
    if (file) objectUrl = URL.createObjectURL(file);
    video.src = objectUrl || "clip.wav";
    if (file) checkFile(job, file);
  } catch {
    fail();
  }
}

// Keep the file browser-backed. A bridge that imports bytes can exhaust
// memory before the picker promise even resolves.
// The visible input receives the native gesture directly. No synchronous bridge round trip.
fileInput.addEventListener("change", () => {
  const [file] = fileInput.files;
  fileInput.value = "";
  if (file) open(file);
});
nodes.clip.addEventListener("click", () => open(null));
share.addEventListener("click", () => {
  if (canWrite && sync.media) sync.load(sync.media);
  render();
});
window.addEventListener?.("pagehide", (event) => {
  if (!event.persisted) release();
});

nodes.play.addEventListener("click", () => {
  if (playbackFailed && sync.control?.playing) {
    playbackFailed = false;
    player.play();
    render();
    return;
  }
  if (!canWrite) return;
  if (video.ended) video.currentTime = 0;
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

function describe(media) {
  return text.media(media.name, formatSize(media.bytes), shortHash(media));
}

function comparison(media) {
  return sync.media ? (sameMedia(sync.media, media) ? text.match : text.differs) : "";
}

function render() {
  const control = sync.control;
  if (!control?.playing) playbackFailed = false;
  const shared = control?.media;
  const mismatch = sync.mismatch();
  if (mismatch && !video.paused) video.pause();
  const peers = [...reports].map(([by, report]) =>
    [by, describe(report.media), comparison(report.media)].filter(Boolean).join(" · "));
  const message = [
    loading || errorText || (sync.media ? `${text.local} · ${describe(sync.media)}` : text.none),
    shared && [text.shared, describe(shared), comparison(shared)].filter(Boolean).join(" · "),
    mismatch && text.mismatch,
    !canWrite && text.readOnly,
    sync.media && !mismatch && (video.ended ? text.ended : playbackFailed ? text.blocked :
      control?.playing ? (control.dev === sync.device ? text.playing : text.following) : text.paused),
    sendFailed && text.failed,
    live && (sync.live ? text.live : sync.liveOff ? text.liveOff : text.joining), refusal,
  ].filter(Boolean).join("\n");
  if (nodes.status.textContent !== message) nodes.status.textContent = message;
  const list = peers.length ? [text.last, ...peers].join("\n") : "";
  if (nodes.shared.textContent !== list) nodes.shared.textContent = list;
  nodes.shared.hidden = !list;
  share.hidden = !mismatch || !canWrite;
  video.hidden = !sync.media && !loading;
  $("controls").hidden = !sync.media || mismatch;
  for (const button of [nodes.play, nodes.back, nodes.forward, nodes.seek, nodes.rate]) {
    button.disabled = !sync.media || mismatch || !canWrite;
  }
  if (sync.media) updateDuration();
  if (playbackFailed && control?.playing && !mismatch) nodes.play.disabled = false;
  nodes.play.textContent = control?.playing && !playbackFailed ? text.pause : text.play;
  if (control) nodes.rate.value = String(control.rate);
}

function updateDuration() {
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  nodes.seek.max = String(Math.floor(duration));
  nodes.seek.disabled = !canWrite || duration <= 0 || sync.mismatch();
}

video.addEventListener("durationchange", updateDuration);
video.addEventListener("error", () => {
  if (video.error && (pending || sync.media)) fail();
});
video.addEventListener("loadedmetadata", () => {
  if (!pending || video.readyState < 1) return;
  updateDuration();
  pending.metadata = true;
  ready(pending);
});
video.addEventListener("timeupdate", () => {
  nodes.seek.value = String(Math.floor(video.currentTime));
});
video.addEventListener("ended", () => {
  if (canWrite && sync.control?.dev === sync.device) sync.pause();
  render();
});

// Yappers checkpoints (`checkpoint.js`): a checkpoint part reaches the handler as the operations
// it carries, and a share that is nearly full sends one.
const checkpoints = createCheckpointer(host, (own) => checkpointEntries(own));
host.setUpdateListener(checkpoints.listen((update) => {
  // Only durable updates carry verified senders. Realtime names are unverified.
  const by = update?.yappers?.sender?.addr;
  const control = cleanControl(update?.payload, by);
  if (control?.media && by !== sync.addr && control.at >= (reports.get(by)?.at ?? -Infinity)) {
    reports.set(by, control);
    if (reports.size > 100) reports.delete(reports.keys().next().value);
    // The sync engine renders when it adopts a control. Coalesce reports
    // from replayed older controls that do not change playback.
    if (!reportFrame) reportFrame = requestAnimationFrame(() => {
      reportFrame = null;
      render();
    });
  }
  sync.update(update);
}));
checkpoints.watch();
if (live && typeof host.joinRealtimeChannel === "function") {
  try {
    const channel = host.joinRealtimeChannel();
    channel.joined?.catch((error) => {
      refusal = error?.reason === "busy" ? text.busy : error?.reason === "full" ? text.full : text.unavailable;
    });
    sync.attach(channel);
  } catch (error) {
    refusal = (error?.reason === "busy" ? text.busy : error?.reason === "full" ? text.full : text.unavailable);
    sync.liveOff = true;
  }
} else if (live) {
  sync.liveOff = true;
}
setInterval(() => sync.tick(), 250)?.unref?.();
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
