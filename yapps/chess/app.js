// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Chess for two players; everyone else watches. Seat claims, moves, draw
// offers, resignations and rematch votes are webxdc updates; logic.js turns
// them into one game on every peer, or follows the deployer bot's board when a
// referee bot brought the game. Only a deployer the host marks as a bot account
// (`webxdc.yappers.deployerIsBot`, ADR 0069) is a referee: a person who sent the
// game plays it from moves like everyone else, and their board updates count for
// nothing.

import {
  colorOf,
  createDrawAccept,
  createDrawOffer,
  createMove,
  createRematch,
  createResign,
  createSit,
  derive,
  displayName,
  exportState,
  hasVoted,
  initialState,
  moveUci,
  reduce,
  seatOf,
  squareName,
} from "./logic.js";
import { checkpointEntries } from "./logic.js";
import { createCheckpointer } from "./checkpoint.js";

const PIECES = {
  en: { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" },
  tr: { k: "şah", q: "vezir", r: "kale", b: "fil", n: "at", p: "piyon" },
  de: { k: "König", q: "Dame", r: "Turm", b: "Läufer", n: "Springer", p: "Bauer" },
  es: { k: "rey", q: "dama", r: "torre", b: "alfil", n: "caballo", p: "peón" },
  fr: { k: "roi", q: "dame", r: "tour", b: "fou", n: "cavalier", p: "pion" },
  "pt-BR": { k: "rei", q: "dama", r: "torre", b: "bispo", n: "cavalo", p: "peão" },
};

const COPY = {
  en: {
    unconfirmed: "No reply from the referee. Check the board and try again.",
    refLabel: "Referee",
    illegal: "That move is unavailable. Choose a highlighted square.",
    title: "Chess",
    subtitle: "Two players, one board. Everyone else watches.",
    you: "You",
    white: "White",
    black: "Black",
    empty: "empty",
    open: "open seat",
    board: "Chess board",
    playWhite: "Play White",
    playBlack: "Play Black",
    pickSide: "Pick a side to play.",
    waitingOpponent: "Waiting for an opponent…",
    waitingReferee: "Waiting for the referee…",
    joinSent: "Seat request sent. The referee is seating players.",
    watching: "You are watching this game.",
    yourMove: (color) => `Your move (${color}).`,
    theirMove: (name, color) => `Waiting for ${name} (${color}).`,
    toMove: (color) => `${color} to move.`,
    check: " Check!",
    checkmate: (color) => `Checkmate. ${color} wins.`,
    stalemate: "Stalemate. It's a draw.",
    repetition: "Draw by threefold repetition.",
    fifty: "Draw by the fifty-move rule.",
    material: "Draw: neither side can mate.",
    resigned: (loser, winner) => `${loser} resigned. ${winner} wins.`,
    agreed: "Draw agreed.",
    resign: "Resign",
    resignConfirm: "Tap again to resign",
    cancel: "Cancel",
    offerDraw: "Offer a draw",
    drawOffered: "Draw offered",
    acceptDraw: "Accept the draw",
    opponentOffers: "Your opponent offers a draw.",
    rematch: "Rematch",
    rematchVoted: "Waiting for the other player…",
    history: "Moves",
    noMoves: "No moves yet.",
    promote: "Promote to",
    square: (name, piece) => `${name}, ${piece}`,
    pieceName: (color, type) => `${color === "w" ? "white" : "black"} ${PIECES.en[type]}`,
    selected: "selected",
    target: "possible move",
    lastMove: "last move",
    readOnly: "This chat is read only here.",
    sendFailed: "That could not be sent. Try again.",
    preview: "Preview — open this app in Yappers to play with someone.",
    round: (n) => `Game ${n}`,
  },
  tr: {
    unconfirmed: "Hakem yanıt vermedi. Tahtayı kontrol edip tekrar dene.",
    refLabel: "Hakem",
    illegal: "Bu hamle yapılamaz. Vurgulanan bir kare seç.",
    title: "Satranç",
    subtitle: "İki oyuncu, tek tahta. Herkes izler.",
    you: "Sen",
    white: "Beyaz",
    black: "Siyah",
    empty: "boş",
    open: "boş koltuk",
    board: "Satranç tahtası",
    playWhite: "Beyazla oyna",
    playBlack: "Siyahla oyna",
    pickSide: "Oynamak için bir taraf seç.",
    waitingOpponent: "Rakip bekleniyor…",
    waitingReferee: "Hakem bekleniyor…",
    joinSent: "Koltuk isteği gönderildi. Hakem oyuncuları yerleştiriyor.",
    watching: "Bu oyunu izliyorsun.",
    yourMove: (color) => `Hamle sende (${color}).`,
    theirMove: (name, color) => `${name} bekleniyor (${color}).`,
    toMove: (color) => `Hamle sırası: ${color}.`,
    check: " Şah!",
    checkmate: (color) => `Şah mat. ${color} kazandı.`,
    stalemate: "Pat. Berabere.",
    repetition: "Üç kez tekrar: berabere.",
    fifty: "Elli hamle kuralı: berabere.",
    material: "Berabere: iki taraf da mat edemez.",
    resigned: (loser, winner) => `${loser} terk etti. ${winner} kazandı.`,
    agreed: "Beraberlikte anlaşıldı.",
    resign: "Terk et",
    resignConfirm: "Terk etmek için tekrar dokun",
    cancel: "Vazgeç",
    offerDraw: "Beraberlik teklif et",
    drawOffered: "Beraberlik teklif edildi",
    acceptDraw: "Beraberliği kabul et",
    opponentOffers: "Rakibin beraberlik teklif ediyor.",
    rematch: "Yeniden oyna",
    rematchVoted: "Diğer oyuncu bekleniyor…",
    history: "Hamleler",
    noMoves: "Henüz hamle yok.",
    promote: "Terfi:",
    square: (name, piece) => `${name}, ${piece}`,
    pieceName: (color, type) => `${color === "w" ? "beyaz" : "siyah"} ${PIECES.tr[type]}`,
    selected: "seçili",
    target: "olası hamle",
    lastMove: "son hamle",
    readOnly: "Bu sohbet burada salt okunur.",
    sendFailed: "Gönderilemedi. Tekrar dene.",
    preview: "Önizleme — biriyle oynamak için bu uygulamayı Yappers'ta aç.",
    round: (n) => `${n}. oyun`,
  },
  de: {
    unconfirmed: "Keine Antwort vom Schiedsrichter. Prüfe das Brett und versuche es erneut.",
    refLabel: "Schiedsrichter",
    illegal: "Dieser Zug ist nicht möglich. Wähle ein markiertes Feld.",
    title: "Schach",
    subtitle: "Zwei Spieler, ein Brett. Alle anderen schauen zu.",
    you: "Du",
    white: "Weiß",
    black: "Schwarz",
    empty: "leer",
    open: "freier Platz",
    board: "Schachbrett",
    playWhite: "Weiß spielen",
    playBlack: "Schwarz spielen",
    pickSide: "Wähle eine Seite zum Spielen.",
    waitingOpponent: "Warte auf einen Gegner…",
    waitingReferee: "Warte auf den Schiedsrichter…",
    joinSent: "Platzanfrage gesendet. Der Schiedsrichter verteilt die Plätze.",
    watching: "Du schaust diesem Spiel zu.",
    yourMove: (color) => `Du bist am Zug (${color}).`,
    theirMove: (name, color) => `Warte auf ${name} (${color}).`,
    toMove: (color) => `${color} ist am Zug.`,
    check: " Schach!",
    checkmate: (color) => `Schachmatt. ${color} gewinnt.`,
    stalemate: "Patt. Unentschieden.",
    repetition: "Remis durch dreifache Stellungswiederholung.",
    fifty: "Remis durch die 50-Züge-Regel.",
    material: "Remis: keine Seite kann mattsetzen.",
    resigned: (loser, winner) => `${loser} hat aufgegeben. ${winner} gewinnt.`,
    agreed: "Remis vereinbart.",
    resign: "Aufgeben",
    resignConfirm: "Zum Aufgeben noch einmal tippen",
    cancel: "Abbrechen",
    offerDraw: "Remis anbieten",
    drawOffered: "Remis angeboten",
    acceptDraw: "Remis annehmen",
    opponentOffers: "Dein Gegner bietet Remis an.",
    rematch: "Revanche",
    rematchVoted: "Warte auf den anderen Spieler…",
    history: "Züge",
    noMoves: "Noch keine Züge.",
    promote: "Umwandeln in",
    square: (name, piece) => `${name}, ${piece}`,
    pieceName: (color, type) => `${color === "w" ? "weiße" : "schwarze"}${type === "q" ? "" : "r"} ${PIECES.de[type]}`,
    selected: "ausgewählt",
    target: "möglicher Zug",
    lastMove: "letzter Zug",
    readOnly: "Dieser Chat ist hier schreibgeschützt.",
    sendFailed: "Das konnte nicht gesendet werden. Versuch es noch einmal.",
    preview: "Vorschau — öffne diese App in Yappers, um mit jemandem zu spielen.",
    round: (n) => `Partie ${n}`,
  },
  es: {
    unconfirmed: "El árbitro no respondió. Revisa el tablero e inténtalo de nuevo.",
    refLabel: "Árbitro",
    illegal: "Ese movimiento no es válido. Elige una casilla resaltada.",
    title: "Ajedrez",
    subtitle: "Dos jugadores, un tablero. Los demás miran.",
    you: "Tú",
    white: "Blancas",
    black: "Negras",
    empty: "vacía",
    open: "asiento libre",
    board: "Tablero de ajedrez",
    playWhite: "Jugar con blancas",
    playBlack: "Jugar con negras",
    pickSide: "Elige un bando para jugar.",
    waitingOpponent: "Esperando a un rival…",
    waitingReferee: "Esperando al árbitro…",
    joinSent: "Solicitud enviada. El árbitro está asignando los asientos.",
    watching: "Estás viendo esta partida.",
    yourMove: (color) => `Te toca mover (${color}).`,
    theirMove: (name, color) => `Esperando a ${name} (${color}).`,
    toMove: (color) => `Mueven ${color}.`,
    check: " ¡Jaque!",
    checkmate: (color) => `Jaque mate. Ganan ${color}.`,
    stalemate: "Rey ahogado. Tablas.",
    repetition: "Tablas por triple repetición.",
    fifty: "Tablas por la regla de los cincuenta movimientos.",
    material: "Tablas: ningún bando puede dar mate.",
    resigned: (loser, winner) => `${loser} abandonan. Ganan ${winner}.`,
    agreed: "Tablas de mutuo acuerdo.",
    resign: "Abandonar",
    resignConfirm: "Toca otra vez para abandonar",
    cancel: "Cancelar",
    offerDraw: "Ofrecer tablas",
    drawOffered: "Tablas ofrecidas",
    acceptDraw: "Aceptar tablas",
    opponentOffers: "Tu rival ofrece tablas.",
    rematch: "Revancha",
    rematchVoted: "Esperando al otro jugador…",
    history: "Jugadas",
    noMoves: "Aún no hay jugadas.",
    promote: "Coronar como",
    square: (name, piece) => `${name}, ${piece}`,
    pieceName: (color, type) => `${PIECES.es[type]} ${color === "w" ? (type === "q" || type === "r" ? "blanca" : "blanco") : type === "q" || type === "r" ? "negra" : "negro"}`,
    selected: "seleccionada",
    target: "jugada posible",
    lastMove: "última jugada",
    readOnly: "Este chat es de solo lectura aquí.",
    sendFailed: "No se pudo enviar. Inténtalo de nuevo.",
    preview: "Vista previa — abre esta app en Yappers para jugar con alguien.",
    round: (n) => `Partida ${n}`,
  },
  fr: {
    unconfirmed: "L’arbitre ne répond pas. Vérifie le plateau et réessaie.",
    refLabel: "Arbitre",
    illegal: "Ce coup est impossible. Choisis une case en surbrillance.",
    title: "Échecs",
    subtitle: "Deux joueurs, un échiquier. Les autres regardent.",
    you: "Toi",
    white: "Blancs",
    black: "Noirs",
    empty: "vide",
    open: "place libre",
    board: "Échiquier",
    playWhite: "Jouer les blancs",
    playBlack: "Jouer les noirs",
    pickSide: "Choisis un camp pour jouer.",
    waitingOpponent: "En attente d'un adversaire…",
    waitingReferee: "En attente de l'arbitre…",
    joinSent: "Demande envoyée. L'arbitre place les joueurs.",
    watching: "Tu regardes cette partie.",
    yourMove: (color) => `À toi de jouer (${color}).`,
    theirMove: (name, color) => `En attente de ${name} (${color}).`,
    toMove: (color) => `Trait aux ${color}.`,
    check: " Échec !",
    checkmate: (color) => `Échec et mat. Les ${color} gagnent.`,
    stalemate: "Pat. Partie nulle.",
    repetition: "Nulle par triple répétition.",
    fifty: "Nulle par la règle des cinquante coups.",
    material: "Nulle : aucun camp ne peut mater.",
    resigned: (loser, winner) => `Les ${loser} abandonnent. Les ${winner} gagnent.`,
    agreed: "Nulle par accord mutuel.",
    resign: "Abandonner",
    resignConfirm: "Touche encore pour abandonner",
    cancel: "Annuler",
    offerDraw: "Proposer la nulle",
    drawOffered: "Nulle proposée",
    acceptDraw: "Accepter la nulle",
    opponentOffers: "Ton adversaire propose la nulle.",
    rematch: "Revanche",
    rematchVoted: "En attente de l'autre joueur…",
    history: "Coups",
    noMoves: "Aucun coup pour l'instant.",
    promote: "Promouvoir en",
    square: (name, piece) => `${name}, ${piece}`,
    pieceName: (color, type) => `${PIECES.fr[type]} ${color === "w" ? (type === "q" || type === "r" ? "blanche" : "blanc") : "noir" + (type === "q" || type === "r" ? "e" : "")}`,
    selected: "sélectionnée",
    target: "coup possible",
    lastMove: "dernier coup",
    readOnly: "Cette discussion est en lecture seule ici.",
    sendFailed: "Ça n'a pas pu être envoyé. Réessaie.",
    preview: "Aperçu — ouvre cette appli dans Yappers pour jouer avec quelqu'un.",
    round: (n) => `Partie ${n}`,
  },
  "pt-BR": {
    unconfirmed: "O árbitro não respondeu. Confira o tabuleiro e tente de novo.",
    refLabel: "Árbitro",
    illegal: "Esse lance é inválido. Escolha uma casa destacada.",
    title: "Xadrez",
    subtitle: "Dois jogadores, um tabuleiro. Os outros assistem.",
    you: "Você",
    white: "Brancas",
    black: "Pretas",
    empty: "vazia",
    open: "lugar livre",
    board: "Tabuleiro de xadrez",
    playWhite: "Jogar de brancas",
    playBlack: "Jogar de pretas",
    pickSide: "Escolha um lado para jogar.",
    waitingOpponent: "Esperando um adversário…",
    waitingReferee: "Esperando o árbitro…",
    joinSent: "Pedido enviado. O árbitro está distribuindo os lugares.",
    watching: "Você está assistindo a esta partida.",
    yourMove: (color) => `Sua vez (${color}).`,
    theirMove: (name, color) => `Esperando ${name} (${color}).`,
    toMove: (color) => `Vez das ${color}.`,
    check: " Xeque!",
    checkmate: (color) => `Xeque-mate. ${color} vencem.`,
    stalemate: "Afogamento. Empate.",
    repetition: "Empate por tripla repetição.",
    fifty: "Empate pela regra dos cinquenta lances.",
    material: "Empate: nenhum lado consegue dar mate.",
    resigned: (loser, winner) => `${loser} abandonaram. ${winner} vencem.`,
    agreed: "Empate combinado.",
    resign: "Abandonar",
    resignConfirm: "Toque de novo para abandonar",
    cancel: "Cancelar",
    offerDraw: "Propor empate",
    drawOffered: "Empate proposto",
    acceptDraw: "Aceitar o empate",
    opponentOffers: "Seu adversário propõe empate.",
    rematch: "Revanche",
    rematchVoted: "Esperando o outro jogador…",
    history: "Lances",
    noMoves: "Nenhum lance ainda.",
    promote: "Promover a",
    square: (name, piece) => `${name}, ${piece}`,
    pieceName: (color, type) => `${PIECES["pt-BR"][type]} ${color === "w" ? (type === "k" || type === "b" || type === "n" ? "branco" : "branca") : type === "k" || type === "b" || type === "n" ? "preto" : "preta"}`,
    selected: "selecionada",
    target: "lance possível",
    lastMove: "último lance",
    readOnly: "Esta conversa é somente leitura aqui.",
    sendFailed: "Não foi possível enviar. Tente de novo.",
    preview: "Prévia — abra este app no Yappers para jogar com alguém.",
    round: (n) => `Partida ${n}`,
  },
};

function pickLocale(language) {
  const tag = String(language || "en").toLowerCase();
  if (tag.startsWith("pt")) return "pt-BR";
  const base = tag.split("-")[0];
  return Object.prototype.hasOwnProperty.call(COPY, base) ? base : "en";
}

// Text-style glyphs (U+FE0E), coloured by CSS, the same shape for both sides.
const GLYPHS = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const TEXT_STYLE = "︎";

const locale = pickLocale(globalThis.navigator?.language);
const text = COPY[locale];
const live = Boolean(window.webxdc);
const host = window.webxdc ?? previewHost();
const referee =
  host.yappers?.deployerIsBot === true &&
  typeof host.yappers.deployer === "string" &&
  host.yappers.deployer
    ? host.yappers.deployer
    : null;

document.documentElement.lang = locale;
document.title = text.title;

const identity = {
  addr: host.selfAddr || "local",
  name: host.selfName || text.you,
};
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;

let state = initialState();
if (!live) seedPreview();

const $ = (id) => document.getElementById(id);
const title = $("title");
const subtitle = $("subtitle");
const preview = $("preview");
const status = $("status");
const topSeat = $("seat-top");
const bottomSeat = $("seat-bottom");
const boardNode = $("board");
const promotion = $("promotion");
const promotionLabel = $("promotion-label");
const sitWhite = $("sit-w");
const sitBlack = $("sit-b");
const resign = $("resign");
const resignCancel = $("resign-cancel");
const draw = $("draw");
const rematch = $("rematch");
const historyTitle = $("history-title");
const historyList = $("history");

title.textContent = text.title;
subtitle.textContent = text.subtitle;
preview.textContent = text.preview;
preview.hidden = live;
sitWhite.textContent = text.playWhite;
sitBlack.textContent = text.playBlack;
resignCancel.textContent = text.cancel;
historyTitle.textContent = text.history;
promotionLabel.textContent = text.promote;
boardNode.setAttribute("aria-label", text.board);

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

// UI-only state.
let selected = null;
let focusSquare = 12; // e2
let pendingPromotion = null;
let resignArmed = false;
let joinSent = false;
let notice = "";
let pendingMove = null;
let flipped = null;
let game = derive(state);

// Sixty-four squares made once and updated in place, so keyboard focus stays
// on its square while updates arrive.
const squares = [];
for (let square = 0; square < 64; square += 1) {
  const button = element("button", "square");
  button.type = "button";
  button.addEventListener("click", () => activate(square));
  button.addEventListener("keydown", (event) => onSquareKey(square, event));
  button.addEventListener("focus", () => {
    focusSquare = square;
  });
  squares.push(button);
}

const promotionButtons = ["q", "r", "b", "n"].map((type) => {
  const button = element("button", "promote");
  button.type = "button";
  button.addEventListener("click", () => finishPromotion(type));
  button.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancelPromotion();
  });
  return { type, button };
});
$("promotion-choices").replaceChildren(...promotionButtons.map((entry) => entry.button));

