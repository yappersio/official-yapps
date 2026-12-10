# Poll

One question, up to ten answers, two ways to run it.

**Sent by a person.** The Yapps picker shows the poll's setup fields (`[[yappers.setup]]` in
`manifest.toml`): the question, the answers and one or several answers. The values go out as the
sender's first update, `{ "yappersSetup": { "question", "options", "mode" } }` (ADR 0069 in the
Yappers client), and only an update from `webxdc.yappers.deployer` sets the poll up. A vote is a
shared update, `{ v: 1, kind: "vote", choices: ["o0"], at }`. Each member has one current vote:
the newest by (`at`, author sequence, author device) counts, so every peer gets the same totals
whatever the arrival order. A vote naming an unknown answer, or several in a one-answer poll, is
not counted. No host has to be online: everyone counts the same votes. Votes are public to the
chat, as the update log is.

**Deployed by a bot** (`webxdc.yappers.deployerIsBot`, set by the host from the deployer's signed
profile). The bot sends the question, the options and the counts as its own updates;
a member's ballot is a private host call, `webxdc.host.call("vote", {option})`, never a public
update. The bot publishes only counts. The sample bot `bots/examples/server-vote` posts it,
tallies votes, closes it, and sends the result card.

Until either arrives the poll says the sender's Yapp host is offline, naming them with
`webxdc.yappers.deployerName`.
