# Boncuk

Boncuk means bead. Whoever sent it keeps the ledger: a bot, or the open page on
the one device that sent it (`webxdc.yappers.isHost`).

A page keeper publishes revisions: `{ v: 1, kind: "ledger", rev, total, claims,
balances, last, upto, at, cooldowns }`, where `balances` holds only the balances
changed since the last revision (at most 150 per revision; more changes take
more revisions), `upto` is the last update it applied (its device's arrival
serial) and `at` its clock when it published. Every peer keeps each member's
balance from the highest `rev` that names it, so arrival order never matters and
there is no member limit. A reopened page folds its own revisions, then applies
every claim after `upto` in arrival order. Each claim is judged at its own `at`,
clamped to no earlier than the keeper's last `at` or the claimer's previous
claim and no later than now: claims made while the keeper was away count as
they would have live, and a backdated claim gains nothing beyond one bead per
15 s of real time. The ledger is public, so the page reads the balance from it.

The rest below is the bot. Members press **Claim a bead**; the deployer bot validates
the request, applies its cooldown and sends the authoritative ledger update.
Only the bot's `ledger` update changes the totals. **Show my balance** calls
`webxdc.host.call("balance", {})`; the bot answers with the verified caller's
own balance, never a name from the params, and the page shows the private
result or a plain error code.

The sample bot `bots/examples/boncuk-bot` posts it, handles claims with a
cooldown, and answers `balance` with a cooldown of its own.