function orientation() {
  return seatOf(game, identity.addr) === "b";
}

function colorName(color) {
  return color === "w" ? text.white : text.black;
}

function playerName(player) {
  if (!player) return null;
  if (player.addr === identity.addr) return text.you;
  return live ? displayName(player.name, player.addr) : player.name;
}

function legalFrom(square) {
  return game.legal.filter((move) => move.from === square);
}

function myTurn() {
  return canWrite && game.active && game.turnAddr === identity.addr;
}

function activate(square) {
  if (pendingPromotion) return;
  focusSquare = square;
  notice = "";
  if (!myTurn() || pendingMove) {
    selected = null;
    render();
    return;
  }
  const piece = game.position.board[square];
  if (selected !== null) {
    const moves = legalFrom(selected).filter((move) => move.to === square);
    if (moves.length > 1) {
      pendingPromotion = { from: selected, to: square };
      render();
      promotionButtons[0].button.focus();
      return;
    }
    if (moves.length === 1) {
      selected = null;
      const operation = createMove(game, moveUci(moves[0]), identity);
      if (operation) send(operation);
      render();
      return;
    }
  }
  if (selected !== null && square !== selected && (!piece || colorOf(piece) !== game.turn || !legalFrom(square).length)) {
    notice = text.illegal;
    render();
    return;
  }
  selected = piece && colorOf(piece) === game.turn && legalFrom(square).length > 0 && selected !== square
    ? square
    : null;
  render();
}

