<!-- MIT License. Copyright (c) 2026 Yappers contributors. -->

# Chess

Two-player chess for a chat. It plays in one of two modes.

## Without a referee

Everything is a webxdc update that every peer reduces the same way:

| update | fields | meaning |
|---|---|---|
| `sit` | `color` (`w`/`b`), `seen` | claim a side; `seen` lists the claims for that side its author had already seen |
| `move` | `round`, `prev`, `uci`, `roster` | a move after the move `prev` (null opens the round); an opening names the two seat claims |
| `offer`, `resign` | `round`, `prev` | offer a draw or resign after the move `prev` |
| `accept` | `round`, `prev`, `offer` | accept that draw offer |
| `rematch` | `round` | vote for another game; both players' votes start it with colours swapped |

The first claim for a side wins (a claim made after seeing another one loses; concurrent claims
are ordered by verified sender). Round 0's opening move pins the two players. From each position
the first legal move by the side to move wins (verified sender, then the author's sequence, then
the op id), so any arrival order gives the same game. An offer stands until the other side moves.
A resignation or an accepted draw ends the game right after the move it names.

## With a referee bot

When the instance's deployer (`webxdc.yappers.deployer`) is a bot account
(`webxdc.yappers.deployerIsBot`, which the host sets from the deployer's signed profile) and sends
a `board` update, the page follows only the deployer's newest board, by the deployer's own
sequence. When a person sent the game, nobody's board counts, the person's own included: both
players play from moves, so a modified client cannot declare a result.

```json
{ "v": 1, "kind": "board", "round": 0, "seats": { "w": "<addr>", "b": "<addr>" },
  "moves": ["e2e4", "e7e5"], "result": null, "offer": null, "votes": [] }
```

`result` is `null` or `{ "kind": "checkmate" | "stalemate" | "repetition" | "fifty" | "material"
| "resign" | "agreed", "winner": "w" | "b" | null }`. Members then send requests:
`{ "kind": "join", "color" }`, `{ "kind": "move", "uci", "round", "ply" }`, and `resign`, `offer`,
`accept`, `rematch` with `round`. The bot validates them with the same rules and publishes the
next board. The sample bot is `bots/examples/chess-bot` in the Yappers repository.

There are no time controls: a clock every peer agrees on needs a trusted time source, and the
update stream carries only each author's own clock.
