// MIT License. Copyright (c) 2026 Yappers contributors.
//
// A fake webxdc host for the Node convergence tests. It models only what the
// apps read: selfAddr, selfName, yappers.canWrite, sendUpdate,
// setUpdateListener and the host-verified sender/sequence metadata, and, for
// more than two peers, a network with per-peer arrival order (`Network`), a
// test clock (`FakeClock`) and a realtime channel with latency and drops
// (`RealtimeHub`).

export function makeUpdate(payload, sender, sequence, seen = [], { carry = false } = {}) {
  return {
    payload,
    yappers: {
      sender: { addr: sender.addr, device: "test-device" },
      sequence,
      seen,
      ...(carry ? { carry: true } : {}),
    },
    info: {
      serial: sequence,
      max_serial: sequence,
      document: "",
      summary: "",
      deletion: false,
    },
  };
}

export class FakePeer {
  constructor(
    addr,
    name,
    { canWrite = true, deployer = null, deployerName = null, deployerIsBot = false, isHost = false, host = null } = {},
  ) {
    this.selfAddr = addr;
    this.selfName = name;
    this.canWrite = canWrite;
    this.yappers = {
      api: 1,
      context: "dm",
      canWrite,
      ...(deployer ? { deployer } : {}),
      ...(deployerName ? { deployerName } : {}),
      deployerIsBot,
      isHost,
    };
    this.host =
      host ??
      {
        call: () => {
          const error = new Error("webxdc.host.call refused: host_unavailable");
          error.code = "host_unavailable";
          return Promise.reject(error);
        },
      };
    this.listeners = [];
    this.sent = [];
    this.sequence = 0;
  }

  sendUpdate(payload) {
    this.sent.push(payload);
  }

  setUpdateListener(callback) {
    this.listeners.push(callback);
    return Promise.resolve();
  }

  // What the host does for this receiver: one arrival-order sequence, verified
  // sender metadata, one callback call. A test may pass the author's own
  // sequence instead, to deliver one sender's updates out of order.
  receive(payload, sender, { sequence, seen } = {}) {
    this.sequence += 1;
    const update = makeUpdate(
      payload,
      sender,
      sequence ?? this.sequence,
      seen ?? [],
    );
    for (const listener of this.listeners) listener(update);
    return update;
  }
}

export function applyDeliveries(reduce, initialState, deliveries) {
  // The engines update their state in place; each peer starts from its own copy.
  let state = structuredClone(initialState);
  for (const delivery of deliveries) {
    const update = makeUpdate(delivery.payload, delivery.from, delivery.index ?? 0);
    state = reduce(state, update);
  }
  return state;
}

export function reverse(deliveries) {
  return deliveries
    .map((delivery, index) => ({ ...delivery, index }))
    .reverse();
}

/// A test clock: `now()` in milliseconds, and callbacks scheduled on it that
/// run, in time order, as the test advances it.
export class FakeClock {
  constructor(start = 1_800_000_000_000) {
    this.time = start;
    this.queue = [];
    this.counter = 0;
  }

  now() {
    return this.time;
  }

  schedule(delayMs, callback) {
    this.counter += 1;
    this.queue.push({ at: this.time + Math.max(0, delayMs), order: this.counter, callback });
    return this.counter;
  }

  cancel(id) {
    this.queue = this.queue.filter((item) => item.order !== id);
  }

  /// Moves the clock forward by `ms`, running every callback that falls due.
  advance(ms) {
    const end = this.time + ms;
    for (;;) {
      this.queue.sort((a, b) => a.at - b.at || a.order - b.order);
      const next = this.queue[0];
      if (!next || next.at > end) break;
      this.queue.shift();
      this.time = Math.max(this.time, next.at);
      next.callback();
    }
    this.time = end;
  }
}

/// N peers of one instance. Every update one sends is logged with its
/// author's own sequence; each peer receives the log in an order of the
/// test's choosing (`deliver`), as each device's arrival order differs.
export class Network {
  constructor() {
    this.peers = [];
    this.log = [];
    this.sequences = new Map();
  }

  peer(addr, name, options = {}) {
    const peer = new FakePeer(addr, name, options);
    peer.delivered = new Set();
    peer.sendUpdate = (payload) => {
      peer.sent.push(payload);
      const sequence = (this.sequences.get(addr) ?? 0) + 1;
      this.sequences.set(addr, sequence);
      this.log.push({ payload: structuredClone(payload), from: { addr, name }, sequence });
    };
    this.peers.push(peer);
    return peer;
  }

  /// Hands `peer` every logged update it has not received, in `order`
  /// (default: log order; "reverse": newest first; or a function that
  /// reorders the pending list).
  deliver(peer, order = "log") {
    let pending = this.log
      .map((entry, index) => ({ ...entry, index }))
      .filter((entry) => !peer.delivered.has(entry.index));
    if (order === "reverse") pending = pending.reverse();
    else if (typeof order === "function") pending = order(pending);
    for (const entry of pending) {
      peer.delivered.add(entry.index);
      peer.receive(entry.payload, entry.from, { sequence: entry.sequence });
    }
  }

  deliverAll(order = "log") {
    for (const peer of this.peers) this.deliver(peer, order);
  }
}

/// A realtime channel between peers: every frame one sends reaches each other
/// joined peer `latencyMs` later on `clock`, unless `drop(frame, to)` says it
/// is lost. `refuse` makes every join reject as the host does
/// ("unavailable"), and the channel then delivers nothing.
export class RealtimeHub {
  constructor(clock, { latencyMs = 40, drop = () => false, refuse = false } = {}) {
    this.clock = clock;
    this.latencyMs = latencyMs;
    this.drop = drop;
    this.refuse = refuse;
    this.members = new Map();
    this.sent = 0;
    this.delivered = 0;
  }

  /// What `webxdc.joinRealtimeChannel` returns for the peer `addr`.
  join(addr) {
    const hub = this;
    const member = { listener: null, left: false };
    let joined;
    if (this.refuse) {
      const error = new Error("webxdc realtime channel refused: unavailable");
      error.name = "RealtimeRefused";
      error.reason = "unavailable";
      joined = Promise.reject(error);
      joined.catch(() => {});
      member.left = true;
    } else {
      joined = Promise.resolve();
      this.members.set(addr, member);
    }
    return {
      joined,
      setListener(listener) {
        member.listener = listener;
      },
      send(data) {
        if (member.left) throw new Error("webxdc realtime channel was left");
        if (!(data instanceof Uint8Array)) throw new TypeError("data must be a Uint8Array");
        hub.sent += 1;
        for (const [to, other] of hub.members) {
          if (to === addr || other.left) continue;
          if (hub.drop(data, to)) continue;
          const copy = new Uint8Array(data);
          hub.clock.schedule(hub.latencyMs, () => {
            if (!other.left && other.listener) {
              hub.delivered += 1;
              other.listener(copy);
            }
          });
        }
      },
      leave() {
        member.left = true;
        hub.members.delete(addr);
      },
    };
  }
}