function finishPromotion(type) {
  if (!pendingPromotion) return;
  const { from, to } = pendingPromotion;
  pendingPromotion = null;
  selected = null;
  const uci = squareName(from) + squareName(to) + type;
  const operation = createMove(game, uci, identity);
  if (operation) send(operation);
  render();
  squares[to].focus();
}

function cancelPromotion() {
  if (!pendingPromotion) return;
  const { from } = pendingPromotion;
  pendingPromotion = null;
  render();
  squares[from].focus();
}

// Arrow keys move between squares as the board is drawn; Enter and Space are
// the button's own click. Escape drops a selection.
function onSquareKey(square, event) {
  const deltas = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  if (event.key === "Escape") {
    selected = null;
    notice = "";
    render();
    return;
  }
  let target = null;
  if (event.key === "Home") target = Math.floor(square / 8) * 8 + (orientation() ? 7 : 0);
  if (event.key === "End") target = Math.floor(square / 8) * 8 + (orientation() ? 0 : 7);
  const delta = deltas[event.key];
  if (delta) {
    const sign = orientation() ? -1 : 1;
    const file = (square % 8) + delta[0] * sign;
    const rank = Math.floor(square / 8) + delta[1] * sign;
    if (file >= 0 && file < 8 && rank >= 0 && rank < 8) target = rank * 8 + file;
    else target = square;
  }
  if (target === null) return;
  event.preventDefault?.();
  focusSquare = target;
  render();
  squares[target].focus();
}

