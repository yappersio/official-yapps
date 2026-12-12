// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Whiteboard. Strokes are drawn with pointer events; a pen that is down streams
// its new points on the realtime channel as previews, and a finished stroke is
// batched into a shared update everyone folds the same way (logic.js).

import {
  GRID,
  PALETTE,
  SIZES,
  applyLive,
  canClear,
  createClear,
  createUndo,
  decodeLive,
  encodeLive,
  expireLive,
  initialLive,
  initialState,
  liveFrame,
  packBatches,
  reduce,
  settleLive,
  strokesFromPath,
  updateSender,
  visibleStrokes,
} from "./logic.js";
import { checkpointEntries } from "./logic.js";
import { createCheckpointer } from "./checkpoint.js";

const COPY = {
  en: {
    unavailable: "Check your connection and reopen the chat.",
    full: "The live session is full.",
    busy: "A call is in progress.",
    keys: "Arrows move the pen. Space starts or ends a stroke.",
    title: "Whiteboard",
    pen: "Pen",
    eraser: "Eraser",
    undo: "Undo",
    clear: "Clear",
    colour: (index) => ["Black", "Blue", "Red", "Green", "Orange", "Violet", "Magenta", "Slate"][index],
    size: (index) => `Size ${index + 1}`,
    ready: "Draw on the board. Everyone sees it.",
    readOnly: "This chat is read only here.",
    live: "Live drawing is off. Your strokes are still saved.",
    sendFailed: "A stroke could not be sent. Try again.",
    preview: "Preview: open this app in Yappers to draw together.",
    cleared: "The board was cleared.",
  },
  tr: {
    unavailable: "Bağlantını kontrol edip sohbeti yeniden aç.",
    full: "Canlı oturum dolu.",
    busy: "Bir görüşme sürüyor.",
    keys: "Oklarla kalemi taşı. Boşlukla çizgiyi başlat veya bitir.",
    title: "Beyaz Tahta",
    pen: "Kalem",
    eraser: "Silgi",
    undo: "Geri al",
    clear: "Temizle",
    colour: (index) => ["Siyah", "Mavi", "Kırmızı", "Yeşil", "Turuncu", "Mor", "Macenta", "Arduvaz"][index],
    size: (index) => `Kalınlık ${index + 1}`,
    ready: "Tahtaya çiz. Herkes görür.",
    readOnly: "Bu sohbet burada salt okunur.",
    live: "Canlı çizim kapalı. Çizgilerin yine de kaydedilir.",
    sendFailed: "Bir çizgi gönderilemedi. Tekrar dene.",
    preview: "Önizleme: birlikte çizmek için bu uygulamayı Yappers'ta aç.",
    cleared: "Tahta temizlendi.",
  },
  de: {
    unavailable: "Prüfe die Verbindung und öffne den Chat erneut.",
    full: "Die Live-Sitzung ist voll.",
    busy: "Ein Anruf läuft.",
    keys: "Pfeiltasten bewegen den Stift. Leertaste startet oder beendet den Strich.",
    title: "Whiteboard",
    pen: "Stift",
    eraser: "Radierer",
    undo: "Rückgängig",
    clear: "Leeren",
    colour: (index) => ["Schwarz", "Blau", "Rot", "Grün", "Orange", "Violett", "Magenta", "Schiefergrau"][index],
    size: (index) => `Größe ${index + 1}`,
    ready: "Zeichne auf die Tafel. Alle sehen es.",
    readOnly: "Dieser Chat ist hier schreibgeschützt.",
    live: "Live-Zeichnen ist aus. Deine Striche werden trotzdem gespeichert.",
    sendFailed: "Ein Strich konnte nicht gesendet werden. Versuch es noch einmal.",
    preview: "Vorschau: Öffne diese App in Yappers, um gemeinsam zu zeichnen.",
    cleared: "Die Tafel wurde geleert.",
  },
  es: {
    unavailable: "Revisa tu conexión y vuelve a abrir el chat.",
    full: "La sesión en vivo está llena.",
    busy: "Hay una llamada en curso.",
    keys: "Mueve el lápiz con las flechas. Espacio inicia o termina el trazo.",
    title: "Pizarra",
    pen: "Lápiz",
    eraser: "Borrador",
    undo: "Deshacer",
    clear: "Borrar todo",
    colour: (index) => ["Negro", "Azul", "Rojo", "Verde", "Naranja", "Violeta", "Magenta", "Gris pizarra"][index],
    size: (index) => `Tamaño ${index + 1}`,
    ready: "Dibuja en la pizarra. Todos lo ven.",
    readOnly: "Este chat es de solo lectura aquí.",
    live: "El dibujo en vivo está apagado. Tus trazos se guardan igual.",
    sendFailed: "No se pudo enviar un trazo. Inténtalo de nuevo.",
    preview: "Vista previa: abre esta app en Yappers para dibujar juntos.",
    cleared: "Se borró la pizarra.",
  },
  fr: {
    unavailable: "Vérifie ta connexion et rouvre la discussion.",
    full: "La session en direct est complète.",
    busy: "Un appel est en cours.",
    keys: "Déplace le stylo avec les flèches. Espace commence ou termine le trait.",
    title: "Tableau blanc",
    pen: "Crayon",
    eraser: "Gomme",
    undo: "Annuler",
    clear: "Effacer tout",
    colour: (index) => ["Noir", "Bleu", "Rouge", "Vert", "Orange", "Violet", "Magenta", "Gris ardoise"][index],
    size: (index) => `Taille ${index + 1}`,
    ready: "Dessine sur le tableau. Tout le monde le voit.",
    readOnly: "Cette discussion est en lecture seule ici.",
    live: "Le dessin en direct est coupé. Tes traits sont quand même enregistrés.",
    sendFailed: "Un trait n'a pas pu être envoyé. Réessaie.",
    preview: "Aperçu : ouvre cette appli dans Yappers pour dessiner ensemble.",
    cleared: "Le tableau a été effacé.",
  },
  "pt-BR": {
    unavailable: "Verifique sua conexão e reabra a conversa.",
    full: "A sessão ao vivo está lotada.",
    busy: "Há uma chamada em andamento.",
    keys: "Mova a caneta com as setas. Espaço inicia ou termina o traço.",
    title: "Quadro branco",
    pen: "Caneta",
    eraser: "Borracha",
    undo: "Desfazer",
    clear: "Limpar",
    colour: (index) => ["Preto", "Azul", "Vermelho", "Verde", "Laranja", "Violeta", "Magenta", "Cinza-ardósia"][index],
    size: (index) => `Tamanho ${index + 1}`,
    ready: "Desenhe no quadro. Todos veem.",
    readOnly: "Esta conversa é somente leitura aqui.",
    live: "O desenho ao vivo está desligado. Seus traços continuam salvos.",
    sendFailed: "Não foi possível enviar um traço. Tente de novo.",
    preview: "Prévia: abra este app no Yappers para desenhar juntos.",
    cleared: "O quadro foi limpo.",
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
const clearer = typeof host.yappers?.deployer === "string" ? host.yappers.deployer : "";
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;
const self = host.selfAddr || "local";
const selfName = String(host.selfName || "").slice(0, 40);
const nonce = Math.random().toString(36).slice(2, 7);

let state = initialState();
const previews = initialLive();
/// Strokes this device drew that its own update has not come back for yet.
const local = new Map();
let counter = 0;
let tool = "pen";
let colour = 0;
let size = 1;
let drawing = null;
let outbox = [];
let flushTimer = null;
let liveTimer = null;
let channel = null;
let liveOff = false;
let refusal = "";
let clearedNotice = false;
let sendFailed = false;

const title = document.getElementById("title");
const previewBanner = document.getElementById("preview");
const status = document.getElementById("status");
const board = document.getElementById("board");
const tools = document.getElementById("tools");
const colours = document.getElementById("colours");
const sizes = document.getElementById("sizes");

title.textContent = text.title;
previewBanner.textContent = text.preview;
previewBanner.hidden = live;

const canvas = document.createElement("canvas");
canvas.width = GRID;
canvas.height = GRID;
canvas.tabIndex = canWrite ? 0 : -1;
board.append(canvas);
const context = canvas.getContext?.("2d") ?? null;

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function inkColour(index) {
  const value = globalThis.getComputedStyle?.(document.documentElement)?.getPropertyValue(`--pen-${index}`);
  return String(value || "").trim() || "currentColor";
}

function paint(stroke, colours) {
  if (!context) return;
  context.save();
  context.globalCompositeOperation = stroke.e ? "destination-out" : "source-over";
  context.strokeStyle = stroke.e ? colours[0] : colours[stroke.c] ?? colours[0];
  context.fillStyle = context.strokeStyle;
  context.lineWidth = SIZES[stroke.w] ?? SIZES[1];
  context.lineCap = "round";
  context.lineJoin = "round";
  const points = stroke.p;
  context.beginPath();
  context.moveTo(points[0], points[1]);
  for (let index = 2; index + 1 < points.length; index += 2) context.lineTo(points[index], points[index + 1]);
  if (points.length === 2 || (points.length === 4 && points[0] === points[2] && points[1] === points[3])) {
    context.arc(points[0], points[1], (SIZES[stroke.w] ?? 10) / 2, 0, Math.PI * 2);
    context.fill();
  } else {
    context.stroke();
  }
  context.restore();
}

function redraw() {
  if (!context) return;
  context.clearRect(0, 0, GRID, GRID);
  const palette = Array.from({ length: PALETTE }, (_, index) => inkColour(index));
  const merged = visibleStrokes(state).concat(
    [...local.values()].filter((stroke) => stroke.k >= state.epoch),
  );
  merged.sort((a, b) => a.t - b.t);
  for (const stroke of merged) paint(stroke, palette);
  expireLive(previews, Date.now());
  for (const stroke of previews.values()) paint(stroke, palette);
  if (drawing && drawing.path.length >= 2) {
    paint({ c: colour, w: size, e: tool === "eraser" ? 1 : 0, p: drawing.path.length === 2 ? [...drawing.path, ...drawing.path] : drawing.path }, palette);
  }
}

let frame = null;
function scheduleRedraw() {
  if (frame !== null) return;
  frame = requestAnimationFrame(() => {
    frame = null;
    redraw();
    renderStatus();
  });
}

function renderStatus() {
  const message = [
    canWrite ? text.ready : text.readOnly,
    sendFailed && text.sendFailed,
    clearedNotice && text.cleared,
    liveOff && text.live, refusal,
    document.activeElement === canvas && text.keys,
  ].filter(Boolean).join("\n");
  if (status.textContent !== message) status.textContent = message;
}

function buttons() {
  const group = document.activeElement?.parentElement;
  const index = [tools, colours, sizes].includes(group) ? [...group.children].indexOf(document.activeElement) : -1;
  tools.setAttribute("aria-label", text.title);
  const make = (label, onClick, className = "btn") => {
    const button = element("button", className, label);
    button.type = "button";
    button.disabled = !canWrite;
    button.addEventListener("click", onClick);
    return button;
  };
  const pen = make(text.pen, () => setTool("pen"));
  const eraser = make(text.eraser, () => setTool("eraser"));
  pen.setAttribute("aria-pressed", tool === "pen" ? "true" : "false");
  eraser.setAttribute("aria-pressed", tool === "eraser" ? "true" : "false");
  const parts = [pen, eraser, make(text.undo, undo)];
  if (canClear(self, clearer)) parts.push(make(text.clear, clearBoard, "btn danger"));
  tools.replaceChildren(...parts);

  colours.replaceChildren(
    ...Array.from({ length: PALETTE }, (_, index) => {
      const swatch = element("button", "swatch");
      swatch.type = "button";
      swatch.disabled = !canWrite;
      swatch.setAttribute("aria-label", text.colour(index));
      swatch.title = text.colour(index);
      swatch.setAttribute("aria-pressed", index === colour && tool === "pen" ? "true" : "false");
      swatch.style = `--swatch: var(--pen-${index})`;
      swatch.addEventListener("click", () => {
        colour = index;
        tool = "pen";
        buttons();
      });
      return swatch;
    }),
  );
  sizes.replaceChildren(
    ...SIZES.map((_, index) => {
      const button = element("button", "btn size");
      button.type = "button";
      button.disabled = !canWrite;
      button.setAttribute("aria-label", text.size(index));
      button.setAttribute("aria-pressed", index === size ? "true" : "false");
      const dot = element("i");
      dot.style = `--dot: ${Math.min(28, 4 + index * 6)}px`;
      button.append(dot);
      button.addEventListener("click", () => {
        size = index;
        buttons();
      });
      return button;
    }),
  );
  if (index >= 0) group.children[index].focus();
}

function setTool(next) {
  tool = next;
  buttons();
}

function queueSend(payload) {
  try {
    host.sendUpdate(payload, "");
    sendFailed = false;
    return true;
  } catch (_) {
    sendFailed = true;
    status.textContent = text.sendFailed;
    return false;
  }
}

function flush() {
  flushTimer = null;
  const batch = outbox;
  outbox = [];
  for (const payload of packBatches(batch)) {
    // A stroke nobody else will get is not kept on this page either.
    if (!queueSend(payload)) {
      for (const stroke of payload.strokes) local.delete(stroke.i);
      scheduleRedraw();
    }
  }
}

function commit(strokes) {
  for (const stroke of strokes) local.set(stroke.i, stroke);
  outbox.push(...strokes);
  if (flushTimer === null) flushTimer = setTimeout(flush, 700);
}

function undo() {
  if (!canWrite) return;
  const payload = createUndo(mergedState(), self);
  if (!payload) return;
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flush();
  }
  for (const id of payload.ids) local.delete(id);
  queueSend(payload);
}

/// The folded state plus this device's own unsent strokes, so undo sees them too.
function mergedState() {
  const copy = { ...state, strokes: new Map(state.strokes), undone: state.undone };
  for (const stroke of local.values()) copy.strokes.set(`${self}|${stroke.i}`, { ...stroke, author: self });
  return copy;
}

function clearBoard() {
  if (!canWrite || !canClear(self, clearer)) return;
  local.clear();
  outbox = [];
  queueSend(createClear(state));
}

// Pointer drawing ---------------------------------------------------------

function pointOf(event) {
  const rect = canvas.getBoundingClientRect?.() ?? { left: 0, top: 0, width: GRID, height: GRID };
  const x = ((event.clientX - rect.left) / (rect.width || GRID)) * GRID;
  const y = ((event.clientY - rect.top) / (rect.height || GRID)) * GRID;
  return [Math.max(0, Math.min(GRID, Math.round(x))), Math.max(0, Math.min(GRID, Math.round(y)))];
}

function sendLive(final) {
  if (!drawing || !channel || liveOff) return;
  const fresh = drawing.path.slice(drawing.sent > 0 ? drawing.sent - 2 : 0);
  if (fresh.length < 2 || (!final && fresh.length < 4)) return;
  const bytes = encodeLive(
    liveFrame({ id: drawing.id, name: selfName, colour, size, erase: tool === "eraser", points: fresh.slice(0, 400) }),
  );
  drawing.sent = drawing.path.length;
  if (!bytes) return;
  try {
    channel.send(bytes);
  } catch (_) {
    liveOff = true;
  }
}

canvas.addEventListener("pointerdown", (event) => {
  if (!canWrite || drawing) return;
  event.preventDefault?.();
  canvas.setPointerCapture?.(event.pointerId);
  beginStroke(pointOf(event));
});

function beginStroke(point) {
  counter += 1;
  drawing = { id: `${nonce}${counter.toString(36)}`, path: point, sent: 0 };
  liveTimer = setInterval(() => sendLive(false), 100);
  liveTimer?.unref?.();
  scheduleRedraw();
}

canvas.addEventListener("pointermove", (event) => {
  if (!drawing) return;
  const samples = event.getCoalescedEvents?.() ?? [event];
  for (const sample of samples.length > 0 ? samples : [event]) drawing.path.push(...pointOf(sample));
  if (drawing.path.length > 24_000) drawing.path = drawing.path.slice(-24_000);
  scheduleRedraw();
});

function finish() {
  if (!drawing) return;
  clearInterval(liveTimer);
  liveTimer = null;
  sendLive(true);
  const strokes = strokesFromPath(drawing.path, {
    id: drawing.id,
    colour,
    size,
    erase: tool === "eraser",
    at: Date.now(),
    epoch: state.epoch,
  });
  drawing = null;
  if (strokes.length > 0) commit(strokes);
  scheduleRedraw();
}
canvas.addEventListener("pointerup", finish);
canvas.addEventListener("pointercancel", finish);

// Keep the keyboard cursor out of the drawing and the shared strokes.
const cursor = document.createElement("span");
cursor.hidden = true;
document.getElementById("board").append(cursor);
let x = GRID / 2;
let y = GRID / 2;
function showCursor() {
  cursor.hidden = !canWrite;
  cursor.className = drawing ? "cursor down" : "cursor";
  cursor.style = `left: ${100 * x / GRID}%; top: ${100 * y / GRID}%`;
}
canvas.setAttribute("aria-label", text.keys);
canvas.addEventListener("focus", () => { showCursor(); renderStatus(); });
canvas.addEventListener("blur", () => {
  cursor.hidden = true;
  renderStatus();
  finish();
});
canvas.addEventListener("keydown", (event) => {
  if (!canWrite) return;
  const step = event.shiftKey ? 40 : 10;
  const delta = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] }[event.key];
  if (event.key === " " || event.key === "Enter") {
    if (!event.repeat) drawing ? finish() : beginStroke([x, y]);
  } else if (delta) {
    x = Math.max(0, Math.min(GRID, x + delta[0]));
    y = Math.max(0, Math.min(GRID, y + delta[1]));
    if (drawing) {
      drawing.path.push(x, y);
      if (drawing.path.length >= 24000) finish();
      scheduleRedraw();
    }
  } else return;
  event.preventDefault();
  showCursor();
});

