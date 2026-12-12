// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Checklist: a shared list built from operations. It uses only the standard
// webxdc API; `update.yappers.sender` is read when a Yappers host provides it
// and the payload's own fields are the fallback for any standard host.

import {
  createAdd,
  createCheck,
  createRemove,
  displayName,
  initialState,
  reduce,
  visibleItems,
} from "./logic.js";
import { checkpointEntries } from "./logic.js";
import { createCheckpointer } from "./checkpoint.js";

const COPY = {
  en: {
    hint: "Add an item or tick one off.",
    uncheck: (item) => `Reopen ${item}`,
    progress: (n, total) => `${n} of ${total} complete`,
    title: "Checklist",
    subtitle: "Shared with everyone in this chat.",
    placeholder: "What needs doing?",
    add: "Add",
    addLabel: "New item",
    empty: "Nothing yet. Add the first item.",
    count: (count) => (count === 1 ? "1 item" : `${count} items`),
    addedBy: (name) => `Added by ${name || "someone"}`,
    checkedBy: (name) => `Checked by ${name || "someone"}`,
    remove: (text) => `Remove ${text}`,
    check: (text) => `Mark ${text} as done`,
    readOnly: "This chat is read only here.",
    sendFailed: "That change could not be sent. Try again.",
    preview: "Preview — open this app in Yappers to share the list.",
    you: "You",
  },
  tr: {
    hint: "Madde ekle veya tamamlananı işaretle.",
    uncheck: (item) => `${item} maddesini yeniden aç`,
    progress: (n, total) => `${total} maddenin ${n} tanesi tamamlandı`,
    title: "Yapılacaklar",
    subtitle: "Bu sohbetteki herkesle paylaşılır.",
    placeholder: "Ne yapılmalı?",
    add: "Ekle",
    addLabel: "Yeni madde",
    empty: "Henüz bir şey yok. İlk maddeyi ekle.",
    count: (count) => `${count} madde`,
    addedBy: (name) => `${name || "biri"} ekledi`,
    checkedBy: (name) => `${name || "biri"} işaretledi`,
    remove: (text) => `${text} maddesini kaldır`,
    check: (text) => `${text} maddesini tamamlandı olarak işaretle`,
    readOnly: "Bu sohbet burada salt okunur.",
    sendFailed: "Bu değişiklik gönderilemedi. Tekrar dene.",
    preview: "Önizleme — listeyi paylaşmak için bu uygulamayı Yappers'ta aç.",
    you: "Sen",
  },
  de: {
    hint: "Eintrag hinzufügen oder abhaken.",
    uncheck: (item) => `${item} wieder öffnen`,
    progress: (n, total) => `${n} von ${total} erledigt`,
    title: "Checkliste",
    subtitle: "Geteilt mit allen in diesem Chat.",
    placeholder: "Was ist zu tun?",
    add: "Hinzufügen",
    addLabel: "Neuer Punkt",
    empty: "Noch nichts da. Füge den ersten Punkt hinzu.",
    count: (count) => (count === 1 ? "1 Punkt" : `${count} Punkte`),
    addedBy: (name) => `Hinzugefügt von ${name || "jemandem"}`,
    checkedBy: (name) => `Abgehakt von ${name || "jemandem"}`,
    remove: (text) => `${text} entfernen`,
    check: (text) => `${text} als erledigt markieren`,
    readOnly: "Dieser Chat ist hier schreibgeschützt.",
    sendFailed: "Diese Änderung konnte nicht gesendet werden. Versuch es noch einmal.",
    preview: "Vorschau — öffne diese App in Yappers, um die Liste zu teilen.",
    you: "Du",
  },
  es: {
    hint: "Añade una tarea o márcala como hecha.",
    uncheck: (item) => `Reabrir ${item}`,
    progress: (n, total) => `${n} de ${total} completadas`,
    title: "Lista de tareas",
    subtitle: "Compartida con todos en este chat.",
    placeholder: "¿Qué hay que hacer?",
    add: "Añadir",
    addLabel: "Nueva tarea",
    empty: "Todavía no hay nada. Añade la primera tarea.",
    count: (count) => (count === 1 ? "1 tarea" : `${count} tareas`),
    addedBy: (name) => `Añadida por ${name || "alguien"}`,
    checkedBy: (name) => `Marcada por ${name || "alguien"}`,
    remove: (text) => `Quitar ${text}`,
    check: (text) => `Marcar ${text} como hecha`,
    readOnly: "Este chat es de solo lectura aquí.",
    sendFailed: "No se pudo enviar el cambio. Inténtalo de nuevo.",
    preview: "Vista previa — abre esta app en Yappers para compartir la lista.",
    you: "Tú",
  },
  fr: {
    hint: "Ajoute une tâche ou coche une case.",
    uncheck: (item) => `Rouvrir ${item}`,
    progress: (n, total) => `${n} sur ${total} terminées`,
    title: "Liste de tâches",
    subtitle: "Partagée avec tout le monde dans cette discussion.",
    placeholder: "Qu'y a-t-il à faire ?",
    add: "Ajouter",
    addLabel: "Nouvelle tâche",
    empty: "Rien pour l'instant. Ajoute la première tâche.",
    count: (count) => (count === 1 ? "1 tâche" : `${count} tâches`),
    addedBy: (name) => `Ajoutée par ${name || "quelqu'un"}`,
    checkedBy: (name) => `Cochée par ${name || "quelqu'un"}`,
    remove: (text) => `Retirer ${text}`,
    check: (text) => `Marquer ${text} comme faite`,
    readOnly: "Cette discussion est en lecture seule ici.",
    sendFailed: "La modification n'a pas pu être envoyée. Réessaie.",
    preview: "Aperçu — ouvre cette appli dans Yappers pour partager la liste.",
    you: "Toi",
  },
  "pt-BR": {
    hint: "Adicione um item ou marque um como concluído.",
    uncheck: (item) => `Reabrir ${item}`,
    progress: (n, total) => `${n} de ${total} concluídos`,
    title: "Lista de tarefas",
    subtitle: "Compartilhada com todos nesta conversa.",
    placeholder: "O que precisa ser feito?",
    add: "Adicionar",
    addLabel: "Nova tarefa",
    empty: "Ainda não há nada. Adicione a primeira tarefa.",
    count: (count) => (count === 1 ? "1 tarefa" : `${count} tarefas`),
    addedBy: (name) => `Adicionada por ${name || "alguém"}`,
    checkedBy: (name) => `Marcada por ${name || "alguém"}`,
    remove: (text) => `Remover ${text}`,
    check: (text) => `Marcar ${text} como feita`,
    readOnly: "Esta conversa é somente leitura aqui.",
    sendFailed: "Não foi possível enviar a alteração. Tente de novo.",
    preview: "Prévia — abra este app no Yappers para compartilhar a lista.",
    you: "Você",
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
const form = document.getElementById("add-form");
const input = document.getElementById("new-item");
const addButton = document.getElementById("add-button");
const addLabel = document.getElementById("add-label");
const status = document.getElementById("status");
const list = document.getElementById("list");
form.hidden = !canWrite;

title.textContent = text.title;
subtitle.textContent = text.subtitle;
input.placeholder = text.placeholder;
addLabel.textContent = text.addLabel;
addButton.textContent = text.add;
preview.textContent = text.preview;
preview.hidden = live;
input.disabled = !canWrite;
addButton.disabled = !canWrite;
if (!canWrite) status.textContent = text.readOnly;

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function render() {
  const items = visibleItems(state);
  const focused = document.activeElement;
  const id = focused?.getAttribute?.("data-item");
  const index = [...list.children].findIndex((row) => row.contains?.(focused));
  const action = focused?.className === "remove" ? ".remove" : "input";
  list.replaceChildren(
    ...items.map((item) => {
      const row = element("li", "item");
      const label = element("label", "check");
      const checkbox = element("input");
      checkbox.type = "checkbox";
      checkbox.checked = item.checked;
      checkbox.disabled = !canWrite;
      checkbox.setAttribute("aria-label", (item.checked ? text.uncheck : text.check)(item.text));
      checkbox.setAttribute("data-item", item.id);
      checkbox.addEventListener("change", () => {
        if (!send(createCheck(item.id, checkbox.checked, identity))) checkbox.checked = item.checked;
      });
      const name = element("span", "text", item.text);
      if (item.checked) name.classList.add("done");
      label.append(checkbox, name);

      const meta = element(
        "span",
        "meta",
        text.addedBy(live ? displayName(item.addedBy, item.addedByAddr) : item.addedBy),
      );
      if (item.checked) {
        meta.append(
          " · ",
          element("span", "", text.checkedBy(live ? displayName(item.checkedBy, item.checkedByAddr) : item.checkedBy)),
        );
      }

      const remove = element("button", "remove", "×");
      remove.setAttribute("data-item", item.id);
      remove.hidden = !canWrite;
      remove.type = "button";
      remove.disabled = !canWrite;
      remove.setAttribute("aria-label", text.remove(item.text));
      remove.addEventListener("click", () => send(createRemove(item.id, identity)));

      row.append(label, meta, remove);
      return row;
    }),
  );
  if (index >= 0) {
    const current = items.findIndex((item) => item.id === id);
    const row = list.children[current >= 0 ? current : Math.min(index, items.length - 1)];
    (row?.querySelector(action) ?? input).focus();
  }
  const complete = items.filter((item) => item.checked).length;
  const progress = items.length ? text.progress(complete, items.length) : text.count(0);
  const message = canWrite ? (items.length ? `${progress}\n${text.hint}` : text.empty)
    : `${text.readOnly} ${progress}`;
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

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const value = input.value.trim();
  if (!value || !canWrite) return;
  if (send(createAdd(value, identity))) {
    input.value = "";
    input.focus();
  }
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
// operation idempotently; duplicate delivery changes nothing.
// Yappers checkpoints (`checkpoint.js`): a checkpoint part reaches the handler as the operations
// it carries, and a share that is nearly full sends one.
const checkpoints = createCheckpointer(host, (own) => checkpointEntries(own));
host.setUpdateListener(
  checkpoints.listen((update) => {
    state = reduce(state, update);
    scheduleRender();
  }),
);
checkpoints.watch();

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
  const now = Date.now() - 60_000;
  const ada = { addr: "preview-ada", name: "Ada" };
  const emre = { addr: "preview-emre", name: "Emre" };
  const first = createAdd("Book the community room", ada, now);
  const second = createAdd("Bring the projector", emre, now + 1);
  state = reduce(state, { payload: first, yappers: { sender: { addr: ada.addr } } });
  state = reduce(state, { payload: second, yappers: { sender: { addr: emre.addr } } });
  state = reduce(state, {
    payload: createCheck(first.id, true, identity, now + 2),
    yappers: { sender: { addr: identity.addr } },
  });
}