function seatLine(color) {
  const player = game.seats[color];
  const name = playerName(player) ?? text.open;
  return `${colorName(color)}: ${name}`;
}

function resultText(result) {
  switch (result.kind) {
    case "checkmate":
      return text.checkmate(colorName(result.winner));
    case "stalemate":
      return text.stalemate;
    case "repetition":
      return text.repetition;
    case "fifty":
      return text.fifty;
    case "material":
      return text.material;
    case "resign":
      return text.resigned(colorName(result.winner === "w" ? "b" : "w"), colorName(result.winner));
    default:
      return text.agreed;
  }
}

function statusText() {
  const mine = seatOf(game, identity.addr);
  if (pendingPromotion) return text.promote;
  if (pendingMove) return text.waitingReferee;
  if (game.result) return resultText(game.result);
  if (game.mode === "referee" && !game.ready) return text.waitingReferee;
  if (!game.seats.w || !game.seats.b) {
    if (mine || !canWrite) return text.waitingOpponent;
    if (joinSent) return text.joinSent;
    return game.started ? text.watching : text.pickSide;
  }
  const check = game.check ? text.check : "";
  if (!mine || !canWrite) return text.toMove(colorName(game.turn)) + check;
  if (game.turn === mine) {
    const offer = game.offers[mine === "w" ? "b" : "w"] ? ` ${text.opponentOffers}` : "";
    return text.yourMove(colorName(mine)) + check + offer;
  }
  const next = game.seats[game.turn];
  return text.theirMove(playerName(next), colorName(game.turn)) + check;
}

