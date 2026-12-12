// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Boncuk: claim a bead and see the shared ledger. Whoever sent the game keeps
// the ledger: a bot in its own process (and it answers a private balance call),
// or the person who sent it, from the one device that sent it
// (`webxdc.yappers.isHost`; a sibling device of the sender is a member). Only the deployer's
// ledger update counts, so nobody else can mint beads.

import {
  CLAIM_COOLDOWN_MS,
  createClaim,
  initialState,
  isRevision,
  keeperAbsorb,
  keeperClaim,
  keeperInitial,
  keeperRevisions,
  markClaimed,
  publicBalance,
  reduce,
  topBalances,
  updateSender,
  withBalance,
  withBalanceError,
} from "./logic.js";
import { checkpointEntries } from "./logic.js";
import { createCheckpointer } from "./checkpoint.js";

const COPY = {
  en: {
    cool: (n) => `Next claim in ${n} s`,
    syncing: "Syncing the ledger…",
    you: "You",
    hostLabel: "Host",
    title: "Boncuk",
    subtitle: "Claim a bead. Whoever sent the game keeps the ledger.",
    claim: "Claim a bead",
    claimed: "Claim sent. The ledger keeper is counting it.",
    total: (count) => (count === 1 ? "1 bead claimed" : `${count} beads claimed`),
    away: (name) => `${name}'s Yapp host is offline. It continues when they are back.`,
    someone: "The sender",
    hosting: "You keep this ledger: claims are counted while you have it open.",
    show: "Show my balance",
    showing: "Asking the bot…",
    balance: (count) => `Your balance: ${count}`,
    unavailable: (code) => `The bot could not answer (${code}).`,
    readOnly: "This chat is read only here.",
    sendFailed: "That claim could not be sent. Try again.",
    preview: "Preview: open this app in Yappers to claim beads.",
    last: (name, count) => `Last: ${name} +${count}`,
    top: "Top balances",
  },
  tr: {
    cool: (n) => `${n} sn sonra tekrar al`,
    syncing: "Defter eşitleniyor…",
    you: "Sen",
    hostLabel: "Ev sahibi",
    title: "Boncuk",
    subtitle: "Bir boncuk al. Oyunu gönderen defteri tutar.",
    claim: "Boncuk al",
    claimed: "İstek gönderildi. Defteri tutan sayıyor.",
    total: (count) => `${count} boncuk alındı`,
    away: (name) => `${name} adlı kişinin Yapp sunucusu çevrimdışı. Geri döndüğünde devam eder.`,
    someone: "Gönderen",
    hosting: "Bu defteri sen tutuyorsun: açık tuttuğun sürece istekler sayılır.",
    show: "Bakiyemi göster",
    showing: "Bota soruluyor…",
    balance: (count) => `Bakiyen: ${count}`,
    unavailable: (code) => `Bot cevap veremedi (${code}).`,
    readOnly: "Bu sohbet burada salt okunur.",
    sendFailed: "İstek gönderilemedi. Tekrar dene.",
    preview: "Önizleme: boncuk almak için bu uygulamayı Yappers'ta aç.",
    last: (name, count) => `Son: ${name} +${count}`,
    top: "En yüksek bakiyeler",
  },
  de: {
    cool: (n) => `Nächste Perle in ${n} s`,
    syncing: "Kontostände werden abgeglichen…",
    you: "Du",
    hostLabel: "Gastgeber",
    title: "Boncuk",
    subtitle: "Hol dir eine Perle. Wer das Spiel gesendet hat, führt das Konto.",
    claim: "Perle holen",
    claimed: "Anfrage gesendet. Die Kontoführung zählt sie.",
    total: (count) => (count === 1 ? "1 Perle geholt" : `${count} Perlen geholt`),
    away: (name) => `Der Yapp-Host von ${name} ist offline. Es geht weiter, sobald die Person zurück ist.`,
    someone: "Der Absender",
    hosting: "Du führst dieses Konto: Anfragen zählen, solange du es offen hast.",
    show: "Meinen Stand zeigen",
    showing: "Der Bot wird gefragt…",
    balance: (count) => `Dein Stand: ${count}`,
    unavailable: (code) => `Der Bot konnte nicht antworten (${code}).`,
    readOnly: "Dieser Chat ist hier schreibgeschützt.",
    sendFailed: "Die Anfrage konnte nicht gesendet werden. Versuch es noch einmal.",
    preview: "Vorschau: Öffne diese App in Yappers, um Perlen zu holen.",
    last: (name, count) => `Zuletzt: ${name} +${count}`,
    top: "Höchste Stände",
  },
  es: {
    cool: (n) => `Siguiente cuenta en ${n} s`,
    syncing: "Sincronizando el registro…",
    you: "Tú",
    hostLabel: "Anfitrión",
    title: "Boncuk",
    subtitle: "Consigue una cuenta. Quien envió el juego lleva el registro.",
    claim: "Conseguir una cuenta",
    claimed: "Petición enviada. Quien lleva el registro la está contando.",
    total: (count) => (count === 1 ? "1 cuenta conseguida" : `${count} cuentas conseguidas`),
    away: (name) => `El anfitrión de la Yapp de ${name} está desconectado. Seguirá cuando vuelva.`,
    someone: "Quien la envió",
    hosting: "Tú llevas este registro: las peticiones cuentan mientras lo tengas abierto.",
    show: "Ver mi saldo",
    showing: "Preguntando al bot…",
    balance: (count) => `Tu saldo: ${count}`,
    unavailable: (code) => `El bot no pudo responder (${code}).`,
    readOnly: "Este chat es de solo lectura aquí.",
    sendFailed: "No se pudo enviar la petición. Inténtalo de nuevo.",
    preview: "Vista previa: abre esta app en Yappers para conseguir cuentas.",
    last: (name, count) => `Última: ${name} +${count}`,
    top: "Saldos más altos",
  },
  fr: {
    cool: (n) => `Prochaine perle dans ${n} s`,
    syncing: "Synchronisation du registre…",
    you: "Toi",
    hostLabel: "Hôte",
    title: "Boncuk",
    subtitle: "Prends une perle. Qui a envoyé le jeu tient le registre.",
    claim: "Prendre une perle",
    claimed: "Demande envoyée. Le teneur du registre la compte.",
    total: (count) => (count === 1 ? "1 perle prise" : `${count} perles prises`),
    away: (name) => `L'hôte de la Yapp de ${name} est hors ligne. Elle reprendra à son retour.`,
    someone: "L'expéditeur",
    hosting: "Tu tiens ce registre : les demandes comptent tant que tu le gardes ouvert.",
    show: "Voir mon solde",
    showing: "Question au bot…",
    balance: (count) => `Ton solde : ${count}`,
    unavailable: (code) => `Le bot n'a pas pu répondre (${code}).`,
    readOnly: "Cette discussion est en lecture seule ici.",
    sendFailed: "La demande n'a pas pu être envoyée. Réessaie.",
    preview: "Aperçu : ouvre cette appli dans Yappers pour prendre des perles.",
    last: (name, count) => `Dernière : ${name} +${count}`,
    top: "Meilleurs soldes",
  },
  "pt-BR": {
    cool: (n) => `Próxima conta em ${n} s`,
    syncing: "Sincronizando o registro…",
    you: "Você",
    hostLabel: "Anfitrião",
    title: "Boncuk",
    subtitle: "Pegue uma conta. Quem enviou o jogo cuida do registro.",
    claim: "Pegar uma conta",
    claimed: "Pedido enviado. Quem cuida do registro está contando.",
    total: (count) => (count === 1 ? "1 conta pega" : `${count} contas pegas`),
    away: (name) => `O host do Yapp de ${name} está offline. Ele continua quando a pessoa voltar.`,
    someone: "Quem enviou",
    hosting: "Você cuida deste registro: os pedidos contam enquanto ele estiver aberto.",
    show: "Ver meu saldo",
    showing: "Perguntando ao bot…",
    balance: (count) => `Seu saldo: ${count}`,
    unavailable: (code) => `O bot não conseguiu responder (${code}).`,
    readOnly: "Esta conversa é somente leitura aqui.",
    sendFailed: "Não foi possível enviar o pedido. Tente de novo.",
    preview: "Prévia: abra este app no Yappers para pegar contas.",
    last: (name, count) => `Última: ${name} +${count}`,
    top: "Maiores saldos",
  },
};

