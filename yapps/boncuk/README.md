# Boncuk

Boncuk means bead. Whoever sent it keeps the ledger: a bot, or the sender's own
open page. A page keeper's ledger names the last update it applied (`upto`) and
resumes from its own newest ledger; its ledger is public, so the page reads the
balance from it. The rest below is the bot. Members press **Claim a bead**; the deployer bot validates
the request, applies its cooldown and sends the authoritative ledger update.
Only the bot's `ledger` update changes the totals. **Show my balance** calls
`webxdc.host.call("balance", {})`; the bot answers with the verified caller's
own balance, never a name from the params, and the page shows the private
result or a plain error code.

The sample bot `bots/examples/boncuk-bot` posts it, handles claims with a
cooldown, and answers `balance` with a cooldown of its own.
