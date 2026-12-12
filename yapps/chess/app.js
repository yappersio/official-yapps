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
import { timeline } from "./review.js";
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
    sitWhite: "Sit down as White",
    sitBlack: "Sit down as Black",
    newSeat: "Next game",
    active: "To move",
    yourTurn: "Your turn",
    captures: "Captured",
    advantage: "Material advantage",
    close: "Close",
    tie: "Draw",
    won: (name) => `${name} wins`,
    review: "Review only",
    back: "Back to game",
    previous: "Previous move",
    next: "Next move",
    start: "Starting position",
    games: "Game history",
    current: "Current game",
    hint: "Select a move to review it. Use ← and → to step through the game.",
    how: "Drag a piece or select it and then choose a highlighted square.",
    soundOn: "Sound on",
    soundOff: "Sound off",
    mute: "Mute",
    unmute: "Enable sound",
    noSound: "Sound unavailable",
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
    sitWhite: "Beyaz olarak otur",
    sitBlack: "Siyah olarak otur",
    newSeat: "Sonraki oyun",
    active: "Sıra onda",
    yourTurn: "Sıra sende",
    captures: "Alınan taşlar",
    advantage: "Materyal üstünlüğü",
    close: "Kapat",
    tie: "Beraberlik",
    won: (name) => `${name} kazandı`,
    review: "İnceleme modu",
    back: "Oyuna dön",
    previous: "Önceki hamle",
    next: "Sonraki hamle",
    start: "Başlangıç konumu",
    games: "Oyun geçmişi",
    current: "Güncel oyun",
    hint: "İncelemek için bir hamle seç. ← ve → ile hamleler arasında gezin.",
    how: "Bir taşı sürükle veya önce taşı, sonra vurgulanan kareyi seç.",
    soundOn: "Ses açık",
    soundOff: "Ses kapalı",
    mute: "Sesi kapat",
    unmute: "Sesi aç",
    noSound: "Ses kullanılamıyor",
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
    sitWhite: "Als Weiß Platz nehmen",
    sitBlack: "Als Schwarz Platz nehmen",
    newSeat: "Nächste Partie",
    active: "Am Zug",
    yourTurn: "Du bist dran",
    captures: "Geschlagen",
    advantage: "Materialvorteil",
    close: "Schließen",
    tie: "Remis",
    won: (name) => `${name} gewinnt`,
    review: "Nur Ansicht",
    back: "Zurück zur Partie",
    previous: "Voriger Zug",
    next: "Nächster Zug",
    start: "Ausgangsstellung",
    games: "Partieverlauf",
    current: "Aktuelle Partie",
    hint: "Wähle einen Zug zum Nachspielen. Mit ← und → blätterst du durch die Partie.",
    how: "Ziehe eine Figur oder wähle sie und danach ein markiertes Feld.",
    soundOn: "Ton an",
    soundOff: "Ton aus",
    mute: "Stummschalten",
    unmute: "Ton einschalten",
    noSound: "Ton nicht verfügbar",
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
    sitWhite: "Jugar con blancas",
    sitBlack: "Jugar con negras",
    newSeat: "Siguiente partida",
    active: "Le toca",
    yourTurn: "Tu turno",
    captures: "Capturas",
    advantage: "Ventaja de material",
    close: "Cerrar",
    tie: "Tablas",
    won: (name) => `Gana ${name}`,
    review: "Solo revisión",
    back: "Volver a la partida",
    previous: "Jugada anterior",
    next: "Jugada siguiente",
    start: "Posición inicial",
    games: "Historial de partidas",
    current: "Partida actual",
    hint: "Elige una jugada para revisarla. Usa ← y → para recorrer la partida.",
    how: "Arrastra una pieza o selecciónala y elige una casilla resaltada.",
    soundOn: "Sonido activo",
    soundOff: "Sonido apagado",
    mute: "Silenciar",
    unmute: "Activar sonido",
    noSound: "Sonido no disponible",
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
    sitWhite: "Prendre les blancs",
    sitBlack: "Prendre les noirs",
    newSeat: "Prochaine partie",
    active: "Au trait",
    yourTurn: "À toi de jouer",
    captures: "Pièces prises",
    advantage: "Avantage matériel",
    close: "Fermer",
    tie: "Partie nulle",
    won: (name) => `${name} gagne`,
    review: "Consultation seule",
    back: "Retour à la partie",
    previous: "Coup précédent",
    next: "Coup suivant",
    start: "Position initiale",
    games: "Historique des parties",
    current: "Partie en cours",
    hint: "Sélectionne un coup pour le revoir. Utilise ← et → pour parcourir la partie.",
    how: "Fais glisser une pièce ou sélectionne-la puis choisis une case en surbrillance.",
    soundOn: "Son activé",
    soundOff: "Son désactivé",
    mute: "Couper le son",
    unmute: "Activer le son",
    noSound: "Son indisponible",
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
    sitWhite: "Jogar de brancas",
    sitBlack: "Jogar de pretas",
    newSeat: "Próxima partida",
    active: "Na vez",
    yourTurn: "Sua vez",
    captures: "Peças capturadas",
    advantage: "Vantagem material",
    close: "Fechar",
    tie: "Empate",
    won: (name) => `${name} venceu`,
    review: "Somente revisão",
    back: "Voltar à partida",
    previous: "Lance anterior",
    next: "Próximo lance",
    start: "Posição inicial",
    games: "Histórico de partidas",
    current: "Partida atual",
    hint: "Escolha um lance para rever. Use ← e → para percorrer a partida.",
    how: "Arraste uma peça ou selecione-a e escolha uma casa destacada.",
    soundOn: "Som ligado",
    soundOff: "Som desligado",
    mute: "Silenciar",
    unmute: "Ativar som",
    noSound: "Som indisponível",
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

