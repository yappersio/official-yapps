# Poll

A bot-deployed poll. The deployer bot sends the question, the options and the
counts as its own updates; a member's ballot is a private host call,
`webxdc.host.call("vote", {option})`, never a public update. The bot publishes
only counts, so other members do not see how anyone voted (the bot operator
does). `update.yappers.deployer` names the only author whose state changes are
accepted, so no client can invent a count or close the poll.

The sample bot `bots/examples/server-vote` posts it, tallies votes, closes it,
and sends the result card.
