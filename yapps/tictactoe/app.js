// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Tic-tac-toe for two players. Joins, moves and rematch votes are operations;
// the board is derived from the host-verified sender metadata and a causal
// chain, so a spectator cannot move and delivery order does not fork the game.

import {
  createJoin,
  createMove,
  createRematch,
  derive,
  displayName,
  exportState,
  hasVoted,
  initialState,
  reduce,
} from "./logic.js";
import { checkpointEntries } from "./logic.js";
import { createCheckpointer } from "./checkpoint.js";

const COPY = {
  en: {
    syncing: "Joining…",
    noPresence: "Live presence is off. Moves still work.",
    unavailable: "Check your connection and reopen the chat.",
    full: "The live session is full.",
    busy: "A call is in progress.",
    title: "Tic-tac-toe",
    subtitle: "Two players, one board. Everyone else watches.",
    you: "You",
    waiting: "Waiting for a second player…",
    watching: "You are watching this game.",
    yourTurn: (symbol) => `Your turn: ${symbol}`,
    turn: (name, symbol) => `${name}'s turn: ${symbol}`,
    won: (name, symbol) => `${name} wins as ${symbol}.`,
    draw: "It's a draw.",
    legend: (x, o) => `X ${x} · O ${o}`,
    rematch: "Rematch",
    rematchWaiting: "Waiting for the other player…",
    rematchVoted: "Your rematch vote is in.",
    cell: (row, column, value) =>
      `Row ${row}, column ${column}: ${value || "empty"}`,
    readOnly: "This chat is read only here.",
    sendFailed: "That move could not be sent. Try again.",
    preview: "Preview — open this app in Yappers to play with someone.",
    joinLabel: "Join game",
    opponentHere: "Your opponent has the game open.",
  },
  tr: {
    syncing: "Katılınıyor…",
    noPresence: "Canlı durum kapalı. Hamleler iletilir.",
    unavailable: "Bağlantını kontrol edip sohbeti yeniden aç.",
    full: "Canlı oturum dolu.",
    busy: "Bir görüşme sürüyor.",
    title: "XOX",
    subtitle: "İki oyuncu, tek tahta. Herkes izler.",
    you: "Sen",
    waiting: "İkinci oyuncu bekleniyor…",
    watching: "Bu oyunu izliyorsun.",
    yourTurn: (symbol) => `Sıra sende: ${symbol}`,
    turn: (name, symbol) => `Sıra ${name}: ${symbol}`,
    won: (name, symbol) => `${name} ${symbol} olarak kazandı.`,
    draw: "Berabere.",
    legend: (x, o) => `X ${x} · O ${o}`,
    rematch: "Yeniden oyna",
    rematchWaiting: "Diğer oyuncu bekleniyor…",
    rematchVoted: "Yeniden oynama oyun kaydedildi.",
    cell: (row, column, value) =>
      `${row}. satır, ${column}. sütun: ${value || "boş"}`,
    readOnly: "Bu sohbet burada salt okunur.",
    sendFailed: "Bu hamle gönderilemedi. Tekrar dene.",
    preview: "Önizleme — biriyle oynamak için bu uygulamayı Yappers'ta aç.",
    joinLabel: "Oyuna katıl",
    opponentHere: "Rakibin oyunu açmış.",
  },
  de: {
    syncing: "Beitritt läuft…",
    noPresence: "Live-Status aus. Züge funktionieren weiterhin.",
    unavailable: "Prüfe die Verbindung und öffne den Chat erneut.",
    full: "Die Live-Sitzung ist voll.",
    busy: "Ein Anruf läuft.",
    title: "Tic-Tac-Toe",
    subtitle: "Zwei Spieler, ein Brett. Alle anderen schauen zu.",
    you: "Du",
    waiting: "Warte auf einen zweiten Spieler…",
    watching: "Du schaust diesem Spiel zu.",
    yourTurn: (symbol) => `Du bist dran: ${symbol}`,
    turn: (name, symbol) => `${name} ist dran: ${symbol}`,
    won: (name, symbol) => `${name} gewinnt als ${symbol}.`,
    draw: "Unentschieden.",
    legend: (x, o) => `X ${x} · O ${o}`,
    rematch: "Revanche",
    rematchWaiting: "Warte auf den anderen Spieler…",
    rematchVoted: "Deine Stimme für eine Revanche ist abgegeben.",
    cell: (row, column, value) =>
      `Reihe ${row}, Spalte ${column}: ${value || "leer"}`,
    readOnly: "Dieser Chat ist hier schreibgeschützt.",
    sendFailed: "Dieser Zug konnte nicht gesendet werden. Versuch es noch einmal.",
    preview: "Vorschau — öffne diese App in Yappers, um mit jemandem zu spielen.",
    joinLabel: "Mitspielen",
    opponentHere: "Dein Gegner hat das Spiel geöffnet.",
  },
  es: {
    syncing: "Entrando…",
    noPresence: "Presencia en vivo desactivada. Puedes seguir jugando.",
    unavailable: "Revisa tu conexión y vuelve a abrir el chat.",
    full: "La sesión en vivo está llena.",
    busy: "Hay una llamada en curso.",
    title: "Tres en raya",
    subtitle: "Dos jugadores, un tablero. Los demás miran.",
    you: "Tú",
    waiting: "Esperando a un segundo jugador…",
    watching: "Estás viendo esta partida.",
    yourTurn: (symbol) => `Te toca: ${symbol}`,
    turn: (name, symbol) => `Le toca a ${name}: ${symbol}`,
    won: (name, symbol) => `${name} gana con ${symbol}.`,
    draw: "Empate.",
    legend: (x, o) => `X ${x} · O ${o}`,
    rematch: "Revancha",
    rematchWaiting: "Esperando al otro jugador…",
    rematchVoted: "Tu voto para la revancha está enviado.",
    cell: (row, column, value) =>
      `Fila ${row}, columna ${column}: ${value || "vacía"}`,
    readOnly: "Este chat es de solo lectura aquí.",
    sendFailed: "No se pudo enviar esa jugada. Inténtalo de nuevo.",
    preview: "Vista previa — abre esta app en Yappers para jugar con alguien.",
    joinLabel: "Unirse a la partida",
    opponentHere: "Tu rival tiene la partida abierta.",
  },
  fr: {
    syncing: "Connexion…",
    noPresence: "Présence en direct désactivée. Les coups restent possibles.",
    unavailable: "Vérifie ta connexion et rouvre la discussion.",
    full: "La session en direct est complète.",
    busy: "Un appel est en cours.",
    title: "Morpion",
    subtitle: "Deux joueurs, une grille. Les autres regardent.",
    you: "Toi",
    waiting: "En attente d'un second joueur…",
    watching: "Tu regardes cette partie.",
    yourTurn: (symbol) => `À toi : ${symbol}`,
    turn: (name, symbol) => `Au tour de ${name} : ${symbol}`,
    won: (name, symbol) => `${name} gagne avec les ${symbol}.`,
    draw: "Match nul.",
    legend: (x, o) => `X ${x} · O ${o}`,
    rematch: "Revanche",
    rematchWaiting: "En attente de l'autre joueur…",
    rematchVoted: "Ton vote pour une revanche est envoyé.",
    cell: (row, column, value) =>
      `Ligne ${row}, colonne ${column} : ${value || "vide"}`,
    readOnly: "Cette discussion est en lecture seule ici.",
    sendFailed: "Ce coup n'a pas pu être envoyé. Réessaie.",
    preview: "Aperçu — ouvre cette appli dans Yappers pour jouer avec quelqu'un.",
    joinLabel: "Rejoindre la partie",
    opponentHere: "Ton adversaire a la partie ouverte.",
  },
  "pt-BR": {
    syncing: "Entrando…",
    noPresence: "Presença ao vivo desativada. As jogadas continuam.",
    unavailable: "Verifique sua conexão e reabra a conversa.",
    full: "A sessão ao vivo está lotada.",
    busy: "Há uma chamada em andamento.",
    title: "Jogo da velha",
    subtitle: "Dois jogadores, um tabuleiro. Os outros assistem.",
    you: "Você",
    waiting: "Esperando um segundo jogador…",
    watching: "Você está assistindo a esta partida.",
    yourTurn: (symbol) => `Sua vez: ${symbol}`,
    turn: (name, symbol) => `Vez de ${name}: ${symbol}`,
    won: (name, symbol) => `${name} venceu com ${symbol}.`,
    draw: "Deu velha: empate.",
    legend: (x, o) => `X ${x} · O ${o}`,
    rematch: "Revanche",
    rematchWaiting: "Esperando o outro jogador…",
    rematchVoted: "Seu voto de revanche foi enviado.",
    cell: (row, column, value) =>
      `Linha ${row}, coluna ${column}: ${value || "vazia"}`,
    readOnly: "Esta conversa é somente leitura aqui.",
    sendFailed: "Não foi possível enviar essa jogada. Tente de novo.",
    preview: "Prévia — abra este app no Yappers para jogar com alguém.",
    joinLabel: "Entrar no jogo",
    opponentHere: "Seu adversário está com o jogo aberto.",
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

document.documentElement.lang = locale;
document.title = text.title;

const identity = {
  addr: host.selfAddr || "local",
  name: host.selfName || text.you,
};
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;

let state = initialState();
if (!live) seedPreview();

const title = document.getElementById("title");
const subtitle = document.getElementById("subtitle");
const preview = document.getElementById("preview");
const status = document.getElementById("status");
const legend = document.getElementById("legend");
const boardNode = document.getElementById("board");
const rematch = document.getElementById("rematch");
const presence = document.getElementById("presence");

title.textContent = text.title;
subtitle.textContent = text.subtitle;
preview.textContent = text.preview;
preview.hidden = live;
rematch.textContent = text.rematch;
boardNode.setAttribute("aria-label", text.title);

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function joinIfNeeded() {
  if (!live || !canWrite) return;
  const joined = state.base?.players.some((p) => p.addr === identity.addr) ||
    Object.values(state.joins).some((join) => join.by === identity.addr);
  if (!joined) send(createJoin(identity));
}

function playerName(player) {
  return live ? displayName(player.name, player.addr) : player.name;
}

function render() {
  const game = derive(state);
  const x = game.players[0] ? playerName(game.players[0]) : "—";
  const o = game.players[1] ? playerName(game.players[1]) : "—";
  legend.textContent = text.legend(x, o);

  const selfIsPlayer = game.players.some((player) => player.addr === identity.addr);
  let phase;
  if (game.winner) {
    const winner = game.players[game.winner === "X" ? 0 : 1];
    phase = text.won(
      winner ? playerName(winner) : game.winner,
      game.winner,
    );
  } else if (game.draw) {
    phase = text.draw;
  } else if (game.players.length < 2) {
    phase = selfIsPlayer || !canWrite ? text.waiting : text.syncing;
  } else if (canWrite && game.nextAddr === identity.addr) {
    phase = text.yourTurn(game.played % 2 === 0 ? "X" : "O");
  } else {
    const next = game.players[game.played % 2];
    phase = text.turn(
      playerName(next),
      game.played % 2 === 0 ? "X" : "O",
    );
  }

  const playable =
    canWrite && game.active && game.nextAddr === identity.addr;
  const focus = [...boardNode.children].indexOf(document.activeElement);
  boardNode.replaceChildren(
    ...game.board.map((value, cell) => {
      const button = element("button", "cell", value ?? "");
      button.type = "button";
      button.disabled = !playable || Boolean(value);
      if (value) button.classList.add(value === "X" ? "x" : "o");
      button.setAttribute(
        "aria-label",
        text.cell(Math.floor(cell / 3) + 1, (cell % 3) + 1, value),
      );
      button.addEventListener("click", () => {
        const move = createMove(game, cell, identity);
        if (move) send(move);
      });
      return button;
    }),
  );
  if (focus >= 0 && !boardNode.children[focus].disabled) boardNode.children[focus].focus();

  const opponent = game.players.find((player) => player.addr !== identity.addr);
  const here =
    selfIsPlayer && opponent && Date.now() - (seenAt.get(opponent.addr) ?? 0) < PRESENCE_MS;
  const presenceText = presenceError || (here ? text.opponentHere : "");
  if (presence.textContent !== presenceText) presence.textContent = presenceText;
  presence.hidden = !presenceText;

  const finished = Boolean(game.winner || game.draw);
  rematch.hidden = !finished || game.players.length < 2 || !selfIsPlayer || !canWrite;
  const voted = hasVoted(state, game.round, identity.addr);
  rematch.disabled = !canWrite || !selfIsPlayer || voted;
  rematch.textContent = voted ? text.rematchWaiting : text.rematch;
  const seat = game.players.findIndex((player) => player.addr === identity.addr);
  const message = [
    phase, !canWrite && text.readOnly,
    selfIsPlayer ? `${text.you} · ${seat === 0 ? "X" : "O"}` : game.players.length === 2 && text.watching,
    !rematch.hidden && rematch.textContent,
  ].filter(Boolean).join("\n");
  if (status.textContent !== message) status.textContent = message;
}

function send(operation) {
  if (!canWrite) return false;
  try {
    host.sendUpdate(operation, `${identity.name} · ${text.title}`);
  } catch (_) {
    status.textContent = text.sendFailed;
    return false;
  }
  state = reduce(state, {
    payload: operation,
    yappers: { sender: { addr: identity.addr } },
  });
  render();
  return true;
}

rematch.addEventListener("click", () => {
  const vote = createRematch(derive(state), state, identity);
  if (vote) send(vote);
});

// A replay can deliver thousands of updates in one turn; paint once per frame
// so the work stays linear in the history size.
let pendingFrame = null;
function scheduleRender() {
  if (pendingFrame !== null) return;
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = null;
    render();
  });
}

