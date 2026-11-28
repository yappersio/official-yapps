# Boncuk

Boncuk means bead. Members press **Claim a bead**; the deployer bot validates
the request, applies its cooldown and sends the authoritative ledger update.
Only the bot's `ledger` update changes the totals. **Show my balance** calls
`webxdc.host.call("balance", {})`; the bot answers with the verified caller's
own balance, never a name from the params, and the page shows the private
result or a plain error code.

The sample bot `bots/examples/boncuk-bot` posts it, handles claims with a
cooldown, and answers `balance` with a cooldown of its own.