const SYMBOLS = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const svgNamespace = document.getElementById("symbols").namespaceURI;
function icon(type, color, className = "piece") {
  const svg = document.createElementNS?.(svgNamespace, "svg");
  if (!svg) return element("span", className);
  const use = document.createElementNS(svgNamespace, "use");
  use.setAttribute("href", "#" + SYMBOLS[type]);
  svg.setAttribute("class", `${className} ${color === "w" ? "pw" : "pb"}`);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
}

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
const sound = $("sound");
const endDialog = $("result");
const games = $("games");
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
$("close").textContent = text.close;
$("again").textContent = text.rematch;
$("back").textContent = text.back;
$("promotion-cancel").setAttribute("aria-label", text.cancel);
games.setAttribute("aria-label", text.games);
for (const id of ["previous", "next"]) {
  $(id).setAttribute("aria-label", text[id]);
  $(id).title = text[id];
}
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
let archive = new Map();
let game = derive(state, archive);
let dirty = false;
let review = null;
let frames = [];
let frameKey = "";
let dismissed = "";
let drag = null;
let suppressClick = false;
let painted = "";
let dropped = null;

function displayed() {
  return review?.line ?? game;
}

function ply() {
  return review?.ply ?? game.moves.length;
}

function frame() {
  return frames[ply()];
}

// Sixty-four squares made once and updated in place, so keyboard focus stays
// on its square while updates arrive.
const squares = [];
for (let square = 0; square < 64; square += 1) {
  const button = element("button", "square");
  button.type = "button";
  button.addEventListener("click", (event) => {
    if (!suppressClick || !event.detail) activate(square);
    suppressClick = false;
  });
  button.addEventListener("pointerdown", (event) => startDrag(square, event));
  button.addEventListener("pointermove", dragPiece);
  button.addEventListener("pointerup", dropPiece);
  button.addEventListener("pointercancel", cancelDrag);
  button.addEventListener("lostpointercapture", cancelDrag);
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
  return seatOf(displayed(), identity.addr) === "b";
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
  return !review && canWrite && game.active && (!referee || game.mode === "referee") &&
    game.turnAddr === identity.addr;
}

function activate(square) {
  if (review || pendingPromotion || drag?.moving) return;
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
  if (!pendingPromotion || !myTurn()) return;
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
  dropped = null;
  const { from } = pendingPromotion;
  pendingPromotion = null;
  render();
  squares[from].focus();
}

