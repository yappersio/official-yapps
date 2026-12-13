// MIT License. Copyright (c) 2026 Yappers contributors.
//
// A shared link plays in the host. Local files stay browser-backed on each device.

import { LinkPlayer, linkMedia } from "./links.js";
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
    subtitle: "Share a video link or choose the same local file. Everyone in this chat can see the full link.",
    link: "Video link",
    load: "Load for everyone",
    badLink: "Use an HTTPS YouTube, Vimeo, Twitch video or clip link, or a direct .mp4 or .webm link.",
    opening: "Loading video…",
    linkFailed: "Video unavailable. Try again or use a different link.",
    denied: "Video links were declined for this session.",
    clipHint: "Twitch clips start and stop together. Seeking and speed are unavailable.",
    stop: "Stop",
    fileMode: "Local file",
    upgrade: "Use a Yappers version with video link support.",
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
    subtitle: "Bir video bağlantısı paylaş veya aynı yerel dosyayı seç. Bu sohbetteki herkes bağlantının tamamını görebilir.",
    link: "Video bağlantısı",
    load: "Herkes için yükle",
    badLink: "HTTPS ile bir YouTube, Vimeo, Twitch videosu veya klibi ya da doğrudan .mp4 veya .webm bağlantısı kullan.",
    opening: "Video yükleniyor…",
    linkFailed: "Video açılamadı. Tekrar dene veya başka bir bağlantı kullan.",
    denied: "Bu oturumda video bağlantıları reddedildi.",
    clipHint: "Twitch klipleri birlikte başlar ve durur. Sarma ve hız ayarı yok.",
    stop: "Durdur",
    fileMode: "Yerel dosya",
    upgrade: "Video bağlantılarını destekleyen bir Yappers sürümü kullan.",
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
    subtitle: "Teile einen Videolink oder wähle dieselbe lokale Datei. Alle im Chat sehen den vollständigen Link.",
    link: "Videolink",
    load: "Für alle laden",
    badLink: "Verwende einen HTTPS-Link zu YouTube, Vimeo, einem Twitch-Video oder Clip oder direkt zu einer .mp4- oder .webm-Datei.",
    opening: "Video wird geladen…",
    linkFailed: "Video nicht verfügbar. Versuche es erneut oder nutze einen anderen Link.",
    denied: "Videolinks wurden für diese Sitzung abgelehnt.",
    clipHint: "Twitch-Clips starten und stoppen gemeinsam. Spulen und Geschwindigkeit sind nicht verfügbar.",
    stop: "Stopp",
    fileMode: "Lokale Datei",
    upgrade: "Nutze eine Yappers-Version mit Videolinks.",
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
    subtitle: "Comparte un enlace de vídeo o elige el mismo archivo local. Todos en el chat pueden ver el enlace completo.",
    link: "Enlace de vídeo",
    load: "Cargar para todos",
    badLink: "Usa un enlace HTTPS de YouTube, Vimeo, un vídeo o clip de Twitch o un enlace directo a .mp4 o .webm.",
    opening: "Cargando vídeo…",
    linkFailed: "Vídeo no disponible. Vuelve a intentarlo o usa otro enlace.",
    denied: "Se rechazaron los enlaces de vídeo en esta sesión.",
    clipHint: "Los clips de Twitch se inician y detienen juntos. No permiten saltos ni cambios de velocidad.",
    stop: "Detener",
    fileMode: "Archivo local",
    upgrade: "Usa una versión de Yappers compatible con enlaces de vídeo.",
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
    subtitle: "Partage un lien vidéo ou choisis le même fichier local. Tout le monde dans la conversation voit le lien complet.",
    link: "Lien vidéo",
    load: "Charger pour tout le monde",
    badLink: "Utilise un lien HTTPS vers YouTube, Vimeo, une vidéo ou un clip Twitch, ou un lien direct vers un fichier .mp4 ou .webm.",
    opening: "Chargement de la vidéo…",
    linkFailed: "Vidéo indisponible. Réessaie ou utilise un autre lien.",
    denied: "Les liens vidéo ont été refusés pour cette session.",
    clipHint: "Les clips Twitch démarrent et s’arrêtent ensemble. La position et la vitesse ne sont pas réglables.",
    stop: "Arrêter",
    fileMode: "Fichier local",
    upgrade: "Utilise une version de Yappers compatible avec les liens vidéo.",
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
    subtitle: "Compartilhe um link de vídeo ou escolha o mesmo arquivo local. Todos na conversa podem ver o link completo.",
    link: "Link de vídeo",
    load: "Carregar para todos",
    badLink: "Use um link HTTPS do YouTube, Vimeo, de um vídeo ou clipe da Twitch ou um link direto para .mp4 ou .webm.",
    opening: "Carregando vídeo…",
    linkFailed: "Vídeo indisponível. Tente novamente ou use outro link.",
    denied: "Os links de vídeo foram recusados nesta sessão.",
    clipHint: "Os clipes da Twitch começam e param juntos. Não é possível avançar nem mudar a velocidade.",
    stop: "Parar",
    fileMode: "Arquivo local",
    upgrade: "Use uma versão do Yappers com suporte a links de vídeo.",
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

