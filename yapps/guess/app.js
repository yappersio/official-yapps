// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Draw & guess. The sender's device is the host (seats, drawer rotation, clock,
// score, judging). The drawer's device keeps the secret word and publishes only
// a commitment to it; it reveals the word when a guess matches or time is up.
// The drawing travels on the realtime channel. See README.md and logic.js.

import {
  GRID,
  PALETTE,
  MAX_PLAYERS,
  REVEAL_GRACE_MS,
  SIZES,
  applyFrame,
  backToLobby,
  createCommit,
  createGuess,
  createJoin,
  createReveal,
  decodeFrame,
  encodeFrame,
  hostFold,
  hostInitial,
  hostPublish,
  hostResume,
  hostTick,
  initialCanvas,
  initialState,
  makeSecret,
  normalize,
  playerOf,
  ranking,
  reduce,
  resetCanvas,
  settingsFromSetup,
  snapshotFrames,
  startGame,
  strokesOf,
  updateSender,
  winners,
} from "./logic.js";
import { checkpointEntries } from "./logic.js";
import { createCheckpointer } from "./checkpoint.js";

const COPY = {
  en: {
    drawingNow: (name) => `${name} is drawing.`,
    next: "Waiting for the host…",
    joining: "Joining…",
    player: "Player",
    watch: "Spectator",
    hostLabel: "Host",
    unavailable: "Check your connection and reopen the chat.",
    full: "The live session is full.",
    busy: "A call is in progress.",
    keys: "Arrows move the pen. Space starts or ends a stroke.",
    title: "Draw & guess",
    join: "Join the game",
    start: "Start the game",
    again: "Play again",
    lobbyButton: "Back to the lobby",
    send: "Guess",
    guess: "Type your guess",
    scores: "Scores",
    feed: "Guesses",
    clear: "Clear drawing",
    colour: (index) => ["Black", "Blue", "Red", "Green", "Orange", "Violet"][index],
    size: (n) => `Size ${n}`,
    you: "you",
    someone: "The sender",
    away: (name) => `${name}'s Yapp host is offline. The game continues when they are back.`,
    waitingHost: (name) => `Waiting for ${name}'s Yapp host to open the game.`,
    lobby: (count) => `Waiting for players (${count} joined). The sender starts the game once two or more are in.`,
    lobbyHost: (count) => `${count} joined. Start when everyone is in (two or more).`,
    round: (n, total) => `Round ${n} of ${total}`,
    picking: (name) => `${name} is choosing a word.`,
    pickingYou: "Choosing your word...",
    drawYou: (word) => `Your word: ${word}. Draw it!`,
    drawOther: (name) => `${name} is drawing. Guess the word!`,
    time: (s) => `${s}s left`,
    solved: (name, gain, word) => `${name} guessed it: ${word} (+${gain}).`,
    timeout: (word) => `Nobody guessed it. The word was ${word}.`,
    skipped: "The drawer did not pick a word. Next round.",
    voidRound: "The drawer did not reveal the word. No points. Next round.",
    over: (names) => (names ? `Game over. Winner: ${names}.` : "Game over."),
    readOnly: "This chat is read only here.",
    spectator: "Join the game to guess.",
    noPicture: "Live drawing is unavailable.",
    preview: "Preview: open this app in Yappers to play.",
    sendFailed: "That could not be sent. Try again.",
    needTwo: "Two players are needed to start.",
  },
  tr: {
    drawingNow: (name) => `${name} çiziyor.`,
    next: "Ev sahibi bekleniyor…",
    joining: "Katılınıyor…",
    player: "Oyuncu",
    watch: "İzleyici",
    hostLabel: "Ev sahibi",
    unavailable: "Bağlantını kontrol edip sohbeti yeniden aç.",
    full: "Canlı oturum dolu.",
    busy: "Bir görüşme sürüyor.",
    keys: "Oklarla kalemi taşı. Boşlukla çizgiyi başlat veya bitir.",
    title: "Çiz ve tahmin et",
    join: "Oyuna katıl",
    start: "Oyunu başlat",
    again: "Tekrar oyna",
    lobbyButton: "Lobiye dön",
    send: "Tahmin et",
    guess: "Tahminini yaz",
    scores: "Puanlar",
    feed: "Tahminler",
    clear: "Çizimi sil",
    colour: (index) => ["Siyah", "Mavi", "Kırmızı", "Yeşil", "Turuncu", "Mor"][index],
    size: (n) => `Kalınlık ${n}`,
    you: "sen",
    someone: "Gönderen",
    away: (name) => `${name} adlı kişinin Yapp sunucusu çevrimdışı. Geri döndüğünde oyun devam eder.`,
    waitingHost: (name) => `${name} adlı kişinin Yapp sunucusunun oyunu açması bekleniyor.`,
    lobby: (count) => `Oyuncular bekleniyor (${count} katıldı). İki ya da daha fazla kişi olunca gönderen başlatır.`,
    lobbyHost: (count) => `${count} kişi katıldı. Herkes gelince başlat (en az iki kişi).`,
    round: (n, total) => `${total} turun ${n}. turu`,
    picking: (name) => `${name} bir kelime seçiyor.`,
    pickingYou: "Kelimen seçiliyor...",
    drawYou: (word) => `Kelimen: ${word}. Çiz!`,
    drawOther: (name) => `${name} çiziyor. Kelimeyi tahmin et!`,
    time: (s) => `${s} sn kaldı`,
    solved: (name, gain, word) => `${name} bildi: ${word} (+${gain}).`,
    timeout: (word) => `Kimse bilemedi. Kelime ${word} idi.`,
    skipped: "Çizen kelime seçmedi. Sıradaki tur.",
    voidRound: "Çizen kelimeyi göstermedi. Puan yok. Sıradaki tur.",
    over: (names) => (names ? `Oyun bitti. Kazanan: ${names}.` : "Oyun bitti."),
    readOnly: "Bu sohbet burada salt okunur.",
    spectator: "Tahmin etmek için oyuna katıl.",
    noPicture: "Canlı çizim kullanılamıyor.",
    preview: "Önizleme: oynamak için bu uygulamayı Yappers'ta aç.",
    sendFailed: "Gönderilemedi. Tekrar dene.",
    needTwo: "Başlamak için iki oyuncu gerekir.",
  },
  de: {
    drawingNow: (name) => `${name} zeichnet.`,
    next: "Warte auf den Gastgeber…",
    joining: "Beitritt läuft…",
    player: "Spieler",
    watch: "Zuschauer",
    hostLabel: "Gastgeber",
    unavailable: "Prüfe die Verbindung und öffne den Chat erneut.",
    full: "Die Live-Sitzung ist voll.",
    busy: "Ein Anruf läuft.",
    keys: "Pfeiltasten bewegen den Stift. Leertaste startet oder beendet den Strich.",
    title: "Zeichnen & Raten",
    join: "Dem Spiel beitreten",
    start: "Spiel starten",
    again: "Noch einmal spielen",
    lobbyButton: "Zurück zur Lobby",
    send: "Raten",
    guess: "Gib deinen Tipp ein",
    scores: "Punkte",
    feed: "Tipps",
    clear: "Zeichnung löschen",
    colour: (index) => ["Schwarz", "Blau", "Rot", "Grün", "Orange", "Violett"][index],
    size: (n) => `Größe ${n}`,
    you: "du",
    someone: "Der Absender",
    away: (name) => `Der Yapp-Host von ${name} ist offline. Das Spiel geht weiter, sobald die Person zurück ist.`,
    waitingHost: (name) => `Warte darauf, dass der Yapp-Host von ${name} das Spiel öffnet.`,
    lobby: (count) => `Warte auf Spieler (${count} dabei). Der Absender startet das Spiel ab zwei Personen.`,
    lobbyHost: (count) => `${count} dabei. Starte, wenn alle da sind (mindestens zwei).`,
    round: (n, total) => `Runde ${n} von ${total}`,
    picking: (name) => `${name} wählt ein Wort.`,
    pickingYou: "Dein Wort wird gewählt...",
    drawYou: (word) => `Dein Wort: ${word}. Zeichne es!`,
    drawOther: (name) => `${name} zeichnet. Errate das Wort!`,
    time: (s) => `${s} s übrig`,
    solved: (name, gain, word) => `${name} hat es erraten: ${word} (+${gain}).`,
    timeout: (word) => `Niemand hat es erraten. Das Wort war ${word}.`,
    skipped: "Die zeichnende Person hat kein Wort gewählt. Nächste Runde.",
    voidRound: "Die zeichnende Person hat das Wort nicht aufgedeckt. Keine Punkte. Nächste Runde.",
    over: (names) => (names ? `Spiel vorbei. Gewinner: ${names}.` : "Spiel vorbei."),
    readOnly: "Dieser Chat ist hier schreibgeschützt.",
    spectator: "Tritt dem Spiel bei, um zu raten.",
    noPicture: "Live-Zeichnen ist nicht verfügbar.",
    preview: "Vorschau: Öffne diese App in Yappers, um zu spielen.",
    sendFailed: "Das konnte nicht gesendet werden. Versuch es noch einmal.",
    needTwo: "Zum Starten braucht es zwei Spieler.",
  },
  es: {
    drawingNow: (name) => `${name} está dibujando.`,
    next: "Esperando al anfitrión…",
    joining: "Entrando…",
    player: "Jugador",
    watch: "Espectador",
    hostLabel: "Anfitrión",
    unavailable: "Revisa tu conexión y vuelve a abrir el chat.",
    full: "La sesión en vivo está llena.",
    busy: "Hay una llamada en curso.",
    keys: "Mueve el lápiz con las flechas. Espacio inicia o termina el trazo.",
    title: "Dibuja y adivina",
    join: "Unirse a la partida",
    start: "Empezar la partida",
    again: "Jugar de nuevo",
    lobbyButton: "Volver al vestíbulo",
    send: "Adivinar",
    guess: "Escribe tu respuesta",
    scores: "Puntos",
    feed: "Respuestas",
    clear: "Borrar el dibujo",
    colour: (index) => ["Negro", "Azul", "Rojo", "Verde", "Naranja", "Violeta"][index],
    size: (n) => `Tamaño ${n}`,
    you: "tú",
    someone: "Quien la envió",
    away: (name) => `El anfitrión de la Yapp de ${name} está desconectado. La partida sigue cuando vuelva.`,
    waitingHost: (name) => `Esperando a que el anfitrión de la Yapp de ${name} abra la partida.`,
    lobby: (count) => `Esperando jugadores (${count} dentro). Quien la envió empieza con dos o más.`,
    lobbyHost: (count) => `${count} dentro. Empieza cuando estén todos (dos o más).`,
    round: (n, total) => `Ronda ${n} de ${total}`,
    picking: (name) => `${name} está eligiendo una palabra.`,
    pickingYou: "Eligiendo tu palabra...",
    drawYou: (word) => `Tu palabra: ${word}. ¡Dibújala!`,
    drawOther: (name) => `${name} está dibujando. ¡Adivina la palabra!`,
    time: (s) => `${s} s restantes`,
    solved: (name, gain, word) => `${name} acertó: ${word} (+${gain}).`,
    timeout: (word) => `Nadie acertó. La palabra era ${word}.`,
    skipped: "Quien dibuja no eligió palabra. Siguiente ronda.",
    voidRound: "Quien dibuja no reveló la palabra. Sin puntos. Siguiente ronda.",
    over: (names) => (names ? `Fin de la partida. Gana: ${names}.` : "Fin de la partida."),
    readOnly: "Este chat es de solo lectura aquí.",
    spectator: "Únete a la partida para adivinar.",
    noPicture: "El dibujo en vivo no está disponible.",
    preview: "Vista previa: abre esta app en Yappers para jugar.",
    sendFailed: "No se pudo enviar. Inténtalo de nuevo.",
    needTwo: "Hacen falta dos jugadores para empezar.",
  },
  fr: {
    drawingNow: (name) => `${name} dessine.`,
    next: "En attente de l’hôte…",
    joining: "Connexion…",
    player: "Joueur",
    watch: "Spectateur",
    hostLabel: "Hôte",
    unavailable: "Vérifie ta connexion et rouvre la discussion.",
    full: "La session en direct est complète.",
    busy: "Un appel est en cours.",
    keys: "Déplace le stylo avec les flèches. Espace commence ou termine le trait.",
    title: "Dessine et devine",
    join: "Rejoindre la partie",
    start: "Lancer la partie",
    again: "Rejouer",
    lobbyButton: "Retour au salon",
    send: "Deviner",
    guess: "Écris ta proposition",
    scores: "Scores",
    feed: "Propositions",
    clear: "Effacer le dessin",
    colour: (index) => ["Noir", "Bleu", "Rouge", "Vert", "Orange", "Violet"][index],
    size: (n) => `Taille ${n}`,
    you: "toi",
    someone: "L'expéditeur",
    away: (name) => `L'hôte de la Yapp de ${name} est hors ligne. La partie reprend à son retour.`,
    waitingHost: (name) => `En attente que l'hôte de la Yapp de ${name} ouvre la partie.`,
    lobby: (count) => `En attente de joueurs (${count} inscrits). L'expéditeur lance la partie à partir de deux.`,
    lobbyHost: (count) => `${count} inscrits. Lance quand tout le monde est là (deux ou plus).`,
    round: (n, total) => `Manche ${n} sur ${total}`,
    picking: (name) => `${name} choisit un mot.`,
    pickingYou: "Choix de ton mot...",
    drawYou: (word) => `Ton mot : ${word}. Dessine-le !`,
    drawOther: (name) => `${name} dessine. Devine le mot !`,
    time: (s) => `${s} s restantes`,
    solved: (name, gain, word) => `${name} a trouvé : ${word} (+${gain}).`,
    timeout: (word) => `Personne n'a trouvé. Le mot était ${word}.`,
    skipped: "Le dessinateur n'a pas choisi de mot. Manche suivante.",
    voidRound: "Le dessinateur n'a pas révélé le mot. Aucun point. Manche suivante.",
    over: (names) => (names ? `Partie terminée. Gagnant : ${names}.` : "Partie terminée."),
    readOnly: "Cette discussion est en lecture seule ici.",
    spectator: "Rejoins la partie pour deviner.",
    noPicture: "Le dessin en direct est indisponible.",
    preview: "Aperçu : ouvre cette appli dans Yappers pour jouer.",
    sendFailed: "Impossible d'envoyer. Réessaie.",
    needTwo: "Il faut deux joueurs pour commencer.",
  },
  "pt-BR": {
    drawingNow: (name) => `${name} está desenhando.`,
    next: "Aguardando o anfitrião…",
    joining: "Entrando…",
    player: "Jogador",
    watch: "Espectador",
    hostLabel: "Anfitrião",
    unavailable: "Verifique sua conexão e reabra a conversa.",
    full: "A sessão ao vivo está lotada.",
    busy: "Há uma chamada em andamento.",
    keys: "Mova a caneta com as setas. Espaço inicia ou termina o traço.",
    title: "Desenhe e adivinhe",
    join: "Entrar no jogo",
    start: "Começar o jogo",
    again: "Jogar de novo",
    lobbyButton: "Voltar ao saguão",
    send: "Adivinhar",
    guess: "Digite seu palpite",
    scores: "Pontos",
    feed: "Palpites",
    clear: "Apagar o desenho",
    colour: (index) => ["Preto", "Azul", "Vermelho", "Verde", "Laranja", "Violeta"][index],
    size: (n) => `Tamanho ${n}`,
    you: "você",
    someone: "Quem enviou",
    away: (name) => `O host do Yapp de ${name} está offline. O jogo continua quando a pessoa voltar.`,
    waitingHost: (name) => `Esperando o host do Yapp de ${name} abrir o jogo.`,
    lobby: (count) => `Esperando jogadores (${count} dentro). Quem enviou começa com dois ou mais.`,
    lobbyHost: (count) => `${count} dentro. Comece quando todos estiverem aqui (dois ou mais).`,
    round: (n, total) => `Rodada ${n} de ${total}`,
    picking: (name) => `${name} está escolhendo uma palavra.`,
    pickingYou: "Escolhendo sua palavra...",
    drawYou: (word) => `Sua palavra: ${word}. Desenhe!`,
    drawOther: (name) => `${name} está desenhando. Adivinhe a palavra!`,
    time: (s) => `${s} s restantes`,
    solved: (name, gain, word) => `${name} acertou: ${word} (+${gain}).`,
    timeout: (word) => `Ninguém acertou. A palavra era ${word}.`,
    skipped: "Quem desenha não escolheu palavra. Próxima rodada.",
    voidRound: "Quem desenha não revelou a palavra. Sem pontos. Próxima rodada.",
    over: (names) => (names ? `Fim de jogo. Vencedor: ${names}.` : "Fim de jogo."),
    readOnly: "Esta conversa é somente leitura aqui.",
    spectator: "Entre no jogo para adivinhar.",
    noPicture: "O desenho ao vivo está indisponível.",
    preview: "Prévia: abra este app no Yappers para jogar.",
    sendFailed: "Não foi possível enviar. Tente de novo.",
    needTwo: "São necessários dois jogadores para começar.",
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

const OVERDUE_MS = 5000;
const live = Boolean(window.webxdc);
const host = window.webxdc ?? previewHost();
const deployer = stringOrEmpty(host.yappers?.deployer);
const deployerName = stringOrEmpty(host.yappers?.deployerName).trim() || text.someone;
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;
const self = host.selfAddr || "local";
const selfName = stringOrEmpty(host.selfName).slice(0, 40);
const hosting = live && canWrite && host.yappers?.isHost === true;

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function randomBelow(max) {
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const bytes = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(bytes);
    if (bytes[0] < limit) return bytes[0] % max;
  }
}

function randomHex(length) {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
}

let state = initialState();
let keeper = hostInitial(settingsFromSetup(null));
let caughtUp = false;
let secret = loadSecret();
// The game and round (`roundKey`) this page last committed to and revealed.
let committedRound = "";
let revealedRound = "";
let joinSentAt = 0;
let failed = false;
const canvas = initialCanvas();
let channel = null;
let liveOff = false;
let refusal = "";
let drawing = null;
let tool = { colour: 0, size: 1 };
let strokeCounter = 0;
let canvasEpoch = 0;
const nonce = randomHex(3);
if (!live) seedPreview();

const el = (id) => document.getElementById(id);
el("title").textContent = text.title;
el("preview").textContent = text.preview;
el("preview").hidden = live;
el("send").textContent = text.send;
el("guess").placeholder = text.guess;
el("guess").setAttribute("aria-label", text.guess);
el("scores-title").textContent = text.scores;
el("feed-title").textContent = text.feed;

const paper = el("paper");
const surface = document.createElement("canvas");
surface.width = GRID;
surface.height = GRID;
paper.append(surface);
const context = surface.getContext?.("2d") ?? null;

function loadSecret() {
  try {
    const held = JSON.parse(globalThis.localStorage?.getItem("guess-secret") ?? "null");
    if (held && Number.isInteger(held.round) && Number.isInteger(held.match) && typeof held.word === "string" && typeof held.salt === "string") return held;
  } catch (_) {
    // A fresh page starts without a secret.
  }
  return null;
}

function saveSecret() {
  try {
    globalThis.localStorage?.setItem("guess-secret", JSON.stringify(secret));
  } catch (_) {
    // The word still works for this page.
  }
}

function send(payload, summary = "") {
  try {
    failed = false;
    host.sendUpdate(payload, summary);
    return true;
  } catch (_) {
    failed = true;
    scheduleRender();
    return false;
  }
}

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function nameOf(addr) {
  return playerOf(state.game, addr)?.n || addr.slice(0, 8);
}

// Rendering -------------------------------------------------------------------

function mask(len) {
  return Array.from({ length: len }, () => "_").join(" ");
}

function secondsLeft(game) {
  return game.endsAt === null ? 0 : Math.max(0, Math.ceil((game.endsAt - Date.now()) / 1000));
}

function render() {
  const game = state.game;
  let phase = "";
  const away = el("away");
  const word = el("word");
  const controls = el("controls");
  const guessRow = el("guess-row");
  const tools = el("tools");
  const iAmIn = Boolean(game && playerOf(game, self));
  const isDrawer = Boolean(canWrite && game && game.drawer === self);
  const canJoin = game && canWrite && !iAmIn && game.phase !== "over" && game.players.length < MAX_PLAYERS;
  const joining = canJoin && joinSentAt && Date.now() - joinSentAt < OVERDUE_MS;
  surface.tabIndex = iAmDrawing() ? 0 : -1;
  if (!iAmDrawing()) {
    cursor.hidden = true;
    drawing = null;
  }
  away.hidden = true;
  word.textContent = "";
  if (!game) {
    paper.hidden = true;
    tools.hidden = true;
    guessRow.hidden = true;
  }
  const buttons = [];
  const button = (label, onClick, className = "btn") => {
    const node = element("button", className, label);
    node.type = "button";
    node.addEventListener("click", onClick);
    buttons.push(node);
  };

  if (!game) {
    phase = text.waitingHost(deployerName);
    if (!hosting) {
      away.hidden = false;
      away.textContent = text.away(deployerName);
    }
  } else {
    // After the host's time-up it waits for the drawer's reveal, up to the grace.
    const grace = game.phase === "draw" && game.timeUp ? REVEAL_GRACE_MS : 0;
    const overdue = game.endsAt !== null && Date.now() > game.endsAt + grace + OVERDUE_MS;
    if ((overdue || (canJoin && joinSentAt && !joining)) && !hosting) {
      away.hidden = false;
      away.textContent = text.away(deployerName);
    }
    const head = game.round > 0 ? `${text.round(game.round, game.rounds)} · ` : "";
    if (game.phase === "lobby") {
      phase = hosting ? text.lobbyHost(game.players.length) : text.lobby(game.players.length);
    } else if (game.phase === "pick") {
      phase = head + (isDrawer ? text.pickingYou : text.picking(nameOf(game.drawer)));
    } else if (game.phase === "draw" && game.timeUp) {
      phase = head + text.next;
      word.textContent = mask(game.len);
    } else if (game.phase === "draw") {
      const time = text.time(secondsLeft(game));
      phase = isDrawer && ownSecret(game)
        ? `${head}${text.drawYou(secret.word)} ${time}`
        : `${head}${(canWrite && iAmIn ? text.drawOther : text.drawingNow)(nameOf(game.drawer))} ${time}`;
      word.textContent = isDrawer && ownSecret(game) ? secret.word : mask(game.len);
    } else if (game.phase === "between") {
      phase = head + describeOutcome(game);
      word.textContent = game.word ?? "";
    } else {
      phase = text.over(winners(game).map((player) => player.n).join(", "));
    }

    const showPaper = game.phase === "draw" || game.phase === "between" || game.phase === "pick";
    paper.hidden = !showPaper;
    tools.hidden = !iAmDrawing();
    guessRow.hidden = game.timeUp || !(canWrite && iAmIn && !isDrawer && game.phase === "draw");
    if (canJoin) {
      button(joining ? text.joining : text.join, joinGame, "btn primary");
      buttons[0].disabled = Boolean(joining);
    }
    if (canWrite && hosting && (game.phase === "lobby" || game.phase === "over")) {
      const ready = game.players.length >= 2;
      button(game.phase === "over" ? text.again : ready ? text.start : text.needTwo, () => hostAct(() => startGame(keeper, Date.now())), "btn primary");
      if (!ready) buttons[buttons.length - 1].disabled = true;
    }
    if (canWrite && hosting && game.phase === "over") button(text.lobbyButton, () => hostAct(() => backToLobby(keeper)));
  }
  const message = [
    failed && text.sendFailed, phase,
    [`${text.hostLabel} · ${hosting ? text.you : deployerName}`,
      !canWrite ? text.readOnly : game && (iAmIn ? text.player : text.watch)].filter(Boolean).join(" · "),
    joining ? text.joining : canJoin && text.spectator,
    game?.phase === "over" && (hosting ? text.again : text.next),
    liveOff && text.noPicture, refusal,
    document.activeElement === surface && text.keys,
  ].filter(Boolean).join("\n");
  if (el("status").textContent !== message) el("status").textContent = message;
  if (controls.children.length !== buttons.length || buttons.some((node, j) =>
    node.textContent !== controls.children[j].textContent || node.disabled !== controls.children[j].disabled)) {
    controls.replaceChildren(...buttons);
  }
  renderTools();
  renderScores();
  paintCanvas();
}

function describeOutcome(game) {
  if (game.outcome === "solved") return text.solved(nameOf(game.solver ?? ""), game.gain, game.word ?? "");
  if (game.outcome === "timeout") return text.timeout(game.word ?? "");
  if (game.outcome === "skipped") return text.skipped;
  return text.voidRound;
}

function renderScores() {
  const game = state.game;
  const list = el("scores");
  el("scores-title").hidden = !game?.players.length;
  el("feed-title").hidden = !game || !state.feed.some((entry) => entry.round === game.round);
  if (!game) {
    list.replaceChildren();
    el("feed").replaceChildren();
    return;
  }
  list.replaceChildren(
    ...ranking(game).map((player) => {
      const row = element("li", `${player.a === game.drawer && game.phase === "draw" ? "drawing" : ""} ${player.a === self ? "me" : ""}`.trim());
      row.append(element("span", "", player.a === self ? (live && player.n ? `${player.n} (${text.you})` : text.you) : player.n), element("span", "", String(player.s)));
      return row;
    }),
  );
  el("feed").replaceChildren(
    ...state.feed
      .filter((entry) => entry.round === game.round)
      .slice(-12)
      .map((entry) => {
        const row = element("li");
        row.append(element("span", "", nameOf(entry.a)), element("span", "", entry.w));
        return row;
      }),
  );
}

function renderTools() {
  const tools = el("tools");
  if (tools.hidden) return;
  if (tools.children.length) {
    Array.from(tools.children).forEach((node, index) => {
      if (index < PALETTE + SIZES.length) {
        node.setAttribute("aria-pressed", String(index < PALETTE ? tool.colour === index : tool.size === index - PALETTE));
      }
    });
    return;
  }
  const swatches = Array.from({ length: PALETTE }, (_, index) => {
    const swatch = element("button", "swatch");
    swatch.type = "button";
    swatch.setAttribute("aria-label", text.colour(index));
    swatch.title = text.colour(index);
    swatch.setAttribute("aria-pressed", tool.colour === index ? "true" : "false");
    swatch.style = `--swatch: var(--pen-${index})`;
    swatch.addEventListener("click", () => {
      tool = { ...tool, colour: index };
      renderTools();
    });
    return swatch;
  });
  const sizes = SIZES.map((value, index) => {
    const node = element("button", "btn size");
    node.type = "button";
    node.setAttribute("aria-label", text.size(index + 1));
    node.setAttribute("aria-pressed", tool.size === index ? "true" : "false");
    const dot = element("i");
    dot.style = `--dot: ${Math.max(6, Math.round(value / 1.6))}px`;
    node.append(dot);
    node.addEventListener("click", () => {
      tool = { ...tool, size: index };
      renderTools();
    });
    return node;
  });
  const clear = element("button", "btn danger", text.clear);
  clear.type = "button";
  clear.addEventListener("click", clearDrawing);
  tools.replaceChildren(...swatches, ...sizes, clear);
}

// Actions ------------------------------------------------------------------------

function joinGame() {
  if (!canWrite || (state.game && playerOf(state.game, self))) return;
  if (send(createJoin(selfName))) joinSentAt = Date.now();
  scheduleRender();
}

function hostAct(action) {
  if (!hosting) return;
  action();
  publish();
  render();
}

el("send").addEventListener("click", submitGuess);
el("guess").addEventListener("keydown", (event) => {
  if (event.key === "Enter") submitGuess();
});

function submitGuess() {
  const game = state.game;
  const input = el("guess");
  const value = stringOrEmpty(input.value).trim();
  if (!canWrite || !game || game.timeUp || game.phase !== "draw" || !value) return;
  if (send(createGuess(game.round, value))) input.value = "";
}

// The host ------------------------------------------------------------------------

function publish() {
  if (!hosting || !caughtUp) return;
  const payload = hostPublish(keeper);
  if (payload) send(payload, "");
}

function markCaughtUp() {
  if (caughtUp || !hosting) return;
  caughtUp = true;
  hostResume(keeper, Date.now());
  publish();
}

// The drawer ----------------------------------------------------------------------

// A secret belongs to one round of one game: the next game's round 1 never
// reuses the word the last game's round 1 already revealed.
function roundKey(game) {
  return `${game.match}:${game.round}`;
}

function ownSecret(game) {
  return Boolean(secret) && secret.round === game.round && secret.match === game.match;
}

function maybeCommit() {
  const game = state.game;
  if (!game || !canWrite || game.phase !== "pick" || game.drawer !== self) return;
  if (committedRound === roundKey(game)) return;
  if (!ownSecret(game)) {
    secret = { ...makeSecret(game.lang, game.round, randomBelow, randomHex), match: game.match };
    saveSecret();
  }
  committedRound = roundKey(game);
  send(createCommit(secret));
}

// The drawer reveals on a matching guess, or once the host's own clock says
// the time is up: this device's clock may be off from the host's.
function maybeReveal(reason) {
  const game = state.game;
  if (!game || !secret || !canWrite || game.phase !== "draw" || game.drawer !== self) return;
  if (!ownSecret(game) || revealedRound === roundKey(game) || game.commit !== secret.commit) return;
  if (reason === "time" && !game.timeUp) return;
  revealedRound = roundKey(game);
  send(createReveal(secret));
}

function onGuess(update) {
  const payload = update?.payload ?? update;
  const sender = updateSender(update);
  const game = state.game;
  if (!game || !secret || payload?.kind !== "guess" || sender === self) return;
  if (payload.round !== secret.round || game.phase !== "draw") return;
  if (normalize(stringOrEmpty(payload.w)) === normalize(secret.word)) maybeReveal("guess");
}

// Drawing ----------------------------------------------------------------------------

function inkColour(index) {
  const value = globalThis.getComputedStyle?.(document.documentElement)?.getPropertyValue(`--pen-${index}`);
  return String(value || "").trim() || "currentColor";
}

function paintCanvas() {
  if (!context) return;
  context.clearRect(0, 0, GRID, GRID);
  for (const stroke of strokesOf(canvas)) {
    context.save();
    context.strokeStyle = inkColour(stroke.c);
    context.fillStyle = context.strokeStyle;
    context.lineWidth = SIZES[stroke.w] ?? SIZES[1];
    context.lineCap = "round";
    context.lineJoin = "round";
    const points = stroke.p;
    context.beginPath();
    context.moveTo(points[0], points[1]);
    for (let index = 2; index + 1 < points.length; index += 2) context.lineTo(points[index], points[index + 1]);
    if (points.length <= 4 && points[0] === points[points.length - 2] && points[1] === points[points.length - 1]) {
      context.arc(points[0], points[1], (SIZES[stroke.w] ?? 14) / 2, 0, Math.PI * 2);
      context.fill();
    } else {
      context.stroke();
    }
    context.restore();
  }
}

function pointOf(event) {
  const rect = surface.getBoundingClientRect?.() ?? { left: 0, top: 0, width: GRID, height: GRID };
  const x = ((event.clientX - rect.left) / (rect.width || GRID)) * GRID;
  const y = ((event.clientY - rect.top) / (rect.height || GRID)) * GRID;
  return [Math.max(0, Math.min(GRID, Math.round(x))), Math.max(0, Math.min(GRID, Math.round(y)))];
}

function iAmDrawing() {
  const game = state.game;
  return Boolean(canWrite && game && game.phase === "draw" && !game.timeUp && game.drawer === self);
}

function emit(frame) {
  if (!channel || liveOff) return;
  const bytes = encodeFrame(frame);
  if (!bytes) return;
  try {
    channel.send(bytes);
  } catch (_) {
    liveOff = true;
  }
}

surface.addEventListener("pointerdown", (event) => {
  if (!iAmDrawing() || drawing) return;
  event.preventDefault?.();
  surface.setPointerCapture?.(event.pointerId);
  beginStroke(pointOf(event));
});

function beginStroke(point) {
  strokeCounter += 1;
  drawing = { i: `${nonce}${strokeCounter.toString(36)}`, c: tool.colour, w: tool.size, p: point, sent: 0 };
  canvas.strokes.set(drawing.i, drawing);
  paintCanvas();
}

surface.addEventListener("pointermove", (event) => {
  if (!drawing) return;
  const samples = event.getCoalescedEvents?.() ?? [event];
  for (const sample of samples.length > 0 ? samples : [event]) {
    const [x, y] = pointOf(sample);
    const last = drawing.p.length;
    if (Math.hypot(x - drawing.p[last - 2], y - drawing.p[last - 1]) >= 3 && last < 4000) drawing.p.push(x, y);
  }
  paintCanvas();
});

function flushStroke() {
  if (!drawing || !state.game || drawing.p.length - drawing.sent < 2) return;
  const from = Math.max(0, drawing.sent - 2);
  const chunk = drawing.p.slice(from);
  emit({ t: "s", r: state.game.round, k: canvasEpoch, i: drawing.i, o: from / 2, c: drawing.c, w: drawing.w, p: chunk.length === 2 ? [...chunk, ...chunk] : chunk.slice(0, 1200) });
  drawing.sent = drawing.p.length;
}

function endStroke() {
  if (!drawing) return;
  if (drawing.p.length === 2) drawing.p.push(drawing.p[0], drawing.p[1]);
  flushStroke();
  drawing = null;
}
surface.addEventListener("pointerup", endStroke);
surface.addEventListener("pointercancel", endStroke);

// Keep the keyboard cursor out of the drawing and the shared strokes.
const cursor = document.createElement("span");
cursor.hidden = true;
document.getElementById("paper").append(cursor);
let x = GRID / 2;
let y = GRID / 2;
function showCursor() {
  cursor.hidden = !iAmDrawing();
  cursor.className = drawing ? "cursor down" : "cursor";
  cursor.style = `left: ${100 * x / GRID}%; top: ${100 * y / GRID}%`;
}
surface.setAttribute("aria-label", text.keys);
surface.addEventListener("focus", showCursor);
surface.addEventListener("blur", () => {
  cursor.hidden = true;
  endStroke();
});
surface.addEventListener("keydown", (event) => {
  if (!iAmDrawing()) return;
  const step = event.shiftKey ? 40 : 10;
  const delta = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] }[event.key];
  if (event.key === " " || event.key === "Enter") {
    if (!event.repeat) drawing ? endStroke() : beginStroke([x, y]);
  } else if (delta) {
    x = Math.max(0, Math.min(GRID, x + delta[0]));
    y = Math.max(0, Math.min(GRID, y + delta[1]));
    if (drawing) {
      drawing.p.push(x, y);
      if (drawing.p.length >= 4000) endStroke();
      paintCanvas();
    }
  } else return;
  event.preventDefault();
  showCursor();
});