// Arrow keys move between squares as the board is drawn; Enter and Space are
// the button's own click. Escape drops a selection.
function onSquareKey(square, event) {
  const deltas = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  if (review && ["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  if (event.key === "Escape") {
    if (drag) cancelDrag();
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

// Pointer capture keeps a drag alive off the board. Arm it only after
// crossing the tap threshold so ordinary click-click input stays intact.
function startDrag(square, event) {
  suppressClick = false;
  if (drag || event.button !== 0 || !myTurn() || pendingPromotion || pendingMove || !legalFrom(square).length) return;
  const button = squares[square];
  button.setPointerCapture?.(event.pointerId);
  drag = { square, id: event.pointerId, x: event.clientX, y: event.clientY, moving: false };
}

function dragPiece(event) {
  if (!drag || drag.id !== event.pointerId) return;
  if (pendingMove || !myTurn()) return cancelDrag();
  const button = squares[drag.square];
  if (!drag.moving) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
    drag.moving = true;
    selected = drag.square;
    notice = "";
    render();
  }
  const rect = button.getBoundingClientRect();
  const x = event.clientX - rect.left - rect.width / 2;
  const y = event.clientY - rect.top - rect.height / 2;
  button.style = `--dx: ${x}px; --dy: ${y}px`;
}

function cancelDrag(event) {
  if (!drag || (event && drag.id !== event.pointerId)) return;
  const { square, moving } = drag;
  drag = null;
  squares[square].style = "";
  if (moving) {
    selected = null;
    suppressClick = true;
    render();
  }
}

function dropPiece(event) {
  if (!drag || event.pointerId !== drag.id) return;
  const { square, moving } = drag;
  drag = null;
  if (!moving) return;
  suppressClick = true;
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(".square");
  const to = squares.indexOf(target);
  const button = squares[square];
  if (myTurn() && legalFrom(square).some((move) => move.to === to)) {
    button.style = "";
    dropped = { from: square, to };
    activate(to);
    if (!pendingPromotion && !pendingMove) dropped = null;
  } else {
    // The model hasn't moved. Return the lifted piece to its origin.
    button.className = button.className.replace(" dragging", " returning");
    button.style = "";
    selected = null;
    notice = text.illegal;
    status.textContent = notice + " " + statusText();
    setTimeout(() => {
      if (button.className.includes("returning")) render();
    }, 160);
  }
}

// Review is a frozen snapshot. Incoming moves still update game and archive.
function reviewAt(line, index) {
  if (pendingPromotion || drag) return;
  selected = null;
  resignArmed = false;
  notice = "";
  review = { line, ply: Math.max(0, Math.min(line.moves.length, index)) };
  render();
}

function step(delta) {
  reviewAt(displayed(), ply() + delta);
}

function backToGame() {
  review = null;
  render();
  squares[focusSquare].focus();
}

$("previous").addEventListener("click", () => step(-1));
$("next").addEventListener("click", () => step(1));
$("back").addEventListener("click", backToGame);
$("promotion-cancel").addEventListener("click", cancelPromotion);
games.addEventListener("change", () => {
  const line = archive.get(Number(games.value));
  if (line) reviewAt(line, line.moves.length);
  else backToGame();
});
document.addEventListener?.("keydown", (event) => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || endDialog.open) return;
  if (pendingPromotion) {
    if (event.key === "Escape") cancelPromotion();
    return;
  }
  if (event.target === games || event.target?.tagName === "SELECT") return;
  if (review && event.key === "Escape") backToGame();
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    step(event.key === "ArrowLeft" ? -1 : 1);
  }
});

// The webview may suspend audio until the first gesture. Audio is optional.
let audio = null;
let muted = false;
try { muted = globalThis.localStorage?.getItem("chess-muted") === "1"; } catch {}

function soundLabel() {
  sound.textContent = !window.AudioContext ? text.noSound : muted ? text.soundOff : text.soundOn;
  sound.disabled = !window.AudioContext;
  sound.setAttribute("aria-pressed", String(!muted && !sound.disabled));
  sound.title = muted ? text.unmute : text.mute;
}

