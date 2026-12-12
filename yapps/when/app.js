// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Meet time planner. The sender sets the window when sending; everyone marks
// the half hours they are free; the heatmap and the best times follow. Times
// are shown in each viewer's own time zone.

import {
  bestWindows,
  buildGrid,
  clock,
  createMark,
  createRange,
  dayOffsets,
  daysFor,
  formatIso,
  formatOffset,
  heat,
  initialState,
  isMine,
  myRanges,
  reduce,
  withCells,
} from "./logic.js";
import { checkpointEntries } from "./logic.js";
import { createCheckpointer } from "./checkpoint.js";

const COPY = {
  en: {
    legend: "Numbers show how many are free. Outlined times are yours.",
    saved: "Marks saved.",
    saving: "Saving marks…",
    title: "Meet time planner",
    away: (name) => `Waiting for ${name} to set up the planner.`,
    someone: "the sender",
    ready: "Tap the times you are free. Your newest marks replace your older ones.",
    readOnly: "This chat is read only here.",
    zone: (zone, sender) => (sender ? `Times in your time zone, ${zone}. The sender planned in ${sender}.` : `Times in your time zone, ${zone}. The sender's zone is not known yet.`),
    best: "Best times",
    none: "Nobody has marked a time yet.",
    people: (count, total) => `${count} of ${total} free`,
    clear: "Clear my marks",
    day: "Toggle the whole day",
    cell: (label, count, mine) => `${label}: ${count} free${mine ? ", you are free" : ""}`,
    preview: "Preview: open this app in Yappers to plan together.",
    sendFailed: "Your marks could not be sent. Try again.",
  },
  tr: {
    legend: "Sayılar müsait kişi sayısını, çerçeveler senin saatlerini gösterir.",
    saved: "İşaretler kaydedildi.",
    saving: "İşaretler kaydediliyor…",
    title: "Buluşma planlayıcı",
    away: (name) => `${name} planlayıcıyı kurana kadar bekleniyor.`,
    someone: "gönderen",
    ready: "Müsait olduğun saatlere dokun. En yeni işaretlerin eskilerinin yerine geçer.",
    readOnly: "Bu sohbet burada salt okunur.",
    zone: (zone, sender) => (sender ? `Saatler senin saat diliminde, ${zone}. Gönderen ${sender} diliminde planladı.` : `Saatler senin saat diliminde, ${zone}. Gönderenin dilimi henüz bilinmiyor.`),
    best: "En iyi zamanlar",
    none: "Henüz kimse bir zaman işaretlemedi.",
    people: (count, total) => `${total} kişiden ${count} müsait`,
    clear: "İşaretlerimi temizle",
    day: "Bütün günü aç/kapat",
    cell: (label, count, mine) => `${label}: ${count} kişi müsait${mine ? ", sen de müsaitsin" : ""}`,
    preview: "Önizleme: birlikte planlamak için bu uygulamayı Yappers'ta aç.",
    sendFailed: "İşaretlerin gönderilemedi. Tekrar dene.",
  },
  de: {
    legend: "Zahlen zeigen, wie viele Zeit haben. Deine Zeiten sind umrandet.",
    saved: "Zeiten gespeichert.",
    saving: "Zeiten werden gespeichert…",
    title: "Terminfinder",
    away: (name) => `Warte darauf, dass ${name} den Planer einrichtet.`,
    someone: "der Absender",
    ready: "Tippe auf die Zeiten, zu denen du kannst. Deine neuesten Markierungen ersetzen die älteren.",
    readOnly: "Dieser Chat ist hier schreibgeschützt.",
    zone: (zone, sender) => (sender ? `Zeiten in deiner Zeitzone, ${zone}. Der Absender hat in ${sender} geplant.` : `Zeiten in deiner Zeitzone, ${zone}. Die Zeitzone des Absenders ist noch unbekannt.`),
    best: "Beste Zeiten",
    none: "Noch hat niemand eine Zeit markiert.",
    people: (count, total) => `${count} von ${total} haben Zeit`,
    clear: "Meine Markierungen löschen",
    day: "Ganzen Tag umschalten",
    cell: (label, count, mine) => `${label}: ${count} haben Zeit${mine ? ", du hast Zeit" : ""}`,
    preview: "Vorschau: Öffne diese App in Yappers, um gemeinsam zu planen.",
    sendFailed: "Deine Markierungen konnten nicht gesendet werden. Versuch es noch einmal.",
  },
  es: {
    legend: "Los números indican cuántas personas están libres. Tus horarios tienen un borde.",
    saved: "Horarios guardados.",
    saving: "Guardando horarios…",
    title: "Planificador de horarios",
    away: (name) => `Esperando a que ${name} configure el planificador.`,
    someone: "quien lo envió",
    ready: "Toca las horas en que estás libre. Tus marcas nuevas reemplazan las anteriores.",
    readOnly: "Este chat es de solo lectura aquí.",
    zone: (zone, sender) => (sender ? `Horas en tu zona horaria, ${zone}. Quien lo envió planificó en ${sender}.` : `Horas en tu zona horaria, ${zone}. Aún no se conoce la zona de quien lo envió.`),
    best: "Mejores horarios",
    none: "Nadie ha marcado un horario todavía.",
    people: (count, total) => `${count} de ${total} libres`,
    clear: "Borrar mis marcas",
    day: "Alternar todo el día",
    cell: (label, count, mine) => `${label}: ${count} libres${mine ? ", tú estás libre" : ""}`,
    preview: "Vista previa: abre esta app en Yappers para planificar juntos.",
    sendFailed: "No se pudieron enviar tus marcas. Inténtalo de nuevo.",
  },
  fr: {
    legend: "Les chiffres indiquent le nombre de personnes libres. Tes créneaux sont encadrés.",
    saved: "Créneaux enregistrés.",
    saving: "Enregistrement des créneaux…",
    title: "Planificateur de rendez-vous",
    away: (name) => `En attente que ${name} configure le planificateur.`,
    someone: "l'expéditeur",
    ready: "Touche les heures où tu es libre. Tes dernières marques remplacent les anciennes.",
    readOnly: "Cette discussion est en lecture seule ici.",
    zone: (zone, sender) => (sender ? `Heures dans ton fuseau, ${zone}. L'expéditeur a planifié en ${sender}.` : `Heures dans ton fuseau, ${zone}. Le fuseau de l'expéditeur n'est pas encore connu.`),
    best: "Meilleurs créneaux",
    none: "Personne n'a encore marqué d'heure.",
    people: (count, total) => `${count} sur ${total} sont libres`,
    clear: "Effacer mes marques",
    day: "Basculer toute la journée",
    cell: (label, count, mine) => `${label} : ${count} libres${mine ? ", tu es libre" : ""}`,
    preview: "Aperçu : ouvre cette appli dans Yappers pour planifier ensemble.",
    sendFailed: "Tes marques n'ont pas pu être envoyées. Réessaie.",
  },
  "pt-BR": {
    legend: "Os números indicam quantas pessoas estão livres. Seus horários têm contorno.",
    saved: "Horários salvos.",
    saving: "Salvando horários…",
    title: "Planejador de horários",
    away: (name) => `Esperando ${name} configurar o planejador.`,
    someone: "quem enviou",
    ready: "Toque nos horários em que você está livre. Suas marcas novas substituem as antigas.",
    readOnly: "Esta conversa é somente leitura aqui.",
    zone: (zone, sender) => (sender ? `Horários no seu fuso, ${zone}. Quem enviou planejou em ${sender}.` : `Horários no seu fuso, ${zone}. O fuso de quem enviou ainda não é conhecido.`),
    best: "Melhores horários",
    none: "Ninguém marcou um horário ainda.",
    people: (count, total) => `${count} de ${total} livres`,
    clear: "Limpar minhas marcas",
    day: "Alternar o dia todo",
    cell: (label, count, mine) => `${label}: ${count} livres${mine ? ", você está livre" : ""}`,
    preview: "Prévia: abra este app no Yappers para planejar juntos.",
    sendFailed: "Não foi possível enviar suas marcas. Tente de novo.",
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
document.documentElement.lang = locale === "pt-BR" ? "pt-BR" : locale;
const bcp47 = locale;

const live = Boolean(window.webxdc);
const host = window.webxdc ?? previewHost();
const deployer = stringOrEmpty(host.yappers?.deployer);
const deployerName = stringOrEmpty(host.yappers?.deployerName).trim() || text.someone;
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;
const self = host.selfAddr || "local";
const selfName = stringOrEmpty(host.selfName).slice(0, 40);

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function later(callback, ms) {
  const timer = setTimeout(callback, ms);
  timer?.unref?.();
  return timer;
}

let state = initialState();
/// This device's marks before its own update comes back.
let draft = null;
let sendTimer = null;
let sentAt = null;
let notice = "";
if (!live) seedPreview();

const el = (id) => document.getElementById(id);
el("title").textContent = text.title;
el("preview").textContent = text.preview;
el("preview").hidden = live;
el("best-title").textContent = text.best;
el("clear").textContent = text.clear;
el("clear").disabled = !canWrite;
el("clear").addEventListener("click", () => {
  if (!canWrite) return;
  setMine([]);
});

function viewerOffsetAt(ms) {
  return -new Date(ms).getTimezoneOffset();
}

function zoneName() {
  return formatOffset(viewerOffsetAt(Date.now()));
}

function formatDay(iso) {
  try {
    return new Intl.DateTimeFormat(bcp47, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
      new Date(`${iso}T12:00:00Z`),
    );
  } catch (_) {
    return iso;
  }
}

function localLabel(ms) {
  const offset = viewerOffsetAt(ms);
  const shifted = new Date(ms + offset * 60_000);
  const date = formatDay(formatIso(shifted.getTime()));
  return `${date} ${clock(ms, offset)}`;
}

function ranges() {
  return draft ?? myRanges(state, self);
}

function setMine(next) {
  draft = next;
  notice = text.saving;
  if (sendTimer !== null) return render();
  sendTimer = later(() => {
    sendTimer = null;
    try {
      const payload = createMark(draft ?? [], selfName);
      sentAt = payload.at;
      host.sendUpdate(payload, "");
      if (!live) {
        state = reduce(state, { payload, yappers: { sender: { addr: self }, sequence: sentAt } }, deployer);
        draft = null;
        notice = text.saved;
        render();
      }
    } catch (_) {
      draft = null;
      notice = text.sendFailed;
      render();
    }
  }, 600);
  return render();
}

function render() {
  const status = el("status");
  const grid = el("grid");
  const best = el("best");
  const bestTitle = el("best-title");
  const toolbar = el("clear");
  if (!state.planner) {
    status.textContent = [text.away(deployerName), !canWrite && text.readOnly].filter(Boolean).join("\n");
    grid.replaceChildren();
    best.replaceChildren();
    bestTitle.hidden = true;
    toolbar.hidden = true;
    return;
  }
  toolbar.hidden = !canWrite;
  const today = formatIso(Date.now() + viewerOffsetAt(Date.now()) * 60_000);
  const layout = buildGrid(state, { today, viewerOffset: viewerOffsetAt(Date.now()) });
  const heatmap = heat(state, layout);
  const mine = ranges();
  const message = [state.planner.title, canWrite ? text.ready : text.readOnly, notice].filter(Boolean).join("\n");
  if (status.textContent !== message) status.textContent = message;
  el("legend").textContent = text.legend;
  grid.setAttribute("aria-label", state.planner.title || text.title);
  toolbar.disabled = !canWrite || !mine.length;
  const zone = text.zone(zoneName(), layout.provisional ? "" : formatOffset(layout.offset));
  if (el("zone").textContent !== zone) el("zone").textContent = zone;

  const windows = bestWindows(layout, heatmap, 3);
  bestTitle.hidden = false;
  best.replaceChildren(
    ...(windows.length === 0
      ? [textItem("li", text.none)]
      : windows.map((window) => {
          const item = document.createElement("li");
          const range = `${localLabel(window.startMs)} - ${clock(window.endMs, viewerOffsetAt(window.endMs))}`;
          const names = window.who.map((addr) => heatmap.names.get(addr) || "").filter(Boolean).slice(0, 6).join(", ");
          item.textContent = `${range} · ${text.people(window.count, heatmap.voters)}${names ? ` (${names})` : ""}`;
          return item;
        })),
  );

  const columns = layout.days.length;
  grid.style = `grid-template-columns: auto repeat(${columns}, minmax(92px, 1fr))`;
  const children = [textItem("div", "", "corner")];
  for (const day of layout.days) {
    const header = textItem("button", formatDay(day.iso), "daycol");
    header.type = "button";
    header.disabled = !canWrite;
    header.setAttribute("aria-pressed", String(day.cells.every((cell) => isMine(mine, cell))));
    header.setAttribute("aria-label", `${text.day}: ${formatDay(day.iso)}`);
    header.addEventListener("click", () => {
      const all = day.cells.every((cell) => isMine(ranges(), cell));
      setMine(withCells(ranges(), day.cells, !all));
    });
    children.push(header);
  }
  const rows = layout.days[0]?.cells.length ?? 0;
  const top = Math.max(1, state.marks.size);
  for (let row = 0; row < rows; row += 1) {
    children.push(textItem("div", clock(layout.days[0].cells[row].startMs, viewerOffsetAt(layout.days[0].cells[row].startMs)), "timecol"));
    layout.days.forEach((day, dayIndex) => {
      const cell = day.cells[row];
      const entry = heatmap.counts[dayIndex][row];
      const free = isMine(mine, cell);
      const button = textItem("button", entry.count > 0 ? String(entry.count) : "", entry.count > 0 ? "cell" : "cell empty");
      if (free) button.classList.add("mine");
      button.type = "button";
      button.disabled = !canWrite;
      button.style = `--heat: ${Math.min(0.85, (entry.count / top) * 0.85).toFixed(2)}`;
      button.setAttribute("aria-pressed", free ? "true" : "false");
      button.setAttribute("aria-label", text.cell(localLabel(cell.startMs), entry.count, free));
      button.addEventListener("click", () => setMine(withCells(ranges(), [cell], !free)));
      children.push(button);
    });
  }
  const focus = [...grid.children].indexOf(document.activeElement);
  const stride = columns + 1;
  children.forEach((node, index) => {
    if (index % stride === 0) return;
    node.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -stride, ArrowDown: stride }[event.key];
      if (!step) return;
      event.preventDefault();
      const target = index + step;
      if (target % stride !== 0) children[target]?.focus();
    });
  });
  grid.replaceChildren(...children);
  if (focus >= 0) children[focus]?.focus({ preventScroll: true });
}