/// How long a claim may wait for the keeper's ledger before the page says the host is away.
const AWAY_AFTER_MS = 4_000;
/// How long a keeper on a fresh instance waits for a stored log that may still come.
const REPLAY_WAIT_MS = 1_500;

function pickLocale(language) {
  const tag = String(language || "en").toLowerCase();
  if (tag.startsWith("pt")) return "pt-BR";
  const base = tag.split("-")[0];
  return Object.prototype.hasOwnProperty.call(COPY, base) ? base : "en";
}

const locale = pickLocale(globalThis.navigator?.language);
const text = COPY[locale];
document.documentElement.lang = locale;

const live = Boolean(window.webxdc);
const host = window.webxdc ?? previewHost();
const deployer = stringOrEmpty(host.yappers?.deployer);
const deployerName = stringOrEmpty(host.yappers?.deployerName).trim() || text.someone;
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;
const identity = {
  addr: host.selfAddr || "local",
  name: host.selfName || "",
};
/// This page keeps the ledger: the host says this exact device sent the game.
const hosting = live && canWrite && host.yappers?.isHost === true;

let state = initialState();
let keeper = keeperInitial();
// The newest deployer ledger's time: a member's checkpoint keeps only its claims after it.
let ledgerAt = 0;
let replayed = false;
let pendingSince = null;
let botMode = false;
let asking = false;
let failed = false;
let cooldownTimer = null;
if (!live) seedPreview();