function render() {
  game = derive(state);
  if (selected !== null && !legalFrom(selected).length) selected = null;
  if (!game.active) {
    pendingPromotion = null;
    resignArmed = false;
  }
  const mine = seatOf(game, identity.addr);
  if (mine || (game.seats.w && game.seats.b)) joinSent = false;
  if (!myTurn() && notice === text.illegal) notice = "";

  if (pendingMove && (game.moves.length !== pendingMove.ply || game.result || game.round !== pendingMove.round)) {
    pendingMove = null;
  }
  const role = mine ? `${text.you} · ${colorName(mine)}` : game.seats.w && game.seats.b ? text.watching : "";
  const refereeName = game.mode === "referee" && (host.yappers?.deployerName || referee);
  const message = [
    notice, statusText(), !canWrite && text.readOnly, role,
    game.result && mine && canWrite && (hasVoted(game, identity.addr) ? text.rematchVoted : text.rematch),
    resignArmed && text.resignConfirm,
    refereeName && `${text.refLabel} · ${refereeName}`,
  ].filter(Boolean).join("\n");
  if (status.textContent !== message) status.textContent = message;

  // Board orientation: Black at the bottom for the Black player.
  const flip = orientation();
  if (flip !== flipped) {
    flipped = flip;
    const order = [];
    for (let row = 0; row < 8; row += 1) {
      for (let column = 0; column < 8; column += 1) {
        const rank = flip ? row : 7 - row;
        const file = flip ? 7 - column : column;
        order.push(squares[rank * 8 + file]);
      }
    }
    boardNode.replaceChildren(...order);
  }
  topSeat.textContent = seatLine(flip ? "w" : "b");
  bottomSeat.textContent = seatLine(flip ? "b" : "w");

  const targets = new Set(selected === null ? [] : legalFrom(selected).map((move) => move.to));
  const last = game.lastMove;
  const king = game.check
    ? game.position.board.indexOf(game.turn === "w" ? "K" : "k")
    : -1;
  const interactive = myTurn() && !pendingMove;
  for (let square = 0; square < 64; square += 1) {
    const button = squares[square];
    const piece = game.position.board[square];
    const file = square % 8;
    const rank = Math.floor(square / 8);
    const classes = ["square", (file + rank) % 2 === 0 ? "dark" : "light"];
    const notes = [];
    if (square === selected) {
      classes.push("selected");
      notes.push(text.selected);
    }
    if (targets.has(square)) {
      classes.push(piece ? "capture" : "target");
      notes.push(text.target);
    }
    if (last && (square === last.from || square === last.to)) {
      classes.push("last");
      notes.push(text.lastMove);
    }
    if (square === king) classes.push("check");
    if (piece) classes.push(colorOf(piece) === "w" ? "pw" : "pb");
    button.className = classes.join(" ");

    const glyph = element("span", "piece", piece ? GLYPHS[piece.toLowerCase()] + TEXT_STYLE : "");
    glyph.setAttribute("aria-hidden", "true");
    const children = [glyph];
    const bottomRank = flip ? 7 : 0;
    const leftFile = flip ? 7 : 0;
    if (rank === bottomRank) children.push(element("span", "coord file", "abcdefgh"[file]));
    if (file === leftFile) children.push(element("span", "coord rank", String(rank + 1)));
    button.replaceChildren(...children);

    const pieceText = piece ? text.pieceName(colorOf(piece), piece.toLowerCase()) : text.empty;
    const label = text.square(squareName(square), pieceText) + (notes.length ? `, ${notes.join(", ")}` : "");
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", square === selected ? "true" : "false");
    button.setAttribute("aria-disabled", interactive ? "false" : "true");
    button.setAttribute("tabindex", square === focusSquare ? "0" : "-1");
  }

  // Promotion picker.
  promotion.hidden = !pendingPromotion;
  for (const { type, button } of promotionButtons) {
    const color = game.turn;
    button.textContent = GLYPHS[type] + TEXT_STYLE;
    button.className = `promote ${color === "w" ? "pw" : "pb"}`;
    button.setAttribute("aria-label", text.pieceName(color, type));
  }

  // Controls.
  const writable = canWrite;
  const canSitWhite = writable && Boolean(createSit(game, state, "w", identity)) && !joinSent;
  const canSitBlack = writable && Boolean(createSit(game, state, "b", identity)) && !joinSent;
  sitWhite.hidden = !canSitWhite;
  sitBlack.hidden = !canSitBlack;

  const playing = writable && game.active && Boolean(mine);
  resign.hidden = !playing;
  resign.textContent = resignArmed ? text.resignConfirm : text.resign;
  resign.className = resignArmed ? "action danger armed" : "action danger";
  resignCancel.hidden = !playing || !resignArmed;

  const opponentOffer = mine ? game.offers[mine === "w" ? "b" : "w"] : null;
  draw.hidden = !playing;
  draw.disabled = Boolean(mine && game.offers[mine] && !opponentOffer);
  draw.textContent = opponentOffer
    ? text.acceptDraw
    : mine && game.offers[mine]
      ? text.drawOffered
      : text.offerDraw;

  const finished = Boolean(game.result) && Boolean(game.seats.w && game.seats.b);
  rematch.hidden = !finished || !mine || !writable;
  const voted = hasVoted(game, identity.addr);
  rematch.disabled = voted;
  rematch.textContent = voted ? text.rematchVoted : text.rematch;

  // Move history, one line per full move.
  const lines = [];
  for (let index = 0; index < game.history.length; index += 2) {
    const item = element("li", "turn");
    const white = game.history[index];
    const black = game.history[index + 1];
    item.textContent = `${index / 2 + 1}. ${white}${black ? ` ${black}` : ""}`;
    lines.push(item);
  }
  if (lines.length === 0) lines.push(element("li", "none", text.noMoves));
  historyList.replaceChildren(...lines);
  historyTitle.textContent = game.round > 0 ? `${text.history} · ${text.round(game.round + 1)}` : text.history;
}

