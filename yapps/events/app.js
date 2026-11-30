// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Events: one event per Yapp. The person who sent it sets it up (title, date and time, place,
// description); everyone answers going, maybe or no. The organizer can edit or cancel it, anyone
// can export it as an .ics file, and in a Yappers host "Remind me" sets a reminder on this device
// through `webxdc.notifications` when the person allowed it. Times are stored in UTC and shown in
// each reader's own time zone. It uses only the standard webxdc API plus the optional Yappers
// extras; a standard host simply has no reminders.

import {
  createCancel,
  createEdit,
  createEvent,
  createRsvp,
  displayName,
  eventView,
  initialState,
  localInputToUtc,
  reduce,
  reminderAt,
  REMINDER_ID,
  summaryText,
  toIcs,
  utcToLocalInput,
} from "./logic.js";

const COPY = {
  en: {
    title: "Events",
    subtitle: "Plan something with everyone in this chat.",
    preview: "Preview — open this app in Yappers to share the event.",
    waiting: "The organizer hasn't set up the event yet.",
    formTitle: "Title",
    formWhen: "Date and time",
    formPlace: "Place",
    formDescription: "Description (optional)",
    create: "Create event",
    save: "Save changes",
    discard: "Cancel",
    edit: "Edit",
    cancelEvent: "Cancel event",
    restoreEvent: "Restore event",
    cancelled: "This event is cancelled.",
    cancelledShort: "Cancelled",
    organizedBy: (name) => `Organized by ${name}`,
    organizerTime: (time) => `Organizer's time: ${time}`,
    going: "Going",
    maybe: "Maybe",
    no: "Can't go",
    goingCount: (count) => `${count} going`,
    nobody: "No one yet",
    remind: "Remind me",
    reminded: "Reminder set",
    reminderOff: "Reminders are off for Events. Turn them on in App info.",
    reminderBlocked: "Yapp notifications are off in Yappers settings.",
    reminderFailed: "The reminder could not be set.",
    exportIcs: "Export .ics",
    exported: "The .ics file is ready to send.",
    needTitleAndTime: "Add a title and a date and time.",
    readOnly: "This chat is read only here.",
    sendFailed: "That change could not be sent. Try again.",
    you: "You",
  },
  tr: {
    title: "Etkinlik",
    subtitle: "Bu sohbetteki herkesle bir şey planla.",
    preview: "Önizleme — etkinliği paylaşmak için bu uygulamayı Yappers'ta aç.",
    waiting: "Düzenleyen henüz etkinliği oluşturmadı.",
    formTitle: "Başlık",
    formWhen: "Tarih ve saat",
    formPlace: "Yer",
    formDescription: "Açıklama (isteğe bağlı)",
    create: "Etkinliği oluştur",
    save: "Değişiklikleri kaydet",
    discard: "Vazgeç",
    edit: "Düzenle",
    cancelEvent: "Etkinliği iptal et",
    restoreEvent: "Etkinliği geri al",
    cancelled: "Bu etkinlik iptal edildi.",
    cancelledShort: "İptal",
    organizedBy: (name) => `Düzenleyen: ${name}`,
    organizerTime: (time) => `Düzenleyenin saati: ${time}`,
    going: "Geliyorum",
    maybe: "Belki",
    no: "Gelemem",
    goingCount: (count) => `${count} kişi geliyor`,
    nobody: "Henüz kimse yok",
    remind: "Hatırlat",
    reminded: "Hatırlatma kuruldu",
    reminderOff: "Etkinlik için hatırlatmalar kapalı. Uygulama bilgisi'nden aç.",
    reminderBlocked: "Yapp bildirimleri Yappers ayarlarında kapalı.",
    reminderFailed: "Hatırlatma kurulamadı.",
    exportIcs: ".ics olarak dışa aktar",
    exported: ".ics dosyası göndermeye hazır.",
    needTitleAndTime: "Bir başlık ve tarih-saat ekle.",
    readOnly: "Bu sohbet burada salt okunur.",
    sendFailed: "Bu değişiklik gönderilemedi. Tekrar dene.",
    you: "Sen",
  },
  de: {
    title: "Termine",
    subtitle: "Plane etwas mit allen in diesem Chat.",
    preview: "Vorschau — öffne diese App in Yappers, um den Termin zu teilen.",
    waiting: "Der Termin wurde noch nicht angelegt.",
    formTitle: "Titel",
    formWhen: "Datum und Uhrzeit",
    formPlace: "Ort",
    formDescription: "Beschreibung (optional)",
    create: "Termin anlegen",
    save: "Änderungen speichern",
    discard: "Abbrechen",
    edit: "Bearbeiten",
    cancelEvent: "Termin absagen",
    restoreEvent: "Termin wiederherstellen",
    cancelled: "Dieser Termin ist abgesagt.",
    cancelledShort: "Abgesagt",
    organizedBy: (name) => `Organisiert von ${name}`,
    organizerTime: (time) => `Zeit des Organisators: ${time}`,
    going: "Dabei",
    maybe: "Vielleicht",
    no: "Nicht dabei",
    goingCount: (count) => `${count} dabei`,
    nobody: "Noch niemand",
    remind: "Erinnern",
    reminded: "Erinnerung gesetzt",
    reminderOff: "Erinnerungen sind für Termine aus. Schalte sie in der App-Info ein.",
    reminderBlocked: "Yapp-Benachrichtigungen sind in den Yappers-Einstellungen aus.",
    reminderFailed: "Die Erinnerung konnte nicht gesetzt werden.",
    exportIcs: "Als .ics exportieren",
    exported: "Die .ics-Datei ist bereit zum Senden.",
    needTitleAndTime: "Gib einen Titel sowie Datum und Uhrzeit an.",
    readOnly: "Dieser Chat ist hier schreibgeschützt.",
    sendFailed: "Diese Änderung konnte nicht gesendet werden. Versuch es noch einmal.",
    you: "Du",
  },
  es: {
    title: "Eventos",
    subtitle: "Planea algo con todos en este chat.",
    preview: "Vista previa — abre esta app en Yappers para compartir el evento.",
    waiting: "Quien organiza aún no ha creado el evento.",
    formTitle: "Título",
    formWhen: "Fecha y hora",
    formPlace: "Lugar",
    formDescription: "Descripción (opcional)",
    create: "Crear evento",
    save: "Guardar cambios",
    discard: "Cancelar",
    edit: "Editar",
    cancelEvent: "Cancelar evento",
    restoreEvent: "Restaurar evento",
    cancelled: "Este evento está cancelado.",
    cancelledShort: "Cancelado",
    organizedBy: (name) => `Organiza ${name}`,
    organizerTime: (time) => `Hora de quien organiza: ${time}`,
    going: "Voy",
    maybe: "Quizás",
    no: "No puedo",
    goingCount: (count) => `${count} van`,
    nobody: "Nadie todavía",
    remind: "Recordarme",
    reminded: "Recordatorio puesto",
    reminderOff: "Los recordatorios de Eventos están desactivados. Actívalos en la Información de la app.",
    reminderBlocked: "Las notificaciones de Yapps están desactivadas en los ajustes de Yappers.",
    reminderFailed: "No se pudo poner el recordatorio.",
    exportIcs: "Exportar .ics",
    exported: "El archivo .ics está listo para enviar.",
    needTitleAndTime: "Añade un título y una fecha y hora.",
    readOnly: "Este chat es de solo lectura aquí.",
    sendFailed: "No se pudo enviar ese cambio. Inténtalo de nuevo.",
    you: "Tú",
  },
  fr: {
    title: "Événements",
    subtitle: "Organise quelque chose avec tout le monde dans ce chat.",
    preview: "Aperçu — ouvre cette app dans Yappers pour partager l'événement.",
    waiting: "L'organisateur n'a pas encore créé l'événement.",
    formTitle: "Titre",
    formWhen: "Date et heure",
    formPlace: "Lieu",
    formDescription: "Description (facultative)",
    create: "Créer l'événement",
    save: "Enregistrer",
    discard: "Annuler",
    edit: "Modifier",
    cancelEvent: "Annuler l'événement",
    restoreEvent: "Rétablir l'événement",
    cancelled: "Cet événement est annulé.",
    cancelledShort: "Annulé",
    organizedBy: (name) => `Organisé par ${name}`,
    organizerTime: (time) => `Heure de l'organisateur : ${time}`,
    going: "J'y vais",
    maybe: "Peut-être",
    no: "Je ne peux pas",
    goingCount: (count) => `${count} y vont`,
    nobody: "Personne pour l'instant",
    remind: "Me rappeler",
    reminded: "Rappel programmé",
    reminderOff: "Les rappels sont désactivés pour Événements. Active-les dans les infos de l'appli.",
    reminderBlocked: "Les notifications des Yapps sont désactivées dans les réglages de Yappers.",
    reminderFailed: "Le rappel n'a pas pu être programmé.",
    exportIcs: "Exporter en .ics",
    exported: "Le fichier .ics est prêt à être envoyé.",
    needTitleAndTime: "Ajoute un titre ainsi qu'une date et une heure.",
    readOnly: "Ce chat est en lecture seule ici.",
    sendFailed: "Cette modification n'a pas pu être envoyée. Réessaie.",
    you: "Toi",
  },
  "pt-BR": {
    title: "Eventos",
    subtitle: "Planeje algo com todo mundo deste chat.",
    preview: "Prévia — abra este app no Yappers para compartilhar o evento.",
    waiting: "Quem organiza ainda não criou o evento.",
    formTitle: "Título",
    formWhen: "Data e hora",
    formPlace: "Local",
    formDescription: "Descrição (opcional)",
    create: "Criar evento",
    save: "Salvar alterações",
    discard: "Cancelar",
    edit: "Editar",
    cancelEvent: "Cancelar evento",
    restoreEvent: "Restaurar evento",
    cancelled: "Este evento foi cancelado.",
    cancelledShort: "Cancelado",
    organizedBy: (name) => `Organizado por ${name}`,
    organizerTime: (time) => `Horário de quem organiza: ${time}`,
    going: "Vou",
    maybe: "Talvez",
    no: "Não vou",
    goingCount: (count) => `${count} vão`,
    nobody: "Ninguém ainda",
    remind: "Lembrar-me",
    reminded: "Lembrete definido",
    reminderOff: "Os lembretes estão desativados para Eventos. Ative-os nas Informações do app.",
    reminderBlocked: "As notificações de Yapps estão desativadas nas configurações do Yappers.",
    reminderFailed: "Não foi possível definir o lembrete.",
    exportIcs: "Exportar .ics",
    exported: "O arquivo .ics está pronto para enviar.",
    needTitleAndTime: "Adicione um título e uma data e hora.",
    readOnly: "Este chat é somente leitura aqui.",
    sendFailed: "Não foi possível enviar essa alteração. Tente de novo.",
    you: "Você",
  },
};

