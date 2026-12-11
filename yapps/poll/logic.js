// MIT License. Copyright (c) 2026 Yappers contributors.
//
// The poll engine. A poll runs in one of two modes, chosen by its deployer (the
// one who sent it, `webxdc.yappers.deployer`):
//
// - "setup": a person sent it from the Yapps picker and filled in its setup
//   fields. The deployer's first update carries them (`yappersSetup`, ADR 0069).
//   Every member's vote is a shared update, one current vote per member: the
//   newest by (`at`, author sequence, author device) wins, the same on every
//   peer whatever the arrival order. Everyone counts the same votes, so no host
//   has to be online.
// - "bot": a bot deployed it (the host says so, `webxdc.yappers.deployerIsBot`,
//   ADR 0069). Only the bot's updates carry the question, the options and the
//   counts; a member's ballot is a private host call. A person who sent the
//   poll can never switch it to this mode: their "poll" updates count for
//   nothing, so they cannot publish made-up counts.

import { newestPerKey } from "./checkpoint.js";
export const VERSION = 1;
export const MAX_OPTIONS = 10;
export const MIN_OPTIONS = 2;
export const MAX_QUESTION = 300;
export const MAX_OPTION = 120;

function stringOrEmpty(value) {
  return typeof value === "string" ? value : "";
}

