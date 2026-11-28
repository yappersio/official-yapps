// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Boncuk: claim a bead, see the shared ledger, and ask the bot for your own
// balance. The bot's updates are the ledger; the private balance rides the
// deployer's `balance` host method and is shown only here.

import {
  createClaim,
  initialState,
  markClaimed,
  publicBalance,
  reduce,
  topBalances,
  withBalance,
  withBalanceError,
} from "./logic.js";

const COPY = {
  title: "Boncuk",
  subtitle: "Claim a bead. The bot keeps the ledger.",
  claim: "Claim a bead",
  claimed: "Claim sent. The bot is counting it.",
  total: (count) => (count === 1 ? "1 bead claimed" : `${count} beads claimed`),
  waiting: "Waiting for the bot's ledger…",
  show: "Show my balance",
  showing: "Asking the bot…",
  balance: (count) => `Your private balance: ${count}`,
  unavailable: (code) => `The bot could not answer (${code}).`,
  noHost: "This host cannot ask the bot for a private balance.",
  readOnly: "This chat is read only here.",
  sendFailed: "That claim could not be sent. Try again.",
  preview: "Preview — open this app in Yappers to claim and ask the bot.",
  last: (name, count) => `Last: ${name} +${count}`,
  top: "Top balances",
};

const live = Boolean(window.webxdc);
const host = window.webxdc ?? previewHost();
const deployer = stringOrEmpty(host.yappers?.deployer);
const canWrite = host.yappers ? host.yappers.canWrite !== false : true;
const identity = {
  addr: host.selfAddr || "local",
  name: host.selfName || "You",
};

let state = initialState();
if (!live) seedPreview();

const title = document.getElementById("title");
const subtitle = document.getElementById("subtitle");
const preview = document.getElementById("preview");
const status = document.getElementById("status");
const claim = document.getElementById("claim");
const show = document.getElementById("show");
const privateLine = document.getElementById("private");
const last = document.getElementById("last");
const ledger = document.getElementById("ledger");

title.textContent = COPY.title;
subtitle.textContent = COPY.subtitle;
preview.textContent = COPY.preview;
preview.hidden = live;
claim.textContent = COPY.claim;
show.textContent = COPY.show;
claim.disabled = !canWrite;
show.disabled = !canWrite;

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function render() {
  const rows = topBalances(state).map((row) =>
    element("li", "row", `${row.addr.slice(0, 8)} · ${row.count}`)
  );
  ledger.replaceChildren(...rows);
  ledger.hidden = rows.length === 0;
  last.textContent = state.last
    ? COPY.last(state.last.name || state.last.addr.slice(0, 8), state.last.amount)
    : "";
  last.hidden = !state.last;

  if (!state.ready) {
    status.textContent = COPY.waiting;
  } else if (!canWrite) {
    status.textContent = COPY.readOnly;
  } else {
    status.textContent = COPY.total(state.total);
  }
  claim.disabled = !canWrite || !state.ready;

  if (state.balance !== null) {
    privateLine.textContent = COPY.balance(state.balance);
    privateLine.hidden = false;
  } else if (state.balanceError) {
    privateLine.textContent = COPY.unavailable(state.balanceError);
    privateLine.hidden = false;
  } else {
    privateLine.hidden = true;
  }
}

function send(payload, summary) {
  try {
    host.sendUpdate(payload, summary);
    return true;
  } catch (_) {
    status.textContent = COPY.sendFailed;
    return false;
  }
}

claim.addEventListener("click", () => {
  if (!canWrite || !state.ready) return;
  if (send(createClaim(), `${identity.name} · ${COPY.title}`)) {
    state = markClaimed(state);
    status.textContent = COPY.claimed;
  }
});

show.addEventListener("click", () => {
  if (!canWrite) return;
  if (!host.host || typeof host.host.call !== "function") {
    state = withBalanceError(state, "host_unavailable");
    privateLine.textContent = COPY.noHost;
    privateLine.hidden = false;
    return;
  }
  status.textContent = COPY.showing;
  Promise.resolve(host.host.call("balance", {}))
    .then((value) => {
      state = withBalance(state, value);
      render();
    })
    .catch((error) => {
      state = withBalanceError(state, error?.code || "internal");
      render();
    });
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

function previewHost() {
  return {
    selfAddr: "preview-you",
    selfName: "You",
    yappers: { api: 1, context: "dm", canWrite: true, deployer: "preview-bot" },
    host: { call: () => Promise.resolve({ balance: 3 }) },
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
        kind: "ledger",
        total: 9,
        claims: 4,
        balances: {
          "preview-you": 3,
          "preview-ada": 4,
          "preview-emre": 2,
        },
        last: { addr: "preview-ada", name: "Ada", amount: 1 },
      },
      yappers: { sender: { addr: bot } },
    },
    bot
  );
}