// The sequence is the author's, not this receiver's arrival order, so an
// update with a lower sequence can still be new. The reducer applies every
// operation idempotently; a replayed operation changes nothing.
// Yappers checkpoints (`checkpoint.js`): a checkpoint part reaches the handler as the operations
// it carries, and a share that is nearly full sends one.
const checkpoints = createCheckpointer(host, (own) => checkpointEntries(own, state));
host.setUpdateListener(
  checkpoints.listen((update) => {
    state = reduce(state, update);
    scheduleRender();
  }),
);
checkpoints.watch();

// A room compacts from what `exportState` hands the host; the first update of
// a carried room then restores the board (`reduce` reads `update.yappers.carry`).
// The host's `webxdc.yappers` is frozen; `exportState` is its one setter.
try {
  if (host.yappers) host.yappers.exportState = () => exportState(state);
} catch (_) {}

// Realtime only says who has the game open. Moves never ride it: without it
// (a refused join, an old host) the game plays exactly the same.
const PRESENCE_MS = 12_000;
const seenAt = new Map();
let presenceError = "";
function refused(error) {
  presenceError = [text.noPresence, error && (error?.reason === "busy" ? text.busy : error?.reason === "full" ? text.full : text.unavailable)].filter(Boolean).join(" ");
  scheduleRender();
}