/** The app's language from the reader's own: one of the six, English otherwise. */
export function pickLocale(language) {
  const tag = String(language || "en").toLowerCase();
  if (tag.startsWith("pt")) return "pt-BR";
  for (const code of ["tr", "de", "es", "fr"]) if (tag.startsWith(code)) return code;
  return "en";
}

const locale = pickLocale(navigator.language);
const text = COPY[locale];
const live = Boolean(window.webxdc);
const host = window.webxdc ?? previewHost();
const readerZone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch (_) {
    return "";
  }
})();

document.documentElement.lang = locale;
document.title = text.title;

const identity = { addr: host.selfAddr || "local", name: host.selfName || text.you };
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;
const notifications = host.notifications ?? null;

let state = initialState(host.yappers?.deployer ?? null);
if (!live) seedPreview();

let editing = false;
let reminderSet = false;
let scheduledKey = null;
let reminderStartAt = null;
let reminderFireAt = null;
let reminderFired = false;
let lastRescheduleAt = 0;
let reminderBusy = false;

const REMINDER_REARM_MS = 10 * 60 * 1000;
const REMINDER_RESCHEDULE_MS = 60 * 1000;

const $ = (id) => document.getElementById(id);
const title = $("title");
const subtitle = $("subtitle");
const preview = $("preview");
const status = $("status");
const content = $("content");