const linkApi = host.yappers?.linkVideo;
const links = new LinkPlayer(linkApi, (phase) => {
  if (phase === "blocked") playbackFailed = true;
  if (phase === "playing") playbackFailed = false;
  if (phase === "ended" && canWrite && sync.control?.dev === sync.device && sync.control.playing) sync.pause();
  if (phase === "ready" || phase === "playing" || phase === "paused") sync.apply();
  render();
});

const sync = new WatchSync({
  links,
  onSource() {
    video.pause();
    release();
    loading = "";
    errorText = "";
    playbackFailed = false;
  },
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
const linkInput = $("link");
const linkError = $("link-error");
linkInput.placeholder = "YouTube, Vimeo, Twitch, .mp4, .webm";
$("link-label").textContent = text.link;
$("load").textContent = text.load;
$("links").hidden = !canWrite;
$("links").noValidate = true;
$("links").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!canWrite) return;
  const media = linkMedia(linkInput.value.trim());
  linkError.textContent = !media ? text.badLink : !linkApi ? text.upgrade : "";
  linkError.hidden = !linkError.textContent;
  if (!media || !linkApi) return;
  links.close();
  sync.load(media);
  render();
});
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
  linkError.hidden = true;
  links.close();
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
  if (!event.persisted) {
    links.close();
    release();
  }
});

nodes.play.addEventListener("click", () => {
  if (playbackFailed && sync.control?.playing) {
    playbackFailed = false;
    if (sync.media?.url) linkApi.play();
    else player.play();
    render();
    return;
  }
  if (!canWrite) return;
  if (!sync.media?.url && video.ended) video.currentTime = 0;
  if (sync.control?.playing) sync.pause();
  else sync.play();
  render();
});
nodes.back.addEventListener("click", () => canWrite && sync.seek(sync.currentTime - 10));
nodes.forward.addEventListener("click", () => canWrite && sync.seek(sync.currentTime + 10));
nodes.seek.addEventListener("change", () => {
  if (canWrite) sync.seek(Number(nodes.seek.value));
});
nodes.rate.addEventListener("change", () => {
  if (canWrite) sync.setRate(Number(nodes.rate.value));
});

