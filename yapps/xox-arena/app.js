// MIT License. Copyright (c) 2026 Yappers contributors.
//
// XOX Arena: whoever sent it hosts it. A bot referees in its own process; a
// person who sent it referees from the one device that sent it
// (`webxdc.yappers.isHost`). Joins and moves are
// requests; the deployer's "board" update is the only game state this page
// accepts, so no player can forge a win.

import {
  boardPayload,
  createAgain,
  createJoin,
  createMove,
  initialState,
  isRequest,
  markJoined,
  playable,
  reduce,
  refereeApply,
  refereeInitial,
  selfSeat,
  updateSender,
} from "./logic.js";
import { checkpointEntries, refereeResume } from "./logic.js";
import { createCheckpointer } from "./checkpoint.js";

const COPY = {
  en: {
    refused: "The board changed. Your move wasn’t accepted.",
    pending: "Waiting for the referee…",
    waiting: "Waiting for a second player…",
    you: "You",
    hostLabel: "Host",
    title: "XOX Arena",
    subtitle: "Whoever sent it referees; nobody can forge a win.",
    away: (name) => `${name}'s Yapp host is offline. It continues when they are back.`,
    someone: "The sender",
    hosting: "You host this game: it moves on while you have it open.",
    watching: "You are watching this game.",
    again: "Play again",
    join: "Join game",
    joined: "You joined. The referee is setting the board.",
    yourTurn: (symbol) => `Your turn: ${symbol}`,
    turn: (symbol) => `The referee is waiting for ${symbol.toUpperCase()}.`,
    won: (symbol) => `${symbol.toUpperCase()} wins.`,
    draw: "It's a draw.",
    cell: (row, column, value) => `Row ${row}, column ${column}: ${value || "empty"}`,
    board: "XOX board",
    readOnly: "This chat is read only here.",
    sendFailed: "That move could not be sent. Try again.",
    preview: "Preview: open this app in Yappers to play.",
  },
  tr: {
    refused: "Tahta değişti. Hamlen kabul edilmedi.",
    pending: "Hakem bekleniyor…",
    waiting: "İkinci oyuncu bekleniyor…",
    you: "Sen",
    hostLabel: "Ev sahibi",
    title: "XOX Arena",
    subtitle: "Gönderen hakemlik yapar; kimse sahte bir galibiyet yazamaz.",
    away: (name) => `${name} adlı kişinin Yapp sunucusu çevrimdışı. Geri döndüğünde devam eder.`,
    someone: "Gönderen",
    hosting: "Bu oyunu sen yürütüyorsun: açık tuttuğun sürece ilerler.",
    watching: "Bu oyunu izliyorsun.",
    again: "Tekrar oyna",
    join: "Oyuna katıl",
    joined: "Katıldın. Hakem tahtayı hazırlıyor.",
    yourTurn: (symbol) => `Sıra sende: ${symbol}`,
    turn: (symbol) => `Hakem ${symbol.toUpperCase()} hamlesini bekliyor.`,
    won: (symbol) => `${symbol.toUpperCase()} kazandı.`,
    draw: "Berabere.",
    cell: (row, column, value) => `Satır ${row}, sütun ${column}: ${value || "boş"}`,
    board: "XOX tahtası",
    readOnly: "Bu sohbet burada salt okunur.",
    sendFailed: "Hamle gönderilemedi. Tekrar dene.",
    preview: "Önizleme: oynamak için bu uygulamayı Yappers'ta aç.",
  },
  de: {
    refused: "Das Brett hat sich geändert. Dein Zug wurde abgelehnt.",
    pending: "Warte auf den Schiedsrichter…",
    waiting: "Warte auf einen zweiten Spieler…",
    you: "Du",
    hostLabel: "Gastgeber",
    title: "XOX Arena",
    subtitle: "Wer es gesendet hat, ist Schiedsrichter; niemand kann einen Sieg fälschen.",
    away: (name) => `Der Yapp-Host von ${name} ist offline. Es geht weiter, sobald die Person zurück ist.`,
    someone: "Der Absender",
    hosting: "Du leitest dieses Spiel: Es geht weiter, solange du es offen hast.",
    watching: "Du schaust diesem Spiel zu.",
    again: "Noch mal spielen",
    join: "Mitspielen",
    joined: "Du bist dabei. Der Schiedsrichter stellt das Brett auf.",
    yourTurn: (symbol) => `Du bist dran: ${symbol}`,
    turn: (symbol) => `Der Schiedsrichter wartet auf ${symbol.toUpperCase()}.`,
    won: (symbol) => `${symbol.toUpperCase()} gewinnt.`,
    draw: "Unentschieden.",
    cell: (row, column, value) => `Reihe ${row}, Spalte ${column}: ${value || "leer"}`,
    board: "XOX-Brett",
    readOnly: "Dieser Chat ist hier schreibgeschützt.",
    sendFailed: "Der Zug konnte nicht gesendet werden. Versuch es noch einmal.",
    preview: "Vorschau: Öffne diese App in Yappers, um zu spielen.",
  },
  es: {
    refused: "El tablero cambió. No se aceptó tu jugada.",
    pending: "Esperando al árbitro…",
    waiting: "Esperando a otro jugador…",
    you: "Tú",
    hostLabel: "Anfitrión",
    title: "XOX Arena",
    subtitle: "Quien la envió hace de árbitro; nadie puede falsificar una victoria.",
    away: (name) => `El anfitrión de la Yapp de ${name} está desconectado. Seguirá cuando vuelva.`,
    someone: "Quien la envió",
    hosting: "Tú diriges esta partida: avanza mientras la tengas abierta.",
    watching: "Estás viendo esta partida.",
    again: "Jugar otra vez",
    join: "Unirse",
    joined: "Te uniste. El árbitro está preparando el tablero.",
    yourTurn: (symbol) => `Tu turno: ${symbol}`,
    turn: (symbol) => `El árbitro espera a ${symbol.toUpperCase()}.`,
    won: (symbol) => `Gana ${symbol.toUpperCase()}.`,
    draw: "Empate.",
    cell: (row, column, value) => `Fila ${row}, columna ${column}: ${value || "vacía"}`,
    board: "Tablero XOX",
    readOnly: "Este chat es de solo lectura aquí.",
    sendFailed: "No se pudo enviar la jugada. Inténtalo de nuevo.",
    preview: "Vista previa: abre esta app en Yappers para jugar.",
  },
  fr: {
    refused: "Le plateau a changé. Ton coup a été refusé.",
    pending: "En attente de l’arbitre…",
    waiting: "En attente du deuxième joueur…",
    you: "Toi",
    hostLabel: "Hôte",
    title: "XOX Arena",
    subtitle: "Qui l'a envoyée arbitre ; personne ne peut truquer une victoire.",
    away: (name) => `L'hôte de la Yapp de ${name} est hors ligne. Elle reprendra à son retour.`,
    someone: "L'expéditeur",
    hosting: "Tu arbitres cette partie : elle avance tant que tu la gardes ouverte.",
    watching: "Tu regardes cette partie.",
    again: "Rejouer",
    join: "Rejoindre",
    joined: "Tu as rejoint. L'arbitre prépare le plateau.",
    yourTurn: (symbol) => `À toi : ${symbol}`,
    turn: (symbol) => `L'arbitre attend ${symbol.toUpperCase()}.`,
    won: (symbol) => `${symbol.toUpperCase()} gagne.`,
    draw: "Match nul.",
    cell: (row, column, value) => `Ligne ${row}, colonne ${column} : ${value || "vide"}`,
    board: "Plateau XOX",
    readOnly: "Cette discussion est en lecture seule ici.",
    sendFailed: "Le coup n'a pas pu être envoyé. Réessaie.",
    preview: "Aperçu : ouvre cette appli dans Yappers pour jouer.",
  },
  "pt-BR": {
    refused: "O tabuleiro mudou. Sua jogada foi recusada.",
    pending: "Aguardando o árbitro…",
    waiting: "Aguardando outro jogador…",
    you: "Você",
    hostLabel: "Anfitrião",
    title: "XOX Arena",
    subtitle: "Quem enviou é o juiz; ninguém consegue forjar uma vitória.",
    away: (name) => `O host do Yapp de ${name} está offline. Ele continua quando a pessoa voltar.`,
    someone: "Quem enviou",
    hosting: "Você conduz este jogo: ele avança enquanto você o mantém aberto.",
    watching: "Você está assistindo a este jogo.",
    again: "Jogar de novo",
    join: "Entrar no jogo",
    joined: "Você entrou. O juiz está preparando o tabuleiro.",
    yourTurn: (symbol) => `Sua vez: ${symbol}`,
    turn: (symbol) => `O juiz está esperando ${symbol.toUpperCase()}.`,
    won: (symbol) => `${symbol.toUpperCase()} venceu.`,
    draw: "Empate.",
    cell: (row, column, value) => `Linha ${row}, coluna ${column}: ${value || "vazia"}`,
    board: "Tabuleiro XOX",
    readOnly: "Esta conversa é somente leitura aqui.",
    sendFailed: "Não foi possível enviar a jogada. Tente de novo.",
    preview: "Prévia: abra este app no Yappers para jogar.",
  },
};