function unlock() {
  if (muted || !window.AudioContext) return;
  try {
    audio ??= new window.AudioContext();
    if (audio.state === "suspended") audio.resume().catch(() => {});
  } catch {
    sound.disabled = true;
    sound.textContent = text.noSound;
  }
}

function cue(capture, check, mate) {
  if (muted || !audio || audio.state !== "running") return;
  const tones = mate ? [440, 554, 659] : check ? [523, 784] : capture ? [218, 143] : [340];
  tones.forEach((frequency, index) => {
    const start = audio.currentTime + index * (check ? 0.09 : 0.038);
    const oscillator = audio.createOscillator();
    const volume = audio.createGain();
    oscillator.frequency.value = frequency;
    oscillator.type = "triangle";
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(0.06, start + 0.006);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + (check ? 0.24 : 0.11));
    oscillator.connect(volume).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.25);
  });
}

document.addEventListener?.("pointerdown", unlock, true);
document.addEventListener?.("keydown", unlock, true);
sound.addEventListener("click", () => {
  muted = !muted;
  try { globalThis.localStorage?.setItem("chess-muted", muted ? "1" : "0"); } catch {}
  soundLabel();
  if (!muted) unlock();
});
soundLabel();

function renderSeat(node, color) {
  const line = displayed();
  const { position, captured, balance } = frame();
  const active = position.turn === color && (review
    ? ply() < line.moves.length || !line.result
    : line.active);
  const player = line.seats[color];
  const name = element("strong", "name", `${colorName(color)}: ${playerName(player) ?? text.open}`);
  const badge = element("span", "badge");
  badge.append(icon("k", color));
  const details = element("div", "player");
  details.append(name);
  const taken = element("span", "taken");
  const pieces = [...captured[color]].sort();
  taken.setAttribute("role", "img");
  const lead = balance * (color === "w" ? 1 : -1);
  const labels = pieces.map((piece) => text.pieceName(color === "w" ? "b" : "w", piece));
  for (const piece of pieces) taken.append(icon(piece, color === "w" ? "b" : "w", "mini"));
  if (lead > 0) {
    taken.append(element("b", "lead", "+" + lead));
    labels.push(`${text.advantage} +${lead}`);
  }
  taken.setAttribute("aria-label", [text.captures, ...labels].join(", "));
  if (labels.length) details.append(taken);
  const turn = element("strong", "turn-label", !review && myTurn() ? text.yourTurn : text.active);
  turn.hidden = !active;
  node.className = active ? "seat active" : "seat";
  node.replaceChildren(badge, details, turn);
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
  if (review) {
    const line = displayed();
    const san = ply() ? line.history[ply() - 1] : text.start;
    const result = ply() === line.moves.length && line.result;
    return [text.review, text.round(line.round + 1), san,
      result ? resultText(result) : text.toMove(colorName(frame().position.turn))].join(" · ");
  }
  if (pendingPromotion) return text.promote;
  if (pendingMove) return text.waitingReferee;
  if (game.result) {
    const w = game.nextSeats?.w;
    const b = game.nextSeats?.b;
    const seat = w || b;
    const next = seat ? `${text.newSeat} · ${colorName(w ? "w" : "b")} · ${playerName(seat)}` : "";
    return [resultText(game.result), next, seat?.addr === identity.addr && text.waitingOpponent,
      joinSent && text.joinSent].filter(Boolean).join(" ");
  }
  if (referee && game.mode !== "referee") return text.waitingReferee;
  if (!game.seats.w || !game.seats.b) {
    if (mine || !canWrite) return text.waitingOpponent;
    if (joinSent) return text.joinSent;
    return text.pickSide;
  }
  if (!mine || !canWrite) return text.toMove(colorName(game.turn));
  if (game.turn === mine) {
    const offer = game.offers[mine === "w" ? "b" : "w"] ? ` ${text.opponentOffers}` : "";
    return text.yourMove(colorName(mine)) + offer;
  }
  const next = game.seats[game.turn];
  return text.theirMove(playerName(next), colorName(game.turn));
}

