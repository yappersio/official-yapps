// MIT License. Copyright (c) 2026 Yappers contributors.
//
// A bot-deployed poll. The bot owns the question, the options and the counts;
// members only send their vote and wait for the bot's authoritative update.

import {
  canVote,
  initialState,
  reduce,
  remainingMs,
  results,
  withChoice,
} from "./logic.js";

const COPY = {
  title: "Poll",
  subtitle: "One question, counted by the bot that brought this poll.",
  waiting: "Waiting for the bot to open the poll…",
  closed: "This poll is closed.",
  total: (count) => (count === 1 ? "1 vote" : `${count} votes`),
  vote: "Vote",
  voted: (text) => `Your vote: ${text}`,
  readOnly: "This chat is read only here.",
  sendFailed: "That vote could not be sent. Try again.",
  preview: "Preview — open this app in Yappers to vote.",
  ends: (minutes) => (minutes > 0 ? `Closes in ${minutes} min.` : "Closing…"),
};

const live = Boolean(window.webxdc);
const host = window.webxdc ?? previewHost();
const deployer = stringOrEmpty(host.yappers?.deployer);
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;

let state = initialState();
if (!live) seedPreview();

const title = document.getElementById("title");
const subtitle = document.getElementById("subtitle");
const preview = document.getElementById("preview");
const status = document.getElementById("status");
const question = document.getElementById("question");
const options = document.getElementById("options");
const empty = document.getElementById("empty");

title.textContent = COPY.title;
subtitle.textContent = COPY.subtitle;
preview.textContent = COPY.preview;
preview.hidden = live;

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function render() {
  question.textContent = state.question || COPY.waiting;
  empty.hidden = state.ready;
  if (!state.ready) {
    empty.textContent = COPY.waiting;
  } else if (state.closed) {
    empty.textContent = state.closed ? COPY.closed : "";
    empty.hidden = false;
  }

  const optionsNow = results(state);
  const playable = canWrite && canVote(state);
  options.replaceChildren(
    ...optionsNow.map((option) => {
      const row = element("div", "option");
      const button = element("button", "choice");
      button.type = "button";
      button.disabled = !playable;
      button.setAttribute(
        "aria-label",
        `${COPY.vote} ${option.text}: ${option.count}`
      );
      const label = element("span", "label", option.text);
      const count = element("span", "count", String(option.count));
      const bar = element("span", "bar");
      bar.style = `width:${option.percent}%`;
      button.append(label, count);
      const track = element("span", "track");
      track.append(bar);
      button.addEventListener("click", () => {
        if (!playable) return;
        if (!host.host || typeof host.host.call !== "function") {
          status.textContent = COPY.hostNo;
          return;
        }
        Promise.resolve(host.host.call("vote", { option: option.id }))
          .then(() => {
            state = withChoice(state, option.id);
            render();
          })
          .catch((error) => {
            status.textContent = COPY.refused(error?.code || "internal");
          });
      });
      row.append(button, track);
      return row;
    })
  );

  if (!canWrite) {
    status.textContent = COPY.readOnly;
  } else if (state.localVote) {
    const voted = state.options.find((option) => option.id === state.localVote);
    status.textContent = COPY.voted(voted ? voted.text : state.localVote);
  } else if (state.closed) {
    status.textContent = COPY.closed;
  } else {
    status.textContent = COPY.total(state.total);
  }
  if (state.ready && !state.closed && state.endsAt !== null) {
    status.textContent += ` ${COPY.ends(Math.ceil(remainingMs(state) / 60_000))}`;
  }
}

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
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
  state = reduce(state, update, deployer);
  scheduleRender();
});

render();

function previewHost() {
  return {
    selfAddr: "preview-you",
    selfName: "",
    yappers: { api: 1, context: "dm", canWrite: true, deployer: "preview-bot" },
    host: { call: () => Promise.resolve({ option: "a" }) },
    sendUpdate() {},
    setUpdateListener() {
      return Promise.resolve();
    },
  };
}

function seedPreview() {
  const bot = "preview-bot";
  const now = Date.now();
  state = reduce(
    state,
    {
      payload: {
        v: 1,
        kind: "poll",
        question: "Where should we meet?",
        options: [
          { id: "a", text: "Library" },
          { id: "b", text: "Cafe" },
          { id: "c", text: "Park" },
        ],
        counts: { a: 4, b: 2, c: 1 },
        closed: false,
        ends_at_ms: now + 5 * 60_000,
      },
      yappers: { sender: { addr: bot } },
    },
    bot
  );
}