function describe(media) {
  if (media.url) return new URL(media.url).hostname;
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
  const remote = sync.media?.url ? links.state : null;
  const clip = remote && new URL(sync.media.url).hostname === "clips.twitch.tv";
  const linkStatus = remote && (!linkApi ? text.upgrade :
    remote.phase === "loading" ? text.opening : remote.phase === "denied" ? text.denied :
    remote.phase === "invalid" ? text.badLink : remote.phase === "unavailable" ? text.linkFailed : "");
  const ended = remote ? remote.phase === "ended" : video.ended;
  if (mismatch && !video.paused) video.pause();
  const peers = [...reports].map(([by, report]) =>
    [by, describe(report.media), comparison(report.media)].filter(Boolean).join(" · "));
  const message = [
    remote ? `${text.link} · ${describe(sync.media)}` :
      loading || errorText || (sync.media ? `${text.local} · ${describe(sync.media)}` : shared ? text.none : text.fileMode),
    linkStatus,
    clip && text.clipHint,
    shared && !remote && [shared.url ? text.link : text.shared, describe(shared), comparison(shared)].filter(Boolean).join(" · "),
    mismatch && text.mismatch,
    !canWrite && text.readOnly,
    sync.media && !mismatch && !linkStatus && (ended ? text.ended : playbackFailed ? text.blocked :
      control?.playing ? (control.dev === sync.device ? text.playing : text.following) : text.paused),
    sendFailed && text.failed,
    live && (sync.live ? text.live : sync.liveOff ? text.liveOff : text.joining), refusal,
  ].filter(Boolean).join("\n");
  if (nodes.status.textContent !== message) nodes.status.textContent = message;
  const list = peers.length ? [text.last, ...peers].join("\n") : "";
  if (nodes.shared.textContent !== list) nodes.shared.textContent = list;
  nodes.shared.hidden = !list;
  share.hidden = !mismatch || !canWrite;
  video.hidden = !!remote || (!sync.media && !loading);
  $("controls").hidden = !sync.media || mismatch || !!linkStatus;
  $("rate-field").hidden = !!remote && !remote.adjustable;
  $("seek-field").hidden = !!remote && !remote.seekable;
  nodes.back.hidden = nodes.forward.hidden = !!remote && !remote.seekable;
  if (remote) nodes.seek.value = String(Math.floor(links.currentTime));
  for (const button of [nodes.play, nodes.back, nodes.forward, nodes.seek, nodes.rate]) {
    button.disabled = !sync.media || mismatch || !canWrite;
  }
  if (sync.media) updateDuration();
  if (playbackFailed && control?.playing && !mismatch) nodes.play.disabled = false;
  nodes.play.textContent = control?.playing && !playbackFailed ? (clip ? text.stop : text.pause) : text.play;
  if (control) nodes.rate.value = String(control.rate);
}

function updateDuration() {
  const duration = sync.media?.url ? links.state?.duration ?? 0 : Number.isFinite(video.duration) ? video.duration : 0;
  nodes.seek.max = String(Math.floor(duration));
  nodes.seek.disabled = !canWrite || duration <= 0 || sync.mismatch();
}

video.addEventListener("durationchange", updateDuration);
video.addEventListener("error", () => {
  if (video.error && !sync.media?.url && (pending || sync.media)) fail();
});
video.addEventListener("loadedmetadata", () => {
  if (!pending || video.readyState < 1) return;
  updateDuration();
  pending.metadata = true;
  ready(pending);
});
video.addEventListener("timeupdate", () => {
  if (!sync.media?.url) nodes.seek.value = String(Math.floor(video.currentTime));
});
video.addEventListener("ended", () => {
  if (!sync.media?.url && canWrite && sync.control?.dev === sync.device) sync.pause();
  render();
});

// Yappers checkpoints (`checkpoint.js`): a checkpoint part reaches the handler as the operations
// it carries, and a share that is nearly full sends one.
const checkpoints = createCheckpointer(host, (own) => checkpointEntries(own));
host.setUpdateListener(checkpoints.listen((update) => {
  // Only durable updates carry verified senders. Realtime names are unverified.
  const by = update?.yappers?.sender?.addr;
  const control = cleanControl(update?.payload, by);
  if (control?.media && !control.media.url && by !== sync.addr && control.at >= (reports.get(by)?.at ?? -Infinity)) {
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
