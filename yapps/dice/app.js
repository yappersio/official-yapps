// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Dice & picker. Members send requests; the sender's device (isHost) draws every
// result with crypto randomness and publishes it; everyone accepts results from
// the deployer alone.

import {
  MAX_DICE,
  createRequest,
  describe,
  hostDrain,
  hostFold,
  hostInitial,
  initialState,
  makeRandom,
  parseDice,
  reduce,
  updateSender,
} from "./logic.js";
import { checkpointEntries } from "./logic.js";
import { createCheckpointer } from "./checkpoint.js";

const COPY = {
  en: {
    results: "Results",
    empty: "No results yet.",
    sides: "Sides",
    hostLabel: "Host",
    title: "Dice & picker",
    diceTitle: "Dice",
    coinTitle: "Coin",
    pickTitle: "Pick",
    teamsTitle: "Teams",
    roll: "Roll",
    flip: "Flip a coin",
    custom: "or type 3d6",
    optionsPlaceholder: "Options, separated by commas",
    pickOption: "Pick an option",
    pickMember: "Pick a member",
    teamsOptions: "Split the options",
    teamsMember: "Split the members",
    heads: "Heads",
    tails: "Tails",
    nobody: "Nobody to pick from",
    team: (n) => `Team ${n}`,
    you: "You",
    someone: "The sender",
    asked: (name) => `${name} asked`,
    away: (name) => `${name}'s Yapp host is offline. It continues when they are back.`,
    ready: "Ask for a roll, a flip, a pick or teams. The sender's device draws.",
    waiting: "Waiting for the sender's device to draw.",
    hosting: "You are the host: your device draws every result.",
    readOnly: "This chat is read only here.",
    sendFailed: "That could not be sent. Try again.",
    preview: "Preview: open this app in Yappers to roll together.",
    dice: (n, m) => `${n} x d${m}`,
    teamsCount: (n) => `${n} teams`,
    bad: "Type dice like 3d6 or d20.",
  },
  tr: {
    results: "Sonuçlar",
    empty: "Henüz sonuç yok.",
    sides: "Yüz sayısı",
    hostLabel: "Ev sahibi",
    title: "Zar ve seçici",
    diceTitle: "Zar",
    coinTitle: "Yazı tura",
    pickTitle: "Seç",
    teamsTitle: "Takımlar",
    roll: "At",
    flip: "Yazı tura at",
    custom: "ya da 3d6 yaz",
    optionsPlaceholder: "Seçenekler, virgülle ayır",
    pickOption: "Seçenek seç",
    pickMember: "Üye seç",
    teamsOptions: "Seçenekleri böl",
    teamsMember: "Üyeleri böl",
    heads: "Yazı",
    tails: "Tura",
    nobody: "Seçilecek kimse yok",
    team: (n) => `Takım ${n}`,
    you: "Sen",
    someone: "Gönderen",
    asked: (name) => `${name} istedi`,
    away: (name) => `${name} adlı kişinin Yapp sunucusu çevrimdışı. Geri döndüğünde devam eder.`,
    ready: "Zar, yazı tura, seçim ya da takım iste. Gönderenin cihazı çeker.",
    waiting: "Gönderenin cihazının çekmesi bekleniyor.",
    hosting: "Sunucu sensin: her sonucu senin cihazın çeker.",
    readOnly: "Bu sohbet burada salt okunur.",
    sendFailed: "Gönderilemedi. Tekrar dene.",
    preview: "Önizleme: birlikte zar atmak için bu uygulamayı Yappers'ta aç.",
    dice: (n, m) => `${n} x d${m}`,
    teamsCount: (n) => `${n} takım`,
    bad: "Zarı 3d6 ya da d20 gibi yaz.",
  },
  de: {
    results: "Ergebnisse",
    empty: "Noch keine Ergebnisse.",
    sides: "Seiten",
    hostLabel: "Gastgeber",
    title: "Würfel & Auswahl",
    diceTitle: "Würfel",
    coinTitle: "Münze",
    pickTitle: "Auswählen",
    teamsTitle: "Teams",
    roll: "Würfeln",
    flip: "Münze werfen",
    custom: "oder 3d6 eingeben",
    optionsPlaceholder: "Optionen, durch Kommas getrennt",
    pickOption: "Option wählen",
    pickMember: "Mitglied wählen",
    teamsOptions: "Optionen aufteilen",
    teamsMember: "Mitglieder aufteilen",
    heads: "Kopf",
    tails: "Zahl",
    nobody: "Niemand zur Auswahl",
    team: (n) => `Team ${n}`,
    you: "Du",
    someone: "Der Absender",
    asked: (name) => `${name} hat gefragt`,
    away: (name) => `Der Yapp-Host von ${name} ist offline. Es geht weiter, sobald die Person zurück ist.`,
    ready: "Frag nach einem Wurf, einer Münze, einer Auswahl oder Teams. Das Gerät des Absenders zieht.",
    waiting: "Warte darauf, dass das Gerät des Absenders zieht.",
    hosting: "Du bist der Host: Dein Gerät zieht jedes Ergebnis.",
    readOnly: "Dieser Chat ist hier schreibgeschützt.",
    sendFailed: "Das konnte nicht gesendet werden. Versuch es noch einmal.",
    preview: "Vorschau: Öffne diese App in Yappers, um gemeinsam zu würfeln.",
    dice: (n, m) => `${n} x d${m}`,
    teamsCount: (n) => `${n} Teams`,
    bad: "Gib Würfel wie 3d6 oder d20 ein.",
  },
  es: {
    results: "Resultados",
    empty: "Aún no hay resultados.",
    sides: "Caras",
    hostLabel: "Anfitrión",
    title: "Dados y sorteo",
    diceTitle: "Dados",
    coinTitle: "Moneda",
    pickTitle: "Elegir",
    teamsTitle: "Equipos",
    roll: "Tirar",
    flip: "Lanzar moneda",
    custom: "o escribe 3d6",
    optionsPlaceholder: "Opciones, separadas por comas",
    pickOption: "Elegir una opción",
    pickMember: "Elegir a alguien",
    teamsOptions: "Repartir las opciones",
    teamsMember: "Repartir a los miembros",
    heads: "Cara",
    tails: "Cruz",
    nobody: "Nadie para elegir",
    team: (n) => `Equipo ${n}`,
    you: "Tú",
    someone: "Quien la envió",
    asked: (name) => `${name} lo pidió`,
    away: (name) => `El anfitrión de la Yapp de ${name} está desconectado. Seguirá cuando vuelva.`,
    ready: "Pide una tirada, una moneda, un sorteo o equipos. Sortea el dispositivo de quien la envió.",
    waiting: "Esperando que el dispositivo de quien la envió sortee.",
    hosting: "Eres el anfitrión: tu dispositivo sortea cada resultado.",
    readOnly: "Este chat es de solo lectura aquí.",
    sendFailed: "No se pudo enviar. Inténtalo de nuevo.",
    preview: "Vista previa: abre esta app en Yappers para tirar juntos.",
    dice: (n, m) => `${n} x d${m}`,
    teamsCount: (n) => `${n} equipos`,
    bad: "Escribe los dados como 3d6 o d20.",
  },
  fr: {
    results: "Résultats",
    empty: "Aucun résultat pour le moment.",
    sides: "Faces",
    hostLabel: "Hôte",
    title: "Dés et tirage",
    diceTitle: "Dés",
    coinTitle: "Pièce",
    pickTitle: "Tirer au sort",
    teamsTitle: "Équipes",
    roll: "Lancer",
    flip: "Lancer la pièce",
    custom: "ou tape 3d6",
    optionsPlaceholder: "Options, séparées par des virgules",
    pickOption: "Tirer une option",
    pickMember: "Tirer un membre",
    teamsOptions: "Répartir les options",
    teamsMember: "Répartir les membres",
    heads: "Face",
    tails: "Pile",
    nobody: "Personne à tirer",
    team: (n) => `Équipe ${n}`,
    you: "Toi",
    someone: "L'expéditeur",
    asked: (name) => `${name} l'a demandé`,
    away: (name) => `L'hôte de la Yapp de ${name} est hors ligne. Elle reprendra à son retour.`,
    ready: "Demande un lancer, une pièce, un tirage ou des équipes. L'appareil de l'expéditeur tire.",
    waiting: "En attente du tirage de l'appareil de l'expéditeur.",
    hosting: "Tu es l'hôte : ton appareil tire chaque résultat.",
    readOnly: "Cette discussion est en lecture seule ici.",
    sendFailed: "Impossible d'envoyer. Réessaie.",
    preview: "Aperçu : ouvre cette appli dans Yappers pour lancer ensemble.",
    dice: (n, m) => `${n} x d${m}`,
    teamsCount: (n) => `${n} équipes`,
    bad: "Écris les dés comme 3d6 ou d20.",
  },
  "pt-BR": {
    results: "Resultados",
    empty: "Nenhum resultado ainda.",
    sides: "Faces",
    hostLabel: "Anfitrião",
    title: "Dados e sorteio",
    diceTitle: "Dados",
    coinTitle: "Moeda",
    pickTitle: "Sortear",
    teamsTitle: "Times",
    roll: "Rolar",
    flip: "Jogar a moeda",
    custom: "ou digite 3d6",
    optionsPlaceholder: "Opções, separadas por vírgulas",
    pickOption: "Sortear uma opção",
    pickMember: "Sortear um membro",
    teamsOptions: "Dividir as opções",
    teamsMember: "Dividir os membros",
    heads: "Cara",
    tails: "Coroa",
    nobody: "Ninguém para sortear",
    team: (n) => `Time ${n}`,
    you: "Você",
    someone: "Quem enviou",
    asked: (name) => `${name} pediu`,
    away: (name) => `O host do Yapp de ${name} está offline. Ele continua quando a pessoa voltar.`,
    ready: "Peça uma rolagem, uma moeda, um sorteio ou times. O aparelho de quem enviou sorteia.",
    waiting: "Esperando o aparelho de quem enviou sortear.",
    hosting: "Você é o host: seu aparelho sorteia cada resultado.",
    readOnly: "Esta conversa é somente leitura aqui.",
    sendFailed: "Não foi possível enviar. Tente de novo.",
    preview: "Prévia: abra este app no Yappers para rolar juntos.",
    dice: (n, m) => `${n} x d${m}`,
    teamsCount: (n) => `${n} times`,
    bad: "Digite os dados como 3d6 ou d20.",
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
document.documentElement.lang = locale;

const AWAY_AFTER_MS = 4000;
const live = Boolean(window.webxdc);
const host = window.webxdc ?? previewHost();
const deployer = stringOrEmpty(host.yappers?.deployer);
const deployerName = stringOrEmpty(host.yappers?.deployerName).trim() || text.someone;
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;
const self = host.selfAddr || "local";
const selfName = stringOrEmpty(host.selfName).slice(0, 40);
const hosting = live && canWrite && host.yappers?.isHost === true;
// A request id is this page's start time and a random tail, then a counter:
// two opens of one member never reuse one, so no request is taken for answered.
const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function later(callback, ms) {
  const timer = setTimeout(callback, ms);
  timer?.unref?.();
  return timer;
}

const randomBelow = makeRandom((length) => {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
});

let state = initialState();
let keeper = hostInitial();
let caughtUp = false;
let counter = 0;
/// Requests this device sent that have no result yet: rid -> when it was sent.
const awaiting = new Map();
let awayTimer = null;
let notice = "";
if (!live) seedPreview();

const el = (id) => document.getElementById(id);
const status = el("status");
const away = el("away");
const log = el("log");
const diceCount = el("dice-count");
const diceSides = el("dice-sides");
const diceCustom = el("dice-custom");
const pickOptions = el("pick-options");
const teamCount = el("team-count");

el("title").textContent = text.title;
el("preview").textContent = text.preview;
el("preview").hidden = live;
el("dice-title").textContent = text.diceTitle;
el("coin-title").textContent = text.coinTitle;
el("pick-title").textContent = text.pickTitle;
el("teams-title").textContent = text.teamsTitle;
el("roll").textContent = text.roll;
el("coin").textContent = text.flip;
el("pick-option").textContent = text.pickOption;
el("pick-member").textContent = text.pickMember;
el("teams-options").textContent = text.teamsOptions;
el("teams-member").textContent = text.teamsMember;
el("results").textContent = text.results;
el("empty").textContent = text.empty;
for (const [node, label] of [
  [diceCount, text.diceTitle], [diceSides, text.sides], [diceCustom, text.custom],
  [teamCount, text.teamsTitle], [pickOptions, text.optionsPlaceholder],
]) {
  node.setAttribute("aria-label", label);
  node.disabled = !canWrite;
}
diceCustom.placeholder = text.custom;
pickOptions.placeholder = text.optionsPlaceholder;

function option(value, label) {
  const node = document.createElement("option");
  node.value = String(value);
  node.textContent = label;
  return node;
}
diceCount.replaceChildren(...Array.from({ length: Math.min(MAX_DICE, 10) }, (_, index) => option(index + 1, String(index + 1))));
diceSides.replaceChildren(...[4, 6, 8, 10, 12, 20, 100].map((sides) => option(sides, `d${sides}`)));
diceSides.value = "6";
teamCount.replaceChildren(...[2, 3, 4, 5, 6].map((count) => option(count, text.teamsCount(count))));

const buttons = ["roll", "coin", "pick-option", "pick-member", "teams-options", "teams-member"];
for (const id of buttons) el(id).disabled = !canWrite;

function ask(op, args) {
  if (!canWrite) return;
  notice = "";
  counter += 1;
  const rid = `${nonce}${counter.toString(36)}`;
  const request = createRequest(op, args, rid, selfName);
  try {
    host.sendUpdate(request, "");
  } catch (_) {
    notice = text.sendFailed;
    scheduleRender();
    return;
  }
  awaiting.set(rid, Date.now());
  if (hosting) {
    // This device is the host: it folds its own request when the update comes back.
  } else {
    scheduleAwayCheck();
  }
  render();
}

function typedOptions() {
  return stringOrEmpty(pickOptions.value)
    .split(/[,;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

el("roll").addEventListener("click", () => {
  const typed = stringOrEmpty(diceCustom.value).trim();
  let args = { n: Number(diceCount.value) || 1, m: Number(diceSides.value) || 6 };
  if (typed) {
    args = parseDice(typed);
    if (!args) {
      notice = text.bad;
      render();
      return;
    }
  }
  ask("dice", args);
});
el("coin").addEventListener("click", () => ask("coin", {}));
el("pick-option").addEventListener("click", () => ask("pick", { options: typedOptions() }));
el("pick-member").addEventListener("click", () => ask("pick", { members: true }));
el("teams-options").addEventListener("click", () =>
  ask("teams", { options: typedOptions(), count: Number(teamCount.value) || 2 }),
);
el("teams-member").addEventListener("click", () => ask("teams", { members: true, count: Number(teamCount.value) || 2 }));

function scheduleAwayCheck() {
  if (awayTimer !== null) return;
  awayTimer = later(() => {
    awayTimer = null;
    render();
    if (awaiting.size > 0) scheduleAwayCheck();
  }, AWAY_AFTER_MS + 100);
}

function labels() {
  return { heads: text.heads, tails: text.tails, nobody: text.nobody, team: text.team };
}

function render() {
  const now = Date.now();
  const stale = [...awaiting.values()].some((since) => now - since >= AWAY_AFTER_MS);
  away.hidden = !(stale && !hosting);
  away.textContent = away.hidden ? "" : text.away(deployerName);
  el("title").textContent = state.title || text.title;
  el("empty").hidden = state.results.length !== 0;
  pickOptions.placeholder = state.options.join(", ") || text.optionsPlaceholder;
  const latest = state.results.at(-1);
  const message = [
    notice,
    !canWrite ? text.readOnly : awaiting.size ? `${text.waiting} (${awaiting.size})` : !hosting && text.ready,
    latest && `${text.asked(latest.to === self ? text.you : latest.name || "?")} · ${describe(latest, labels())}`,
    hosting ? text.hosting : `${text.hostLabel} · ${deployerName}`,
  ].filter(Boolean).join("\n");
  if (status.textContent !== message) status.textContent = message;
  log.replaceChildren(
    ...state.results
      .slice()
      .reverse()
      .map((result) => {
        const row = document.createElement("li");
        row.className = result.to === self ? "entry mine" : "entry";
        const who = document.createElement("div");
        who.className = "who";
        who.textContent = text.asked(result.to === self ? text.you : result.name || "?");
        const what = document.createElement("div");
        what.className = "what";
        what.textContent = describe(result, labels());
        row.append(who, what);
        if (result.op === "dice") {
          const faces = document.createElement("div");
          faces.className = "faces";
          faces.setAttribute("aria-hidden", "true");
          for (const value of result.values) {
            const face = document.createElement("span");
            face.textContent = String(value);
            faces.append(face);
          }
          row.append(faces);
        }
        return row;
      }),
  );
}

let pendingFrame = null;
function scheduleRender() {
  if (pendingFrame !== null) return;
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = null;
    render();
  });
}

function publish() {
  if (!hosting || !caughtUp) return;
  for (const result of hostDrain(keeper, randomBelow)) {
    try {
      host.sendUpdate(result, `${result.name || "?"}: ${describe(result, labels())}`);
    } catch (_) {
      notice = text.sendFailed;
      scheduleRender();
    }
  }
}

// Yappers checkpoints (`checkpoint.js`): a checkpoint part reaches the handler as the operations
// it carries, and a share that is nearly full sends one.
const checkpoints = createCheckpointer(host, (own) => checkpointEntries(own, { seen: state.seen, answered: hosting ? keeper.answered : null }));
host.setUpdateListener(
  checkpoints.listen((update) => {
    const sender = updateSender(update);
    state = reduce(state, update, deployer);
    const payload = update?.payload ?? update;
    if (payload?.kind === "result" && sender === deployer && payload.to === self) {
      awaiting.delete(String(payload.rid));
    }
    if (hosting) {
      hostFold(keeper, update, self);
      const info = update?.info;
      if (info && typeof info.serial === "number" && typeof info.max_serial === "number") {
        // A stored update older than the newest one: the log is still coming in,
        // even if the wait for it already ran out.
        caughtUp = info.serial >= info.max_serial;
      }
      publish();
    }
    scheduleRender();
  }),
);
checkpoints.watch();

if (hosting) {
  // On a fresh instance there is no log to replay; the first answer waits
  // briefly for the replay either way, so a request is never rolled twice.
  later(() => {
    caughtUp = true;
    publish();
    scheduleRender();
  }, 1500);
}
// The host counts the members who said hi (for a random member or teams). A
// device says it once per name, not on every open.
const HI_KEY = "dice-hi";
if (live && canWrite && readStored(HI_KEY) !== selfName) {
  try {
    host.sendUpdate({ v: 1, kind: "hi", name: selfName }, "");
    writeStored(HI_KEY, selfName);
  } catch (_) {
    // Not being counted among the members is not worth a message.
  }
}

function readStored(key) {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch (_) {
    return null;
  }
}

function writeStored(key, value) {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch (_) {
    // Storage full or missing: the page says hi again next time.
  }
}

render();

function previewHost() {
  return {
    selfAddr: "preview-you",
    selfName: "You",
    yappers: { api: 1, context: "dm", canWrite: true, deployer: "preview-host", deployerName: "Ada" },
    sendUpdate() {},
    setUpdateListener() {
      return Promise.resolve();
    },
  };
}

function seedPreview() {
  const sender = "preview-host";
  const deliver = (payload, sequence) =>
    (state = reduce(state, { payload, yappers: { sender: { addr: sender }, sequence } }, sender));
  deliver({ yappersSetup: { title: "", options: ["Pizza", "Sushi", "Tacos"] } }, 1);
  deliver({ v: 1, kind: "result", to: "preview-ada", rid: "a", name: "Ada", op: "dice", n: 2, m: 6, values: [3, 5] }, 2);
  deliver({ v: 1, kind: "result", to: "preview-you", rid: "b", name: "You", op: "pick", winner: "Sushi" }, 3);
}