function send(operation) {
  if (!canWrite) return false;
  try {
    host.sendUpdate(operation, `${identity.name} · ${text.title}`);
  } catch (_) {
    notice = text.sendFailed;
    return false;
  }
  notice = "";
  if (!operation.op && operation.kind === "move") {
    pendingMove = operation;
    setTimeout(() => {
      if (pendingMove !== operation) return;
      pendingMove = null;
      notice = text.unconfirmed;
      render();
    }, 4000)?.unref?.();
  }
  // Peer-to-peer operations apply at once; the host's echo later brings the
  // verified sequence. A referee request waits for the bot's board.
  if (operation.op) {
    state = reduce(state, { payload: operation, yappers: { sender: { addr: identity.addr } } }, referee);
  }
  return true;
}

function sit(color) {
  const operation = createSit(game, state, color, identity);
  if (!operation) return;
  if (send(operation) && !operation.op) {
    joinSent = true;
    setTimeout(() => {
      if (!joinSent) return;
      joinSent = false;
      notice = text.unconfirmed;
      render();
    }, 6000)?.unref?.();
  }
  render();
}

sitWhite.addEventListener("click", () => sit("w"));
sitBlack.addEventListener("click", () => sit("b"));

resign.addEventListener("click", () => {
  if (!resignArmed) {
    resignArmed = true;
    render();
    return;
  }
  resignArmed = false;
  const operation = createResign(game, identity);
  if (operation) send(operation);
  render();
});

