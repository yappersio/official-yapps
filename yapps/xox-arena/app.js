// MIT License. Copyright (c) 2026 Yappers contributors.
//
// XOX Arena: the deployer bot is the referee. Joins and moves are requests;
// the bot's "board" update is the only game state this page accepts.

import {
  createJoin,
  createMove,
  initialState,
  markJoined,
  playable,
  reduce,
  selfSeat,
} from "./logic.js";

const COPY = {
  title: "XOX Arena",
  subtitle: "The bot referees; nobody can forge a win.",
  waiting: "Waiting for the referee…",
  watching: "You are watching this game.",
  join: "Join game",
  joined: "You joined. The referee is setting the board.",
  yourTurn: (symbol) => `Your turn: ${symbol}`,
  turn: (symbol) => `The referee is waiting for ${symbol.toUpperCase()}.`,
  won: (symbol) => `${symbol.toUpperCase()} wins.`,
  draw: "It's a draw.",
  cell: (row, column, value) =>
    `Row ${row}, column ${column}: ${value || "empty"}`,
  readOnly: "This chat is read only here.",
  sendFailed: "That move could not be sent. Try again.",
  preview: "Preview — open this app in Yappers to play.",
};

const live = Boolean(window.webxdc);
const host = window.webxdc ?? previewHost();
const deployer = stringOrEmpty(host.yappers?.deployer);
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;
const identity = {
  addr: host.selfAddr || "local",
  name: host.selfName || "",
};

let state = initialState();
if (!live) seedPreview();

const title = document.getElementById("title");
const subtitle = document.getElementById("subtitle");
const preview = document.getElementById("preview");
const status = document.getElementById("status");
const boardNode = document.getElementById("board");
const join = document.getElementById("join");

title.textContent = COPY.title;
subtitle.textContent = COPY.subtitle;
preview.textContent = COPY.preview;
preview.hidden = live;
join.textContent = COPY.join;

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
    status.textContent = COPY.sendFailed;
    return false;
  }
  return true;
}

function render() {
  const mine = selfSeat(state, identity.addr);
  join.hidden = !live || !canWrite || Boolean(mine) || state.localJoin;
  if (!state.ready) {
    status.textContent = COPY.waiting;
  } else if (state.result === "draw") {
    status.textContent = COPY.draw;
  } else if (state.result) {
    status.textContent = COPY.won(state.result);
  } else if (!mine) {
    status.textContent = state.localJoin ? COPY.joined : COPY.watching;
  } else if (state.turn === mine) {
    status.textContent = COPY.yourTurn(mine);
  } else {
    status.textContent = COPY.turn(state.turn);
  }
  if (!canWrite) status.textContent = COPY.readOnly;

  const canPlay = live && canWrite && playable(state, identity.addr);
  boardNode.replaceChildren(
    ...state.board.map((value, cell) => {
      const button = element("button", "cell", value ? value.toUpperCase() : "");
      button.type = "button";
      button.disabled = !canPlay || Boolean(value);
      if (value) button.classList.add(value);
      button.setAttribute(
        "aria-label",
        COPY.cell(Math.floor(cell / 3) + 1, (cell % 3) + 1, value)
      );
      button.addEventListener("click", () => {
        const move = createMove(state, cell);
        if (move) send(move, `${identity.name || "Player"} · ${COPY.title}`);
      });
      return button;
    })
  );
}

join.addEventListener("click", () => {
  if (!live || !canWrite || state.localJoin) return;
  if (send(createJoin(), `${identity.name || "Player"} joined ${COPY.title}`)) {
    state = markJoined(state);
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

host.setUpdateListener((update) => {
  state = reduce(state, update, deployer);
  scheduleRender();
});

render();
setTimeout(() => {
  if (live && canWrite && !state.localJoin && !selfSeat(state, identity.addr)) {
    join.click();
  }
});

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
