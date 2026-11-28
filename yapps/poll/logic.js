// MIT License. Copyright (c) 2026 Yappers contributors.
//
// The poll engine. A bot deploys the poll and is its only authority: only the
// deployer's updates carry the question, the options and the counts. A member's
// vote is a request to the bot, never a state change here, so no client can
// invent a count or close the poll.

export const VERSION = 1;

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function countOrZero(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

export function initialState() {
  return {
    question: "",
    options: [],
    counts: {},
    total: 0,
    closed: false,
    endsAt: null,
    localVote: null,
    ready: false,
  };
}

/// The update's author, host-verified when Yappers delivered it.
export function updateSender(update) {
  const verified = update?.yappers?.sender?.addr;
  return typeof verified === "string" ? verified : "";
}

/// Whether `update` is the deployer bot's own authoritative state.
export function isDeployer(update, deployer) {
  return Boolean(deployer) && updateSender(update) === deployer;
}

export function reduce(state, update, deployer) {
  const payload = update?.payload ?? update;
  if (!payload || payload.v !== VERSION) return state;
  if (!isDeployer(update, deployer)) return state;
  if (payload.kind !== "poll") return state;
  const options = Array.isArray(payload.options)
    ? payload.options
        .filter((option) => option && typeof option.id === "string" && option.id)
        .slice(0, 10)
        .map((option) => ({
          id: option.id.slice(0, 32),
          text: stringOrEmpty(option.text).trim().slice(0, 120),
        }))
    : [];
  const counts = {};
  for (const option of options) {
    counts[option.id] = countOrZero(payload.counts?.[option.id]);
  }
  const total = options.reduce((sum, option) => sum + counts[option.id], 0);
  return {
    ...state,
    question: stringOrEmpty(payload.question).trim().slice(0, 300),
    options,
    counts,
    total,
    closed: payload.closed === true,
    endsAt: typeof payload.ends_at_ms === "number" ? payload.ends_at_ms : null,
    ready: options.length > 0,
  };
}

/// The options with their counts, in the order the bot declared them.
export function results(state) {
  return state.options.map((option) => ({
    ...option,
    count: state.counts[option.id] ?? 0,
    percent:
      state.total > 0 ? Math.round(((state.counts[option.id] ?? 0) / state.total) * 100) : 0,
  }));
}

export function canVote(state) {
  return state.ready && !state.closed && state.localVote === null;
}

export function createVote(optionId) {
  return {
    v: VERSION,
    type: "vote",
    kind: "vote",
    option: String(optionId).slice(0, 32),
  };
}

export function markVoted(state, optionId) {
  return { ...state, localVote: String(optionId).slice(0, 32) };
}

export function remainingMs(state, now = Date.now()) {
  if (state.closed || state.endsAt === null) return 0;
  return Math.max(0, state.endsAt - now);
}