/// How long a request may wait for the host's answer before the page says the host is away.
const AWAY_AFTER_MS = 4_000;
/// How long a page on a fresh instance waits for a stored log that may still come.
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

/// How long a join waits for a seat before the button comes back.
const JOIN_RETRY_MS = 6000;

const live = Boolean(window.webxdc);
const host = window.webxdc ?? previewHost();
const deployer = stringOrEmpty(host.yappers?.deployer);
const deployerName = stringOrEmpty(host.yappers?.deployerName).trim() || text.someone;
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;
const identity = {
  addr: host.selfAddr || "local",
  name: host.selfName || "",
};
/// This page is the referee: the host says this exact device sent the arena. A sibling
/// device of the sender is a player or a viewer like anyone else.
const hosting = live && canWrite && host.yappers?.isHost === true;

let state = initialState();
let referee = refereeInitial();
let published = null;
let replayed = false;
let pendingSince = null;
let requestedMove = null;
let notice = "";
/// The round this page already asked to play again after.
let againAsked = null;
if (!live) seedPreview();

const title = document.getElementById("title");
const subtitle = document.getElementById("subtitle");
const preview = document.getElementById("preview");
const status = document.getElementById("status");
const boardNode = document.getElementById("board");
const join = document.getElementById("join");
const again = document.getElementById("again");