function render() {
  const before = game;
  if (dirty) {
    archive = new Map();
    game = derive(state, archive);
    dirty = false;
    if (review && review.line.round === game.round &&
        review.line.moves.every((move, index) => game.moves[index] === move)) {
      review.line = game;
    }
  }
  const moved = !review && before.active && before.round === game.round &&
    game.moves.length === before.moves.length + 1 &&
    before.moves.every((move, index) => game.moves[index] === move);
  if (before.fen !== game.fen || before.round !== game.round) notice = "";
  if (!myTurn() || before.fen !== game.fen || before.round !== game.round) {
    if (drag) squares[drag.square].style = "";
    drag = null;
    selected = null;
    pendingPromotion = null;
    if (!game.active || before.round !== game.round) resignArmed = false;
    if (notice === text.illegal) notice = "";
  }
  if (pendingMove && (game.moves.length !== pendingMove.ply || game.result || game.round !== pendingMove.round)) {
    pendingMove = null;
  }
  const mine = seatOf(game, identity.addr);
  if (!game.result && (mine || (game.seats.w && game.seats.b) || before.result)) joinSent = false;
  const line = displayed();
  const key = line.moves.join(" ");
  if (!frames.length || key !== frameKey) {
    frames = timeline(line.moves);
    frameKey = key;
  }
  const { position, move: last, check } = frame();
  const draggedHere = moved && dropped?.from === last.from && dropped.to === last.to;
  if (!pendingPromotion && !pendingMove) dropped = null;
  if (moved) {
    try {
      cue(Boolean(last.captured), check, game.result?.kind === "checkmate");
    } catch {
      sound.disabled = true;
      sound.textContent = text.noSound;
    }
  }
  const watching = !canWrite || (!mine && game.seats.w && game.seats.b);
  const waiting = game.nextSeats?.w || game.nextSeats?.b;
  const refereeName = game.mode === "referee" && (host.yappers?.deployerName || referee);
  const message = [
    notice, statusText(), watching && text.watching, !canWrite && text.readOnly,
    !review && game.result && !waiting && mine && hasVoted(game, identity.addr) && text.rematchVoted,
    resignArmed && text.resignConfirm,
  ].filter(Boolean).join(" ");
  const context = $("context");
  const extra = [
    refereeName && `${text.refLabel} · ${refereeName}`,
    review && game.round !== line.round && `${text.current} · ${text.round(game.round + 1)}`,
  ].filter(Boolean).join(" · ");
  if (context.textContent !== extra) context.textContent = extra;
  context.hidden = !extra;
  const banner = $("check");
  const inMate = ply() === line.moves.length && line.result?.kind === "checkmate";
  banner.hidden = !check || inMate;
  const warning = banner.hidden ? "" : text.check.trim();
  if (banner.textContent !== warning) banner.textContent = warning;
  if (status.textContent !== message) status.textContent = message;
  $("announcements").className = banner.hidden ? "" : "alert";
  $("back").hidden = !review;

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
  renderSeat(topSeat, flip ? "w" : "b");
  renderSeat(bottomSeat, flip ? "b" : "w");

  const targets = new Set(selected === null ? [] : legalFrom(selected).map((move) => move.to));
  const king = check ? position.board.indexOf(position.turn === "w" ? "K" : "k") : -1;
  const interactive = myTurn() && !pendingMove && !pendingPromotion;
  // Keep SVG nodes mounted through the local operation's verified echo so
  // it cannot cut a move or capture animation short.
  const paintKey = `${flip}:${line.round}:${ply()}:${frameKey}`;
  const rebuildPieces = paintKey !== painted;
  painted = paintKey;
  const capturedAt = moved && last.captured
    ? last.to + (last.flag === "ep" ? (position.turn === "b" ? -8 : 8) : 0) : -1;
  for (let square = 0; square < 64; square += 1) {
    const button = squares[square];
    const piece = position.board[square];
    const file = square % 8;
    const rank = Math.floor(square / 8);
    const classes = ["square", (file + rank) % 2 === 0 ? "dark" : "light"];
    const notes = [];
    if (drag?.moving && drag.square === square) classes.push("dragging");
    if (interactive && piece && colorOf(piece) === position.turn) classes.push("movable");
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
    if (square === king) {
      classes.push("check");
      notes.push(text.check.trim());
    }
    button.className = classes.join(" ");
    if (rebuildPieces) {
      const children = [];
      if (square === capturedAt) {
        const victim = icon(last.captured.toLowerCase(), position.turn, "piece vanishing");
        children.push(victim);
      }
      if (piece) {
        const glyph = icon(piece.toLowerCase(), colorOf(piece));
        const rookTo = moved && last.flag === "castle" ? last.from + Math.sign(last.to - last.from) : -1;
        if (moved && ((square === last.to && !draggedHere) || square === rookTo)) {
          const from = square === rookTo ? last.from + (last.to > last.from ? 3 : -4) : last.from;
          const sign = flip ? -1 : 1;
          const dx = ((from % 8) - file) * sign;
          const dy = (rank - Math.floor(from / 8)) * sign;
          glyph.setAttribute("style", `--from-x: ${dx * 100}%; --from-y: ${dy * 100}%; animation-name: arrive`);
        }
        children.push(glyph);
      }
      const bottomRank = flip ? 7 : 0;
      const leftFile = flip ? 7 : 0;
      if (rank === bottomRank) children.push(element("span", "coord file", "abcdefgh"[file]));
      if (file === leftFile) children.push(element("span", "coord rank", String(rank + 1)));
      button.replaceChildren(...children);
    }
    const pieceText = piece ? text.pieceName(colorOf(piece), piece.toLowerCase()) : text.empty;
    const label = text.square(squareName(square), pieceText) + (notes.length ? `, ${notes.join(", ")}` : "");
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", square === selected ? "true" : "false");
    button.setAttribute("aria-disabled", interactive ? "false" : "true");
    button.setAttribute("tabindex", square === focusSquare ? "0" : "-1");
  }

  // Promotion is always on the player's far rank. Place the four
  // choices down the destination file, including when playing Black.
  promotion.hidden = !pendingPromotion;
  if (pendingPromotion) {
    const file = pendingPromotion.to % 8;
    promotion.style = `--file: ${flip ? 7 - file : file}`;
    for (const { type, button } of promotionButtons) {
      button.replaceChildren(icon(type, game.turn));
      button.setAttribute("aria-label", text.pieceName(game.turn, type));
      button.title = text.pieceName(game.turn, type);
    }
  }

  const writable = canWrite && !review && !pendingPromotion && (!referee || game.mode === "referee");
  sitWhite.textContent = game.result ? text.sitWhite : text.playWhite;
  sitBlack.textContent = game.result ? text.sitBlack : text.playBlack;
  sitWhite.hidden = !writable || joinSent || !createSit(game, state, "w", identity);
  sitBlack.hidden = !writable || joinSent || !createSit(game, state, "b", identity);

  const playing = writable && game.active && Boolean(mine);
  if (!playing) resignArmed = false;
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
  rematch.hidden = !finished || !mine || !writable || Boolean(waiting);
  const voted = hasVoted(game, identity.addr);
  rematch.disabled = voted;
  rematch.textContent = voted ? text.rematchVoted : text.rematch;

  renderHistory(line);
  renderResult();
}