const title = document.getElementById("title");
const subtitle = document.getElementById("subtitle");
const preview = document.getElementById("preview");
const status = document.getElementById("status");
const claim = document.getElementById("claim");
const show = document.getElementById("show");
const privateLine = document.getElementById("private");
const last = document.getElementById("last");
const ledger = document.getElementById("ledger");

title.textContent = text.title;
subtitle.textContent = text.subtitle;
preview.textContent = text.preview;
preview.hidden = live;
claim.textContent = text.claim;
show.textContent = text.show;
ledger.setAttribute("aria-label", text.top);

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function serialOf(update) {
  const serial = update?.serial ?? update?.info?.serial;
  return typeof serial === "number" && Number.isFinite(serial) ? serial : 0;
}

function hostAway() {
  if (hosting) return false;
  if (!state.ready) return true;
  return pendingSince !== null && Date.now() - pendingSince >= AWAY_AFTER_MS;
}

function render() {
  const rows = topBalances(state).map((row) =>
    element("li", "row", `${row.addr === identity.addr ? text.you : live ? row.addr.slice(0, 8) : row.addr.slice(8)} · ${row.count}`)
  );
  ledger.replaceChildren(...rows);
  ledger.hidden = rows.length === 0;
  const heading = document.getElementById("top");
  heading.textContent = text.top;
  heading.hidden = ledger.hidden;
  const latest = state.last
    ? text.last(state.last.name || state.last.addr.slice(0, 8), state.last.amount)
    : "";
  if (last.textContent !== latest) last.textContent = latest;
  last.hidden = !state.last;

  const seconds = botMode || !state.localClaim ? 0 :
    Math.max(0, Math.ceil((state.localClaim + CLAIM_COOLDOWN_MS - Date.now()) / 1000));
  clearTimeout(cooldownTimer);
  if (seconds) {
    cooldownTimer = setTimeout(scheduleRender, 1000);
    cooldownTimer?.unref?.();
  }
  const message = [
    state.ready && text.total(state.total),
    hosting ? text.hosting : `${text.hostLabel} · ${deployerName}`,
    !canWrite && text.readOnly,
    failed && text.sendFailed,
    hostAway() ? text.away(deployerName) : !state.ready ? text.syncing : pendingSince && text.claimed,
    asking && text.showing,
    seconds > 0 && text.cool(seconds),
  ].filter(Boolean).join("\n");
  if (status.textContent !== message) status.textContent = message;
  claim.disabled = !canWrite || !state.ready || seconds > 0;
  show.disabled = !canWrite || !state.ready || asking;

  if (state.balance !== null) {
    const balance = text.balance(state.balance);
    if (privateLine.textContent !== balance) privateLine.textContent = balance;
    privateLine.hidden = false;
  } else if (state.balanceError) {
    privateLine.textContent = text.unavailable(state.balanceError);
    privateLine.hidden = false;
  } else {
    privateLine.hidden = true;
  }
}

function send(payload, summary) {
  try {
    host.sendUpdate(payload, summary);
    return true;
  } catch (_) {
    failed = true;
    render();
    return false;
  }
}