title.textContent = text.title;
subtitle.textContent = text.subtitle;
preview.textContent = text.preview;
preview.hidden = live;
if (!canWrite) status.textContent = text.readOnly;

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function button(label, className, onClick, disabled = false) {
  const node = element("button", className, label);
  node.type = "button";
  node.disabled = disabled;
  node.addEventListener("click", onClick);
  return node;
}

function formatWhen(ms, timeZone) {
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "full",
      timeStyle: "short",
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(ms));
  } catch (_) {
    return new Date(ms).toISOString();
  }
}

function zoneLabel(ms, timeZone) {
  try {
    const part = new Intl.DateTimeFormat(locale, {
      timeZoneName: "short",
      ...(timeZone ? { timeZone } : {}),
    })
      .formatToParts(new Date(ms))
      .find((entry) => entry.type === "timeZoneName");
    return part ? part.value : "";
  } catch (_) {
    return "";
  }
}

function field(labelText, input) {
  const label = element("label", "field");
  label.append(element("span", "field-label", labelText), input);
  return label;
}

function eventForm(view) {
  const form = element("form", "event-form");
  const titleInput = element("input");
  titleInput.type = "text";
  titleInput.maxLength = 120;
  titleInput.required = true;
  titleInput.value = view.event?.title ?? "";
  const whenInput = element("input");
  whenInput.type = "datetime-local";
  whenInput.required = true;
  whenInput.value = view.event ? utcToLocalInput(view.event.startsAt) : "";
  const placeInput = element("input");
  placeInput.type = "text";
  placeInput.maxLength = 120;
  placeInput.value = view.event?.place ?? "";
  const descriptionInput = element("textarea");
  descriptionInput.maxLength = 2000;
  descriptionInput.rows = 3;
  descriptionInput.value = view.event?.description ?? "";
  const actions = element("div", "actions");
  const submit = element("button", "primary", view.event ? text.save : text.create);
  submit.type = "submit";
  actions.append(submit);
  if (view.event) actions.append(button(text.discard, "secondary", () => { editing = false; render(); }));
  form.append(
    field(text.formTitle, titleInput),
    field(`${text.formWhen} (${zoneLabel(Date.now(), "") || readerZone})`, whenInput),
    field(text.formPlace, placeInput),
    field(text.formDescription, descriptionInput),
    actions,
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault?.();
    const startsAt = localInputToUtc(whenInput.value);
    const fields = {
      title: titleInput.value,
      startsAt,
      timeZone: readerZone,
      place: placeInput.value,
      description: descriptionInput.value,
    };
    if (!fields.title.trim() || startsAt === null) {
      status.textContent = text.needTitleAndTime;
      return;
    }
    const operation = view.event ? createEdit(fields, identity, state) : createEvent(fields, identity, state);
    if (send(operation)) editing = false;
    render();
  });
  return form;
}