function countOrZero(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

export function initialState() {
  return {
    mode: null,
    question: "",
    options: [],
    multiple: false,
    counts: {},
    total: 0,
    closed: false,
    endsAt: null,
    localVote: null,
    ready: false,
    setupSequence: null,
    votes: new Map(),
  };
}

/// The update's author, host-verified when Yappers delivered it.
export function updateSender(update) {
  const verified = update?.yappers?.sender?.addr;
  return typeof verified === "string" ? verified : "";
}

/// Whether `update` is the deployer's own.
export function isDeployer(update, deployer) {
  return Boolean(deployer) && updateSender(update) === deployer;
}

function sequenceOf(update) {
  const sequence = update?.yappers?.sequence;
  return typeof sequence === "number" && Number.isFinite(sequence) ? sequence : 0;
}

function deviceOf(update) {
  return stringOrEmpty(update?.yappers?.sender?.device);
}

/// The poll the sender set up, or null when the values do not make a poll.
export function pollFromSetup(values) {
  if (!values || typeof values !== "object") return null;
  const question = stringOrEmpty(values.question).trim().slice(0, MAX_QUESTION);
  const texts = Array.isArray(values.options)
    ? values.options.map((text) => stringOrEmpty(text).trim().slice(0, MAX_OPTION)).filter(Boolean)
    : [];
  if (!question || texts.length < MIN_OPTIONS) return null;
  return {
    question,
    options: texts.slice(0, MAX_OPTIONS).map((text, index) => ({ id: `o${index}`, text })),
    multiple: values.mode === "multiple",
  };
}

/// Whether device vote `left` is newer than `right` across a member's devices:
/// the device's clock, then the device id, so every peer picks the same one.
function newerAcross(left, right) {
  if (left.at !== right.at) return left.at > right.at;
  return left.device > right.device;
}

function choicesOf(value) {
  if (!Array.isArray(value)) return null;
  const choices = [];
  for (const choice of value.slice(0, MAX_OPTIONS)) {
    if (typeof choice === "string" && choice.length <= 32 && !choices.includes(choice)) {
      choices.push(choice);
    }
  }
  return choices;
}

/// `deployerIsBot` is the host's `webxdc.yappers.deployerIsBot`: only then do the deployer's
/// "poll" updates (question, options, counts) count.
export function reduce(state, update, deployer, deployerIsBot = false) {
  const payload = update?.payload ?? update;
  if (!payload || typeof payload !== "object") return state;

  if (payload.yappersSetup !== undefined) {
    if (!isDeployer(update, deployer) || state.mode === "bot") return state;
    const sequence = sequenceOf(update);
    if (state.mode === "setup" && state.setupSequence !== null && state.setupSequence <= sequence) {
      return state;
    }
    const poll = pollFromSetup(payload.yappersSetup);
    if (!poll) return state;
    return { ...state, ...poll, mode: "setup", setupSequence: sequence, ready: true };
  }

  if (payload.v !== VERSION) return state;

  if (payload.kind === "vote") {
    const voter = updateSender(update);
    const choices = choicesOf(payload.choices);
    if (!voter || choices === null) return state;
    // One device's votes follow its author sequence, whatever its clock says;
    // across a member's devices the newest clock wins. Both are functions of
    // the set of votes, so arrival order never matters.
    const vote = {
      at: typeof payload.at === "number" && Number.isFinite(payload.at) ? payload.at : 0,
      sequence: sequenceOf(update),
      device: deviceOf(update),
      choices,
    };
    let held = state.votes.get(voter);
    if (!held) {
      held = { choices: [], devices: new Map() };
      // The map is the engine's own; changing an entry keeps a long replay linear.
      state.votes.set(voter, held);
    }
    const before = held.devices.get(vote.device);
    if (before && before.sequence >= vote.sequence) return state;
    held.devices.set(vote.device, vote);
    let current = null;
    for (const candidate of held.devices.values()) {
      if (current === null || newerAcross(candidate, current)) current = candidate;
    }
    held.choices = current.choices;
    return { ...state };
  }

  if (
    payload.kind !== "poll" ||
    deployerIsBot !== true ||
    !isDeployer(update, deployer) ||
    state.mode === "setup"
  ) {
    return state;
  }
  const options = Array.isArray(payload.options)
    ? payload.options
        .filter((option) => option && typeof option.id === "string" && option.id)
        .slice(0, MAX_OPTIONS)
        .map((option) => ({
          id: option.id.slice(0, 32),
          text: stringOrEmpty(option.text).trim().slice(0, MAX_OPTION),
        }))
    : [];
  const counts = {};
  for (const option of options) {
    counts[option.id] = countOrZero(payload.counts?.[option.id]);
  }
  const total = options.reduce((sum, option) => sum + counts[option.id], 0);
  return {
    ...state,
    mode: "bot",
    question: stringOrEmpty(payload.question).trim().slice(0, MAX_QUESTION),
    options,
    multiple: false,
    counts,
    total,
    closed: payload.closed === true,
    endsAt: typeof payload.ends_at_ms === "number" ? payload.ends_at_ms : null,
    ready: options.length > 0,
  };
}

/// A member's counted choices in a setup poll: only declared options, and one
/// in a single-answer poll (a vote naming more is not counted).
function counted(state, choices) {
  const valid = choices.filter((choice) => state.options.some((option) => option.id === choice));
  if (!state.multiple && valid.length > 1) return [];
  return valid;
}

/// The options with their counts and shares, in the declared order.
export function results(state) {
  let counts = state.counts;
  let total = state.total;
  if (state.mode === "setup") {
    counts = Object.fromEntries(state.options.map((option) => [option.id, 0]));
    total = 0;
    for (const { choices } of state.votes.values()) {
      const valid = counted(state, choices);
      if (valid.length === 0) continue;
      total += 1;
      for (const choice of valid) counts[choice] += 1;
    }
  }
  return state.options.map((option) => ({
    ...option,
    count: counts[option.id] ?? 0,
    percent: total > 0 ? Math.round(((counts[option.id] ?? 0) / total) * 100) : 0,
  }));
}

/// How many members voted (setup) or how many votes the bot counted (bot).
export function voterCount(state) {
  if (state.mode !== "setup") return state.total;
  let total = 0;
  for (const { choices } of state.votes.values()) {
    if (counted(state, choices).length > 0) total += 1;
  }
  return total;
}

/// `self`'s current counted choices in a setup poll.
export function myChoices(state, self) {
  const held = state.votes.get(self);
  return held ? counted(state, held.choices) : [];
}

export function canVote(state) {
  return state.ready && !state.closed;
}

/// The vote `self` sends after pressing `optionId`: a single-answer poll moves
/// the vote (pressing the current choice takes it back), a multi-answer poll
/// toggles that option.
export function createVote(state, self, optionId, now = Date.now()) {
  if (state.mode !== "setup" || !state.options.some((option) => option.id === optionId)) return null;
  const current = myChoices(state, self);
  let choices;
  if (state.multiple) {
    choices = current.includes(optionId)
      ? current.filter((choice) => choice !== optionId)
      : [...current, optionId];
  } else {
    choices = current.includes(optionId) ? [] : [optionId];
  }
  return { v: VERSION, kind: "vote", choices, at: now };
}

/// The caller's own choice in a bot poll, learned only from the bot's private answer.
export function withChoice(state, optionId) {
  return { ...state, localVote: String(optionId).slice(0, 32) };
}

export function remainingMs(state, now = Date.now()) {
  if (state.closed || state.endsAt === null) return 0;
  return Math.max(0, state.endsAt - now);
}

// Checkpoints (`checkpoint.js`) --------------------------------------------------------

/// What this account's checkpoint carries: its setup (the poll itself, when it sent it) and each
/// device's newest vote, the only one that counts.
export function checkpointEntries(own) {
  const setup = own.filter(({ update }) => update.payload?.yappersSetup !== undefined).map((item) => item.entry);
  const votes = newestPerKey(own, ({ payload }) =>
    payload?.v === VERSION && payload.kind === "vote" ? "vote" : null,
  );
  return [...setup, ...votes];
}