title.textContent = text.title;
subtitle.textContent = text.subtitle;
preview.textContent = text.preview;
preview.hidden = live;
join.textContent = text.join;
again.textContent = text.again;
boardNode.setAttribute("aria-label", text.board);

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function send(payload, summary) {
  if (!canWrite) return false;
  try {
    host.sendUpdate(payload, summary);
  } catch (_) {
    notice = text.sendFailed;
    render();
    return false;
  }
  return true;
}

/// A member's request waits for the host's next board; past a few seconds the host is away.
function request(payload, summary) {
  if (!send(payload, summary)) return false;
  notice = "";
  if (payload.kind === "move") requestedMove = payload;
  if (!hosting && pendingSince === null) {
    pendingSince = Date.now();
    const timer = setTimeout(scheduleRender, AWAY_AFTER_MS + 50);
    timer?.unref?.();
  }
  return true;
}

function hostAway() {
  if (hosting) return false;
  if (!state.ready) return true;
  return pendingSince !== null && Date.now() - pendingSince >= AWAY_AFTER_MS;
}

/// The referee publishes a board only when it differs from the last one it published.
function publish() {
  if (!hosting || !replayed) return;
  const next = boardPayload(referee);
  const key = JSON.stringify(next);
  if (key === published) return;
  if (send(next, `${identity.name || text.title} · ${text.title}`)) published = key;
}

function render() {
  const mine = selfSeat(state, identity.addr);
  join.hidden = !live || !canWrite || Boolean(mine) || state.localJoin;
  again.hidden = !live || !canWrite || !mine || !state.result || againAsked === state.round;
  const waiting = !state.seats.x || !state.seats.o;
  const phase = state.result === "draw" ? text.draw : state.result ? text.won(state.result)
    : !state.ready ? "" : mine === state.turn && canWrite && !requestedMove
      ? text.yourTurn(mine) : !waiting && !requestedMove ? text.turn(state.turn) : "";
  const message = [
    notice, phase, state.ready && waiting && !state.result && text.waiting,
    hosting ? text.hosting : `${text.hostLabel} · ${deployerName}`,
    !canWrite && text.readOnly,
    mine ? `${text.you} · ${mine.toUpperCase()}` : state.localJoin ? text.joined : text.watching,
    hostAway() ? text.away(deployerName) : (requestedMove || againAsked === state.round) && text.pending,
    !again.hidden && text.again,
  ].filter(Boolean).join("\n");
  if (status.textContent !== message) status.textContent = message;

  const canPlay = live && canWrite && playable(state, identity.addr) && (!requestedMove || hostAway());
  const focus = [...boardNode.children].indexOf(document.activeElement);
  boardNode.replaceChildren(
    ...state.board.map((value, cell) => {
      const button = element("button", "cell", value ? value.toUpperCase() : "");
      button.type = "button";
      button.disabled = !canPlay || Boolean(value);
      if (value) button.classList.add(value);
      button.setAttribute("aria-label", text.cell(Math.floor(cell / 3) + 1, (cell % 3) + 1, value));
      button.addEventListener("click", () => {
        const move = createMove(state, cell);
        if (canPlay && move && request(move, `${identity.name || "Player"} · ${text.title}`)) render();
      });
      return button;
    }),
  );
  if (focus >= 0 && !boardNode.children[focus].disabled) boardNode.children[focus].focus();
}