function rsvpList(label, people) {
  const section = element("section", "rsvp-list");
  section.append(element("h3", "", `${label} · ${people.length}`));
  const list = element("ul");
  if (people.length === 0) list.append(element("li", "nobody", text.nobody));
  for (const person of people) list.append(element("li", "", displayName(person.name, person.addr)));
  section.append(list);
  return section;
}

function eventCard(view) {
  const event = view.event;
  const card = element("article", event.cancelled ? "event cancelled" : "event");
  card.append(element("h2", "event-title", event.title));
  if (event.cancelled) card.append(element("p", "badge", text.cancelled));
  const when = element("p", "when", `${formatWhen(event.startsAt, "")} (${zoneLabel(event.startsAt, "")})`);
  card.append(when);
  if (event.timeZone && event.timeZone !== readerZone) {
    card.append(element("p", "meta", text.organizerTime(`${formatWhen(event.startsAt, event.timeZone)} (${zoneLabel(event.startsAt, event.timeZone)})`)));
  }
  if (event.place) card.append(element("p", "place", event.place));
  if (event.description) card.append(element("p", "description", event.description));
  const organizerName = view.isOrganizer ? text.you : displayName(organizerNameOf(event.organizer), event.organizer);
  card.append(element("p", "meta", text.organizedBy(organizerName)));

  const choices = element("div", "rsvp");
  choices.setAttribute("role", "group");
  for (const choice of ["going", "maybe", "no"]) {
    const option = button(text[choice], view.mine === choice ? "choice selected" : "choice", () => {
      send(createRsvp(choice, identity, state));
      render();
    }, !canWrite || event.cancelled);
    option.setAttribute("aria-pressed", String(view.mine === choice));
    choices.append(option);
  }
  card.append(choices);

  const lists = element("div", "lists");
  lists.append(rsvpList(text.going, view.lists.going), rsvpList(text.maybe, view.lists.maybe), rsvpList(text.no, view.lists.no));
  card.append(lists);

  const actions = element("div", "actions");
  if (notifications) {
    const remind = button(reminderSet ? text.reminded : text.remind, reminderSet ? "secondary selected" : "secondary", () => {
      void toggleReminder(view);
    }, event.cancelled || reminderAt(view) === null);
    remind.setAttribute("aria-pressed", String(reminderSet));
    actions.append(remind);
  }
  actions.append(button(text.exportIcs, "secondary", () => exportIcs(view)));
  if (view.isOrganizer && canWrite) {
    actions.append(button(text.edit, "secondary", () => { editing = true; render(); }));
    actions.append(button(event.cancelled ? text.restoreEvent : text.cancelEvent, "danger", () => {
      send(createCancel(!event.cancelled, identity, state));
      render();
    }));
  }
  card.append(actions);
  return card;
}

