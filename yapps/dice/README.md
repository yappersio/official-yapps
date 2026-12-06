# Dice & picker

Dice (`NdM`, up to 20d1000), a coin flip, a random member or option, and teams.

**Fair by construction.** Whoever sent the Yapp is its host. Members send requests only
(`{ kind: "req", rid, op, ... }`); the host's page (`webxdc.yappers.isHost`, one device) draws the
numbers with `crypto.getRandomValues` and rejection sampling (no modulo bias) and publishes
`{ kind: "result", to, rid, ... }`. Members accept results only from `webxdc.yappers.deployer`, so
a crafted result from anyone else changes nothing. `to` is the host-verified address of the request,
so the log says who asked ("You" for your own).

**Offline host.** A request that stays unanswered for four seconds shows the standard line
"<name>'s Yapp host is offline. It continues when they are back." (`webxdc.yappers.deployerName`).
When the host's page is back it replays the log, learns which requests it already answered (its own
earlier results), and answers each remaining request once, in arrival order. A request is never
rolled twice.

**Members.** "Pick a member" and "Make teams from members" use the people who opened the Yapp or
rolled in it (each sends a `hi` with its display name; the name is shown as claimed, not verified).

**Setup (optional).** The sender may give a title and a standing list of options. With a list set,
"Pick" and "Teams" use it unless the member types their own options.

**Bounds.** At most 8 waiting requests per member and 200 in all, 500 known members, the newest 60
results shown.