let historyKey = "";
function renderHistory(line) {
  const count = line.moves.length;
  const index = ply();
  $("previous").disabled = index === 0;
  $("next").disabled = index === count;
  const hint = count ? text.hint : text.noMoves;
  $("hint").textContent = !review && myTurn() ? [text.how, hint].join(" ") : hint;
  historyTitle.textContent = text.history;
  const rounds = [game, ...[...archive.values()].sort((a, b) => b.round - a.round)];
  games.hidden = rounds.length <= 1;
  const options = rounds.map((round) => {
    const name = round === game ? text.current :
      [playerName(round.seats.w), playerName(round.seats.b)].join(" – ");
    const option = element("option", "", `${text.round(round.round + 1)} · ${name}`);
    option.value = String(round.round);
    return option;
  });
  games.replaceChildren(...options);
  games.value = String(line.round);
  const key = `${line.round}|${frameKey}`;
  const rebuild = historyKey !== key;
  if (rebuild) {
    historyKey = key;
    const rows = [];
    for (let i = 0; i < count; i += 2) {
      const row = element("li", "turn");
      row.append(element("span", "number", `${i / 2 + 1}. `));
      for (let j = i; j < Math.min(i + 2, count); j++) {
        const button = element("button", "san", (j === i ? "" : " ") + line.history[j]);
        button.type = "button";
        button.setAttribute("aria-label", `${i / 2 + 1}. ${colorName(j === i ? "w" : "b")} ${line.history[j]}`);
        button.addEventListener("click", () => reviewAt(displayed(), j + 1));
        row.append(button);
      }
      rows.push(row);
    }
    historyList.replaceChildren(...rows);
  }
  let n = 0;
  for (const row of historyList.children) {
    for (const button of [...row.children].slice(1)) {
      const current = ++n === index;
      const changed = button.getAttribute("aria-current") !== String(current);
      button.setAttribute("aria-current", String(current));
      if (current && (rebuild || changed)) {
        const top = row.offsetTop;
        if (top < historyList.scrollTop) historyList.scrollTop = top;
        if (top + row.offsetHeight > historyList.scrollTop + historyList.clientHeight) {
          historyList.scrollTop = top + row.offsetHeight - historyList.clientHeight;
        }
        if (historyList.contains?.(document.activeElement)) button.focus({ preventScroll: true });
      }
    }
  }
  if (!index) historyList.scrollTop = 0;
}