function organizerNameOf(addr) {
  for (const write of [...state.creates, ...state.edits]) if (write.by === addr && write.name) return write.name;
  const rsvp = state.rsvps[addr];
  return rsvp?.name ?? "";
}

function render() {
  const view = eventView(state, identity.addr);
  // Without a deployer (a standard host), anyone who can write may set the event up first.
  const mayOrganize = canWrite && (view.event ? view.isOrganizer : !state.deployer || state.deployer === identity.addr);
  if (!view.event) {
    content.replaceChildren(mayOrganize ? eventForm(view) : element("p", "empty", text.waiting));
  } else if (editing && view.isOrganizer) {
    content.replaceChildren(eventForm(view));
  } else {
    content.replaceChildren(eventCard(view));
  }
  void syncReminder(view);
}

function send(operation) {
  if (!canWrite) return false;
  const next = reduce(structuredCloneState(state), { payload: operation, yappers: { sender: { addr: identity.addr } } });
  const view = eventView(next, identity.addr);
  try {
    host.sendUpdate(operation, summaryText(view, text, locale, ""));
  } catch (_) {
    status.textContent = text.sendFailed;
    return false;
  }
  state = next;
  return true;
}

function structuredCloneState(value) {
  return JSON.parse(JSON.stringify(value));
}

// "Remind me": one reminder per event, on this device only. The button is there only in a host
// with `webxdc.notifications`; it asks nothing itself -- the host asked when the Yapp opened.
async function toggleReminder(view) {
  if (!notifications) return;
  if (notifications.permission === "off") {
    status.textContent = text.reminderBlocked;
    return;
  }
  if (notifications.permission !== "granted") {
    status.textContent = text.reminderOff;
    return;
  }
  try {
    if (reminderSet) {
      await notifications.cancel(REMINDER_ID);
      reminderSet = false;
      scheduledKey = null;
      reminderStartAt = null;
      reminderFireAt = null;
      reminderFired = false;
    } else {
      await scheduleReminder(view);
      reminderSet = true;
    }
  } catch (error) {
    status.textContent = error?.code === "notifications_off" ? text.reminderBlocked
      : error?.code === "not_granted" ? text.reminderOff : text.reminderFailed;
  }
  render();
}

function reminderKey(view) {
  return view.event ? `${view.event.startsAt}|${view.event.cancelled}|${view.event.title}|${view.event.place}` : "";
}

async function scheduleReminder(view) {
  const at = reminderAt(view);
  if (at === null) throw new Error("nothing to remind of");
  const when = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(new Date(view.event.startsAt));
  await notifications.schedule({
    id: REMINDER_ID,
    at,
    title: view.event.title.slice(0, 64),
    body: [when, view.event.place].filter(Boolean).join(" · ").slice(0, 200),
  });
  scheduledKey = reminderKey(view);
  reminderStartAt = view.event.startsAt;
  reminderFireAt = at;
  reminderFired = false;
  lastRescheduleAt = Date.now();
}