function clearDrawing() {
  if (!iAmDrawing()) return;
  canvasEpoch += 1;
  applyFrame(canvas, { t: "c", r: canvas.round, k: canvasEpoch });
  emit({ t: "c", r: canvas.round, k: canvasEpoch });
  paintCanvas();
}

// Updates, realtime, clock -----------------------------------------------------------

function syncRound() {
  const round = state.game?.round ?? 0;
  if (canvas.round !== round) {
    resetCanvas(canvas, round);
    canvasEpoch = 0;
    drawing = null;
  }
}

// Yappers checkpoints (`checkpoint.js`): a checkpoint part reaches the handler as the operations
// it carries, and a share that is nearly full sends one.
const checkpoints = createCheckpointer(host, (own) => checkpointEntries(own, state));
host.setUpdateListener(
  checkpoints.listen((update) => {
    state = reduce(state, update, deployer);
    syncRound();
    onGuess(update);
    if (hosting) {
      hostFold(keeper, update, Date.now(), self);
      const info = update?.info;
      if (info && typeof info.serial === "number" && typeof info.max_serial === "number") {
        if (info.serial >= info.max_serial) markCaughtUp();
        else if (caughtUp) {
          // The stored log is still coming in, though the wait for it ran out:
          // publish and resume again once it is in.
          caughtUp = false;
          keeper.resumed = false;
        }
      }
      publish();
    }
    maybeCommit();
    maybeReveal("time");
    scheduleRender();
  }),
);
checkpoints.watch();