function resultKey() {
  return JSON.stringify([game.round, game.end, game.result]);
}

function closeResult() {
  dismissed = resultKey();
  endDialog.close?.();
  endDialog.hidden = true;
}

function renderResult() {
  if (!game.result || review || dismissed === resultKey()) {
    if (!endDialog.hidden) endDialog.close?.();
    endDialog.hidden = true;
    return;
  }
  const winner = game.result.winner;
  const player = game.seats[winner];
  const name = winner && (player?.addr === identity.addr
    ? host.selfName || colorName(winner) : playerName(player));
  $("score").textContent = winner === "w" ? "1 – 0" : winner === "b" ? "0 – 1" : "½ – ½";
  $("outcome").textContent = name ? text.won(name) : winner ? colorName(winner) : text.tie;
  $("reason").textContent = resultText(game.result);
  $("next-white").hidden = sitWhite.hidden;
  $("next-white").textContent = text.sitWhite;
  $("next-black").hidden = sitBlack.hidden;
  $("next-black").textContent = text.sitBlack;
  $("next-seats").hidden = sitWhite.hidden && sitBlack.hidden;
  $("again").hidden = rematch.hidden;
  $("again").disabled = rematch.disabled;
  $("again").textContent = rematch.textContent;
  endDialog.hidden = false;
  if (!endDialog.open) endDialog.showModal?.();
}

$("close").addEventListener("click", closeResult);
endDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeResult();
});

function send(operation) {
  if (review || !canWrite) return false;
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
    dirty = true;
  }
  return true;
}

function sit(color) {
  if ((color === "w" ? sitWhite : sitBlack).hidden) return;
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

for (const [id, color] of [["next-white", "w"], ["next-black", "b"]]) {
  $(id).addEventListener("click", () => {
    closeResult();
    sit(color);
  });
}
sitWhite.addEventListener("click", () => sit("w"));
sitBlack.addEventListener("click", () => sit("b"));

resign.addEventListener("click", () => {
  if (resign.hidden) return;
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
  if (draw.hidden || draw.disabled) return;
  const operation = createDrawAccept(game, identity) ?? createDrawOffer(game, identity);
  if (operation) send(operation);
  render();
});

$("again").addEventListener("click", requestRematch);
rematch.addEventListener("click", requestRematch);
function requestRematch() {
  if (rematch.hidden || rematch.disabled) return;
  closeResult();
  const operation = createRematch(game, identity);
  if (operation) send(operation);
  selected = null;
  render();
}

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
    dirty = true;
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