function textItem(tag, content, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = content;
  return node;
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
    state = reduce(state, update, deployer);
    const payload = update?.payload ?? update;
    if (draft !== null && payload?.kind === "mark" && sendTimer === null) {
      // Our own newest mark came back: the folded state is the truth again.
      const sender = update?.yappers?.sender?.addr;
      if (sender === self && sentAt === payload.at) {
        draft = null;
        notice = text.saved;
      }
    }
    scheduleRender();
  }),
);
checkpoints.watch();

if (live && canWrite && deployer && deployer === self && host.yappers?.isHost === true) {
  // The sending device's page fixes the planner's time zone (and a blank start
  // day) once; a sibling device of the sender, maybe in another zone, never does.
  later(() => {
    if (!state.planner || state.range) return;
    const offset = viewerOffsetAt(Date.now());
    const start = state.planner.start || formatIso(Date.now() + offset * 60_000);
    const days = daysFor(start, state.planner.endText);
    const offs = dayOffsets(start, days, state.planner.fromHour, viewerOffsetAt);
    try {
      host.sendUpdate(createRange(offset, start, offs), "");
    } catch (_) {
      // The planner still works with each viewer's own zone.
    }
  }, 1500);
}

render();

function previewHost() {
  return {
    selfAddr: "preview-you",
    selfName: "You",
    yappers: { api: 1, context: "dm", canWrite: true, deployer: "preview-sender", deployerName: "Ada" },
    sendUpdate() {},
    setUpdateListener() {
      return Promise.resolve();
    },
  };
}

function seedPreview() {
  const sender = "preview-sender";
  const day = new Date(Date.now() + 86_400_000);
  const iso = formatIso(day.getTime());
  const deliver = (payload, addr, sequence) =>
    (state = reduce(state, { payload, yappers: { sender: { addr, device: "d" }, sequence } }, sender));
  deliver({ yappersSetup: { title: "Board games night", start: iso, end: "3", from_hour: 17, to_hour: 22, slot: "h1" } }, sender, 1);
  deliver({ v: 1, kind: "range", off: 0, start: iso }, sender, 2);
  const base = Date.parse(`${iso}T18:00:00Z`) / 1_800_000;
  deliver({ v: 1, kind: "mark", r: [base, base + 3], n: "Ada", at: 1 }, "preview-ada", 1);
  deliver({ v: 1, kind: "mark", r: [base + 2, base + 5], n: "Emre", at: 1 }, "preview-emre", 1);
}