resignCancel.addEventListener("click", () => {
  resignArmed = false;
  render();
  resign.focus();
});

draw.addEventListener("click", () => {
  const operation = createDrawAccept(game, identity) ?? createDrawOffer(game, identity);
  if (operation) send(operation);
  render();
});

rematch.addEventListener("click", () => {
  const operation = createRematch(game, identity);
  if (operation) send(operation);
  selected = null;
  render();
});

// A replay can deliver thousands of updates at once; paint once per frame so
// the work stays linear in the history.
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
    if (notice === text.unconfirmed && update.yappers?.sender?.addr === referee) notice = "";
    state = reduce(state, update, referee);
    scheduleRender();
  }),
);
checkpoints.watch();

// A room compacts from what `exportState` hands the host; the first update of
// a carried room restores the game (`reduce` reads `update.yappers.carry`).
// The host's `webxdc.yappers` is frozen; `exportState` is its one setter.
try {
  if (host.yappers) host.yappers.exportState = () => exportState(state);
} catch (_) {}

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

function seedPreview() {
  const now = Date.now() - 120_000;
  const ada = { addr: "preview-ada", name: "Ada" };
  const you = { addr: identity.addr, name: identity.name };
  const apply = (operation, person) => {
    if (operation) {
      state = reduce(state, { payload: operation, yappers: { sender: { addr: person.addr }, sequence: now } });
    }
  };
  apply(createSit(derive(state), state, "w", you, now), you);
  apply(createSit(derive(state), state, "b", ada, now + 1), ada);
  const line = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"];
  line.forEach((uci, index) => {
    const person = index % 2 === 0 ? you : ada;
    apply(createMove(derive(state), uci, person, now + 2 + index), person);
  });
}