// The organizer moved, renamed or cancelled the event: a set reminder follows it. Once it has
// fired it only comes back when the start itself moved later by ten minutes or more, and no
// automatic reschedule happens more than once a minute.
async function syncReminder(view) {
  if (!notifications || !reminderSet || reminderBusy || scheduledKey === reminderKey(view)) return;
  reminderBusy = true;
  try {
    const now = Date.now();
    const at = reminderAt(view);
    if (at === null) {
      await notifications.cancel(REMINDER_ID);
      reminderSet = false;
      scheduledKey = null;
      reminderStartAt = null;
      reminderFireAt = null;
      reminderFired = false;
      render();
      return;
    }
    let fired = reminderFired || (reminderFireAt !== null && now >= reminderFireAt);
    if (!fired && typeof notifications.list === "function") {
      try {
        const list = await notifications.list();
        if (Array.isArray(list) && !list.some((entry) => entry.id === REMINDER_ID)) fired = true;
      } catch (_) {
        // Without a list, the scheduled time still tells us when it has fired.
      }
    }
    if (fired) {
      reminderFired = true;
      const movedLater =
        reminderStartAt !== null && view.event.startsAt >= reminderStartAt + REMINDER_REARM_MS;
      if (!movedLater || view.event.startsAt <= now) return;
    }
    if (lastRescheduleAt && now - lastRescheduleAt < REMINDER_RESCHEDULE_MS) return;
    lastRescheduleAt = now;
    await scheduleReminder(view);
  } catch (_) {
    // The next change tries again.
  } finally {
    reminderBusy = false;
  }
}

function slug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "event";
}

function exportIcs(view) {
  const ics = toIcs(view, state.creates[0]?.stamp.op ?? "event");
  const name = `${slug(view.event.title)}.ics`;
  if (!live) {
    status.textContent = text.exported;
    return;
  }
  Promise.resolve(host.sendToChat({ file: { name, plainText: ics } })).then(
    () => {
      status.textContent = text.exported;
    },
    () => {
      status.textContent = text.sendFailed;
    },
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

host.setUpdateListener((update) => {
  state = reduce(state, update);
  scheduleRender();
});

if (notifications && notifications.permission === "granted") {
  Promise.resolve(notifications.list()).then(
    (list) => {
      const view = eventView(state, identity.addr);
      const entry = Array.isArray(list) ? list.find((item) => item.id === REMINDER_ID) : null;
      reminderSet = Boolean(entry);
      scheduledKey = reminderSet ? reminderKey(view) : null;
      reminderStartAt = reminderSet ? view.event?.startsAt ?? null : null;
      reminderFireAt = reminderSet ? (typeof entry.at === "number" ? entry.at : reminderAt(view)) : null;
      reminderFired = false;
      scheduleRender();
    },
    () => undefined,
  );
}

render();

function previewHost() {
  return {
    selfAddr: "preview-you",
    selfName: "",
    yappers: { api: 1, context: "dm", canWrite: true, deployer: "preview-you" },
    sendUpdate() {},
    setUpdateListener() {
      return Promise.resolve();
    },
    sendToChat() {
      return Promise.resolve();
    },
  };
}

function seedPreview() {
  const now = Date.now();
  const saturday = new Date(now + 3 * 24 * 60 * 60 * 1000);
  saturday.setHours(17, 0, 0, 0);
  const you = { addr: "preview-you", name: "" };
  const people = [
    { addr: "preview-ada", name: "Ada" },
    { addr: "preview-emre", name: "Emre" },
    { addr: "preview-kenji", name: "Kenji" },
  ];
  const updates = [
    { payload: createEvent({ title: "Board games night", startsAt: saturday.getTime(), timeZone: readerZone, place: "Moda", description: "Bring a game you love." }, you, now - 5000), from: you },
    { payload: createRsvp("going", people[0], now - 4000), from: people[0] },
    { payload: createRsvp("going", people[1], now - 3000), from: people[1] },
    { payload: createRsvp("maybe", people[2], now - 2000), from: people[2] },
  ];
  for (const { payload, from } of updates) {
    state = reduce(state, { payload, yappers: { sender: { addr: from.addr } } });
  }
}