let pendingFrame = null;
function scheduleRender() {
  if (pendingFrame !== null) return;
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = null;
    render();
  });
}

if (typeof host.joinRealtimeChannel === "function") {
  try {
    channel = host.joinRealtimeChannel();
    channel.setListener((bytes) => {
      const frame = decodeFrame(bytes);
      if (!frame || !state.game || state.game.phase === "lobby") return;
      applyFrame(canvas, frame);
      paintCanvas();
    });
    channel.joined?.catch((error) => {
      refusal = (error?.reason === "busy" ? text.busy : error?.reason === "full" ? text.full : text.unavailable);
      liveOff = true;
      scheduleRender();
    });
  } catch (error) {
    refusal = (error?.reason === "busy" ? text.busy : error?.reason === "full" ? text.full : text.unavailable);
    channel = null;
    liveOff = true;
  }
} else {
  liveOff = live;
}

if (hosting) setTimeout(markCaughtUp, 1500);

if (live) {
  const timer = setInterval(() => {
    if (hosting && caughtUp && hostTick(keeper, Date.now())) publish();
    maybeReveal("time");
    maybeCommit();
    if (drawing) flushStroke();
    scheduleRender();
  }, 1000);
  timer?.unref?.();
  const frames = setInterval(() => {
    if (drawing) flushStroke();
  }, 120);
  frames?.unref?.();
  const snapshots = setInterval(() => {
    if (iAmDrawing()) for (const frame of snapshotFrames(canvas)) emit(frame);
  }, 3000);
  snapshots?.unref?.();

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
  const game = {
    v: 1,
    kind: "state",
    rev: 3,
    phase: "draw",
    round: 1,
    rounds: 3,
    secs: 90,
    lang: "en",
    players: [
      { a: "preview-host", n: "Ada", s: 75 },
      { a: "preview-you", n: "You", s: 0 },
      { a: "preview-emre", n: "Emre", s: 25 },
    ],
    drawer: "preview-emre",
    len: 6,
    commit: "0".repeat(64),
    endsAt: Date.now() + 60_000,
    word: null,
    solver: null,
    outcome: null,
    gain: 0,
  };
  state = reduce(state, { payload: game, yappers: { sender: { addr: sender }, sequence: 1 } }, sender);
  resetCanvas(canvas, 1);
  applyFrame(canvas, { t: "s", r: 1, k: 0, i: "a", o: 0, c: 1, w: 1, p: [200, 700, 350, 300, 500, 700, 650, 300, 800, 700] });
}