/// The keeper publishes a revision only when a balance changed (or it never published).
function publish() {
  if (!hosting || !replayed) return;
  for (const revision of keeperRevisions(keeper, Date.now())) {
    if (!send(revision, `${text.title}: ${text.total(keeper.total)}`)) return;
  }
}

claim.addEventListener("click", () => {
  if (claim.disabled) return;
  failed = false;
  if (send(createClaim(identity.name), `${identity.name || text.title} · ${text.title}`)) {
    state = markClaimed(state);
    if (pendingSince === null) {
      pendingSince = Date.now();
      const timer = setTimeout(scheduleRender, AWAY_AFTER_MS + 50);
      timer?.unref?.();
    }
    render();
  }
});

show.addEventListener("click", async () => {
  if (show.disabled) return;
  // A person keeps a public ledger: the balance is in it. A bot answers privately.
  if (!botMode || !host.host || typeof host.host.call !== "function") {
    state = withBalance(state, publicBalance(state, identity.addr));
    render();
    return;
  }
  asking = true;
  render();
  try {
    const value = await host.host.call("balance", {});
    state = withBalance(state, value);
  } catch (error) {
    state = withBalanceError(state, error?.code || "internal");
  } finally {
    asking = false;
    render();
  }
});

let pendingFrame = null;
function scheduleRender() {
  if (pendingFrame !== null) return;
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = null;
    render();
  });
}

// Yappers checkpoints (`checkpoint.js`): a checkpoint part reaches the handler as the operations
// it carries, and a share that is nearly full sends one.
const checkpoints = createCheckpointer(host, (own) => checkpointEntries(own, { keeper: hosting ? keeper : null, ledgerAt }));
host.setUpdateListener(
  checkpoints.listen((update) => {
    const payload = update?.payload ?? update;
    const sender = updateSender(update);
    if (deployer && sender === deployer && payload?.kind === "ledger") {
      pendingSince = null;
      if (typeof payload.at === "number" && Number.isFinite(payload.at)) ledgerAt = Math.max(ledgerAt, payload.at);
      // A whole ledger (no `rev`) comes from a bot's own bookkeeping.
      botMode = !isRevision(payload);
      // Its own revisions are the keeper's memory; the echo of one it just
      // published changes nothing.
      if (hosting) keeper = keeperAbsorb(keeper, payload);
    }
    state = reduce(state, update, deployer);
    if (!botMode && state.balance !== null) state = withBalance(state, publicBalance(state, identity.addr));
    if (hosting) {
      keeper = keeperClaim(keeper, payload, sender, serialOf(update), Date.now(), stringOrEmpty(payload?.name));
      noteReplay(update);
      publish();
    }
    scheduleRender();
  }),
);
checkpoints.watch();

// The host answers `setUpdateListener` at once and delivers the stored log
// after it, each update naming the newest stored serial. The keeper publishes
// only once the log is in, so a reopen never starts a fresh ledger over the old
// one. A fresh instance has no log: a short wait stands in for it.
let replaying = false;
function noteReplay(update) {
  const info = update?.info;
  if (!info || typeof info.serial !== "number" || typeof info.max_serial !== "number") return;
  if (info.serial >= info.max_serial) {
    replaying = false;
    replayed = true;
  } else {
    // Still coming in, even if the wait for it already ran out.
    replaying = true;
    replayed = false;
  }
}

if (hosting) {
  setTimeout(() => {
    if (replaying) return;
    replayed = true;
    publish();
    scheduleRender();
  }, REPLAY_WAIT_MS);
}

render();

function previewHost() {
  return {
    selfAddr: "preview-you",
    selfName: "You",
    yappers: { api: 1, context: "dm", canWrite: true, deployer: "preview-bot" },
    host: { call: () => Promise.resolve({ balance: 3 }) },
    sendUpdate() {},
    setUpdateListener() {
      return Promise.resolve();
    },
  };
}

function seedPreview() {
  const bot = "preview-bot";
  botMode = true;
  state = reduce(
    state,
    {
      payload: {
        v: 1,
        kind: "ledger",
        total: 9,
        claims: 4,
        balances: {
          "preview-you": 3,
          "preview-ada": 4,
          "preview-emre": 2,
        },
        last: { addr: "preview-ada", name: "Ada", amount: 1 },
      },
      yappers: { sender: { addr: bot } },
    },
    bot
  );
}