function startPresence() {
  if (!live) return;
  if (typeof host.joinRealtimeChannel !== "function") return refused();
  let channel;
  try {
    channel = host.joinRealtimeChannel();
  } catch (error) {
    return refused(error);
  }
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  channel.setListener((data) => {
    try {
      const beat = JSON.parse(decoder.decode(data));
      if (beat && typeof beat.here === "string" && beat.here.length <= 128) {
        seenAt.set(beat.here, Date.now());
        scheduleRender();
      }
    } catch (_) {}
  });
  const beat = () => {
    try {
      channel.send(encoder.encode(JSON.stringify({ here: identity.addr })));
    } catch (_) {}
  };
  Promise.resolve(channel.joined).then(
    () => {
      beat();
      setInterval(() => {
        beat();
        for (const [addr, at] of seenAt) {
          if (Date.now() - at >= PRESENCE_MS) {
            seenAt.delete(addr);
            scheduleRender();
          }
        }
      }, PRESENCE_MS / 3)?.unref?.();
    },
    refused,
  );
}

render();
setTimeout(joinIfNeeded, 0);
startPresence();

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

function seedPreview() {
  const now = Date.now() - 120_000;
  const ada = { addr: "preview-ada", name: "Ada" };
  const you = { addr: identity.addr, name: identity.name };
  let joins = initialState();
  joins = reduce(joins, {
    payload: createJoin(you, now),
    yappers: { sender: { addr: you.addr } },
  });
  joins = reduce(joins, {
    payload: createJoin(ada, now + 1),
    yappers: { sender: { addr: ada.addr } },
  });
  state = joins;
  for (const [index, [addr, cell]] of [
    [you.addr, 0],
    [ada.addr, 1],
    [you.addr, 4],
    [ada.addr, 2],
  ].entries()) {
    const person = addr === you.addr ? you : ada;
    const move = createMove(derive(state), cell, person, now + 2 + index);
    if (move) {
      state = reduce(state, { payload: move, yappers: { sender: { addr } } });
    }
  }
}