function sendJoin() {
  if (!live || !canWrite || state.localJoin) return;
  if (request(createJoin(), `${identity.name || "Player"} · ${text.title}`)) {
    state = markJoined(state);
    render();
    // A join the referee did not grant (both seats are held by players who are still here) leaves
    // the button back, so asking again later, once a seat has gone idle, is possible.
    const retry = setTimeout(() => {
      if (selfSeat(state, identity.addr)) return;
      state = { ...state, localJoin: false };
      pendingSince = null;
      scheduleRender();
    }, JOIN_RETRY_MS);
    retry?.unref?.();
  }
}

join.addEventListener("click", sendJoin);

again.addEventListener("click", () => {
  if (!live || !canWrite || !state.result || !selfSeat(state, identity.addr)) return;
  if (request(createAgain(state), `${identity.name || "Player"} · ${text.title}`)) {
    againAsked = state.round;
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
const checkpoints = createCheckpointer(host, (own) => checkpointEntries(own, state));
host.setUpdateListener(
  checkpoints.listen((update) => {
    const payload = update?.payload ?? update;
    const sender = updateSender(update);
    if (deployer && sender === deployer && payload?.kind === "board") {
      pendingSince = null;
      if (requestedMove && payload.round === requestedMove.round && Array.isArray(payload.board)) {
        notice = payload.board[requestedMove.cell] === selfSeat(state, identity.addr) ? "" : text.refused;
      }
      requestedMove = null;
      if (hosting) {
        published = JSON.stringify(boardPayload(reduce(initialState(), update, deployer)));
        // Its own board: the requests a checkpoint released are in it.
        referee = refereeResume(referee, payload);
      }
    }
    state = reduce(state, update, deployer);
    if (hosting && isRequest(payload)) {
      referee = refereeApply(referee, payload, sender, Date.now());
    }
    noteReplay(update);
    if (hosting) publish();
    if (replayed) autoJoin();
    scheduleRender();
  }),
);
checkpoints.watch();

// The host answers `setUpdateListener` at once and delivers the stored log
// after it, each update naming the newest stored serial. The referee publishes,
// and the page joins, only once the log is in: a reopen never publishes a stale
// or empty board, and a seated player never asks for a seat again. A fresh
// instance has no log: a short wait stands in for it.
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

let autoJoined = false;
/// Opening the arena takes a free seat; with both seats taken the page watches.
function autoJoin() {
  if (autoJoined || !live || !canWrite || state.localJoin) return;
  autoJoined = true;
  if (selfSeat(state, identity.addr)) return;
  if (state.ready && state.seats.x && state.seats.o) return;
  sendJoin();
}

render();
setTimeout(() => {
  if (replaying) return;
  replayed = true;
  if (hosting) publish();
  autoJoin();
  scheduleRender();
}, REPLAY_WAIT_MS);

function previewHost() {
  return {
    selfAddr: "preview-you",
    selfName: "",
    yappers: { api: 1, context: "dm", canWrite: true, deployer: "preview-bot" },
    sendUpdate() {},
    setUpdateListener() {
      return Promise.resolve();
    },
  };
}

function seedPreview() {
  const bot = "preview-bot";
  state = reduce(
    state,
    {
      payload: {
        v: 1,
        kind: "board",
        board: ["x", null, "o", null, "x", null, null, "o", null],
        seats: { x: identity.addr, o: bot },
        turn: "x",
        round: 0,
      },
      yappers: { sender: { addr: bot } },
    },
    bot
  );
}