// Updates and realtime ----------------------------------------------------

// Yappers checkpoints (`checkpoint.js`): a checkpoint part reaches the handler as the operations
// it carries, and a share that is nearly full sends one.
const checkpoints = createCheckpointer(host, (own) => checkpointEntries(own, state, self));
host.setUpdateListener(
  checkpoints.listen((update) => {
    const before = state.epoch;
    state = reduce(state, update, clearer);
    if (state.epoch > before) {
      clearedNotice = true;
      for (const [id, stroke] of local) if (stroke.k < state.epoch) local.delete(id);
    }
    const payload = update?.payload ?? update;
    if (payload?.kind === "strokes" && Array.isArray(payload.strokes)) {
      clearedNotice = false;
      const ids = payload.strokes.map((stroke) => stroke?.i).filter((id) => typeof id === "string");
      settleLive(previews, ids);
      if (updateSender(update) === self) for (const id of ids) local.delete(id);
    }
    scheduleRedraw();
  }),
);
checkpoints.watch();

if (typeof host.joinRealtimeChannel === "function") {
  try {
    channel = host.joinRealtimeChannel();
    channel.setListener((bytes) => {
      const frameData = decodeLive(bytes);
      if (!frameData) return;
      applyLive(previews, frameData, Date.now());
      scheduleRedraw();
    });
    channel.joined?.catch((error) => {
      refusal = (error?.reason === "busy" ? text.busy : error?.reason === "full" ? text.full : text.unavailable);
      liveOff = true;
      renderStatus();
    });
  } catch (error) {
    refusal = (error?.reason === "busy" ? text.busy : error?.reason === "full" ? text.full : text.unavailable);
    channel = null;
    liveOff = true;
  }
} else {
  liveOff = live;
}

const sweep = setInterval(() => {
  if (previews.size > 0) scheduleRedraw();
}, 1000);
sweep?.unref?.();
buttons();
renderStatus();
redraw();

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
