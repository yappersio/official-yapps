// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Poll. Sent by a person, it is set up at send time (question, options, one or
// several answers) and every member's vote is a shared update everyone counts.
// Deployed by a bot, the bot owns the question and the counts and a ballot is a
// private host call.

import {
  canVote,
  createVote,
  initialState,
  myChoices,
  reduce,
  remainingMs,
  results,
  voterCount,
  withChoice,
} from "./logic.js";
import { checkpointEntries } from "./logic.js";
import { createCheckpointer } from "./checkpoint.js";

const COPY = {
  en: {
    title: "Poll",
    away: (name) => `${name}'s Yapp host is offline. It continues when they are back.`,
    someone: "The sender",
    closed: "This poll is closed.",
    voters: (count) => (count === 1 ? "1 vote" : `${count} votes`),
    vote: "Vote",
    voted: (text) => `Your vote: ${text}`,
    pickOne: "Pick one answer. Press it again to take your vote back.",
    pickMany: "Pick every answer that fits.",
    readOnly: "This chat is read only here.",
    sendFailed: "That vote could not be sent. Try again.",
    refused: (code) => `The vote was refused (${code}).`,
    preview: "Preview: open this app in Yappers to vote.",
    ends: (minutes) => (minutes > 0 ? `Closes in ${minutes} min.` : "Closing…"),
  },
  tr: {
    title: "Anket",
    away: (name) => `${name} adlı kişinin Yapp sunucusu çevrimdışı. Geri döndüğünde devam eder.`,
    someone: "Gönderen",
    closed: "Bu anket kapandı.",
    voters: (count) => `${count} oy`,
    vote: "Oy ver",
    voted: (text) => `Oyun: ${text}`,
    pickOne: "Bir cevap seç. Oyunu geri almak için ona tekrar bas.",
    pickMany: "Uyan bütün cevapları seç.",
    readOnly: "Bu sohbet burada salt okunur.",
    sendFailed: "Oy gönderilemedi. Tekrar dene.",
    refused: (code) => `Oy reddedildi (${code}).`,
    preview: "Önizleme: oy vermek için bu uygulamayı Yappers'ta aç.",
    ends: (minutes) => (minutes > 0 ? `${minutes} dk sonra kapanır.` : "Kapanıyor…"),
  },
  de: {
    title: "Umfrage",
    away: (name) => `Der Yapp-Host von ${name} ist offline. Es geht weiter, sobald die Person zurück ist.`,
    someone: "Der Absender",
    closed: "Diese Umfrage ist beendet.",
    voters: (count) => (count === 1 ? "1 Stimme" : `${count} Stimmen`),
    vote: "Abstimmen",
    voted: (text) => `Deine Stimme: ${text}`,
    pickOne: "Wähle eine Antwort. Drück sie noch einmal, um deine Stimme zurückzunehmen.",
    pickMany: "Wähle alle passenden Antworten.",
    readOnly: "Dieser Chat ist hier schreibgeschützt.",
    sendFailed: "Die Stimme konnte nicht gesendet werden. Versuch es noch einmal.",
    refused: (code) => `Die Stimme wurde abgelehnt (${code}).`,
    preview: "Vorschau: Öffne diese App in Yappers, um abzustimmen.",
    ends: (minutes) => (minutes > 0 ? `Endet in ${minutes} Min.` : "Endet…"),
  },
  es: {
    title: "Encuesta",
    away: (name) => `El anfitrión de la Yapp de ${name} está desconectado. Seguirá cuando vuelva.`,
    someone: "Quien la envió",
    closed: "Esta encuesta está cerrada.",
    voters: (count) => (count === 1 ? "1 voto" : `${count} votos`),
    vote: "Votar",
    voted: (text) => `Tu voto: ${text}`,
    pickOne: "Elige una respuesta. Púlsala otra vez para retirar tu voto.",
    pickMany: "Elige todas las respuestas que encajen.",
    readOnly: "Este chat es de solo lectura aquí.",
    sendFailed: "No se pudo enviar el voto. Inténtalo de nuevo.",
    refused: (code) => `Se rechazó el voto (${code}).`,
    preview: "Vista previa: abre esta app en Yappers para votar.",
    ends: (minutes) => (minutes > 0 ? `Cierra en ${minutes} min.` : "Cerrando…"),
  },
  fr: {
    title: "Sondage",
    away: (name) => `L'hôte de la Yapp de ${name} est hors ligne. Elle reprendra à son retour.`,
    someone: "L'expéditeur",
    closed: "Ce sondage est fermé.",
    voters: (count) => (count === 1 ? "1 vote" : `${count} votes`),
    vote: "Voter",
    voted: (text) => `Ton vote : ${text}`,
    pickOne: "Choisis une réponse. Appuie de nouveau dessus pour retirer ton vote.",
    pickMany: "Choisis toutes les réponses qui conviennent.",
    readOnly: "Cette discussion est en lecture seule ici.",
    sendFailed: "Le vote n'a pas pu être envoyé. Réessaie.",
    refused: (code) => `Le vote a été refusé (${code}).`,
    preview: "Aperçu : ouvre cette appli dans Yappers pour voter.",
    ends: (minutes) => (minutes > 0 ? `Ferme dans ${minutes} min.` : "Fermeture…"),
  },
  "pt-BR": {
    title: "Enquete",
    away: (name) => `O host do Yapp de ${name} está offline. Ele continua quando a pessoa voltar.`,
    someone: "Quem enviou",
    closed: "Esta enquete está encerrada.",
    voters: (count) => (count === 1 ? "1 voto" : `${count} votos`),
    vote: "Votar",
    voted: (text) => `Seu voto: ${text}`,
    pickOne: "Escolha uma resposta. Toque nela de novo para retirar seu voto.",
    pickMany: "Escolha todas as respostas que servem.",
    readOnly: "Esta conversa é somente leitura aqui.",
    sendFailed: "Não foi possível enviar o voto. Tente de novo.",
    refused: (code) => `O voto foi recusado (${code}).`,
    preview: "Prévia: abra este app no Yappers para votar.",
    ends: (minutes) => (minutes > 0 ? `Encerra em ${minutes} min.` : "Encerrando…"),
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

const live = Boolean(window.webxdc);
const host = window.webxdc ?? previewHost();
const deployer = stringOrEmpty(host.yappers?.deployer);
const deployerName = stringOrEmpty(host.yappers?.deployerName).trim() || text.someone;
// Only a bot deployer's counts are the poll's (ADR 0069); a person's poll is counted by everyone.
const deployerIsBot = host.yappers?.deployerIsBot === true;
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;
const self = host.selfAddr || "local";

let state = initialState();
if (!live) seedPreview();

const title = document.getElementById("title");
const preview = document.getElementById("preview");
const status = document.getElementById("status");
const question = document.getElementById("question");
const options = document.getElementById("options");
const empty = document.getElementById("empty");

title.textContent = text.title;
preview.textContent = text.preview;
preview.hidden = live;

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function press(option) {
  if (!canWrite || !canVote(state)) return;
  if (state.mode === "setup") {
    const vote = createVote(state, self, option.id);
    if (!vote) return;
    try {
      host.sendUpdate(vote, "");
    } catch (_) {
      status.textContent = text.sendFailed;
    }
    return;
  }
  if (!host.host || typeof host.host.call !== "function") {
    status.textContent = text.refused("host_unavailable");
    return;
  }
  Promise.resolve(host.host.call("vote", { option: option.id }))
    .then(() => {
      state = withChoice(state, option.id);
      render();
    })
    .catch((error) => {
      status.textContent = text.refused(error?.code || "internal");
    });
}

function render() {
  question.textContent = state.question;
  question.hidden = !state.ready;
  empty.hidden = state.ready && !state.closed;
  if (!state.ready) empty.textContent = text.away(deployerName);
  else if (state.closed) empty.textContent = text.closed;

  const mine = state.mode === "setup" ? myChoices(state, self) : [state.localVote].filter(Boolean);
  const playable = canWrite && canVote(state);
  options.replaceChildren(
    ...results(state).map((option) => {
      const row = element("div", "option");
      const button = element("button", "choice");
      button.type = "button";
      button.disabled = !playable;
      const chosen = mine.includes(option.id);
      if (chosen) button.classList.add("chosen");
      button.setAttribute("aria-pressed", chosen ? "true" : "false");
      button.setAttribute("aria-label", `${text.vote} ${option.text}: ${option.count}`);
      const label = element("span", "label", option.text);
      const count = element("span", "count", String(option.count));
      const bar = element("span", "bar");
      bar.style = `width:${option.percent}%`;
      button.append(label, count);
      const track = element("span", "track");
      track.append(bar);
      button.addEventListener("click", () => press(option));
      row.append(button, track);
      return row;
    })
  );

  if (!state.ready) {
    status.textContent = "";
    status.hidden = true;
    return;
  }
  status.hidden = false;
  if (!canWrite) {
    status.textContent = text.readOnly;
  } else if (state.closed) {
    status.textContent = text.closed;
  } else if (mine.length > 0) {
    const names = mine
      .map((id) => state.options.find((option) => option.id === id)?.text ?? id)
      .join(", ");
    status.textContent = `${text.voted(names)} · ${text.voters(voterCount(state))}`;
  } else if (state.mode === "setup") {
    status.textContent = `${state.multiple ? text.pickMany : text.pickOne} · ${text.voters(voterCount(state))}`;
  } else {
    status.textContent = text.voters(voterCount(state));
  }
  if (!state.closed && state.endsAt !== null) {
    status.textContent += ` ${text.ends(Math.ceil(remainingMs(state) / 60_000))}`;
  }
}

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
const checkpoints = createCheckpointer(host, (own) => checkpointEntries(own));
host.setUpdateListener(
  checkpoints.listen((update) => {
    state = reduce(state, update, deployer, deployerIsBot);
    scheduleRender();
  }),
);
checkpoints.watch();

render();

function previewHost() {
  return {
    selfAddr: "preview-you",
    selfName: "",
    yappers: { api: 1, context: "dm", canWrite: true, deployer: "preview-sender", deployerName: "Ada" },
    sendUpdate() {},
    setUpdateListener() {
      return Promise.resolve();
    },
  };
}

function seedPreview() {
  const sender = "preview-sender";
  const deliver = (payload, addr, sequence) =>
    (state = reduce(state, { payload, yappers: { sender: { addr, device: "d" }, sequence } }, sender));
  deliver({ yappersSetup: { question: "Where should we meet?", options: ["Library", "Cafe", "Park"], mode: "single" } }, sender, 1);
  deliver({ v: 1, kind: "vote", choices: ["o1"], at: 1 }, "preview-ada", 1);
  deliver({ v: 1, kind: "vote", choices: ["o0"], at: 1 }, "preview-emre", 1);
  deliver({ v: 1, kind: "vote", choices: ["o1"], at: 1 }, "preview-you", 1);
}
