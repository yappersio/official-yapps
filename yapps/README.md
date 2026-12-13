# Official Yapps

The official Yapps, all usable in any standard webxdc host and as fixtures for the host
compatibility tests:

- `checklist/` — a shared list. Every update is an operation (`add`, `check`, `remove`), so peers
  that receive the operations in different orders converge. A remove before its add stays a
  tombstone, and a check before its add is kept.
- `tictactoe/` — two-player tic-tac-toe. Joins, moves and rematch votes are operations; the
  verified sender and the author's sequence order them, and the first move pins the two-player
  roster, so delivery order cannot fork the game. A spectator's move is never played, and a
  wrong-turn or off-chain move is skipped instead of freezing the game. The app is not an
  anti-cheat system: a modified client controls its own updates. The game hands its current round
  to `webxdc.yappers.exportState` and restores it from a carried first update
  (`update.yappers.carry`); realtime only says who has the game open.
- `chess/` — two-player chess. The first two people to take a side play; everyone else watches.
  Seat claims, moves, draw offers and acceptances, resignations and rematch votes are operations.
  Each move names the move it follows, and from every position the first legal move by the side to
  move (verified sender, then author sequence) is played, so arrival order, duplicates and repaired
  drops cannot fork the game, and an out-of-turn, illegal or spectator move is skipped by every
  peer. The rules engine in `logic.js` covers castling, en passant, promotion with a choice, check,
  checkmate, stalemate and the automatic draws (threefold repetition, fifty moves, insufficient
  material), and writes the history in SAN. When the deployer publishes a `board` update, a referee
  bot owns the game instead: members send `join`/`move`/`resign`/`offer`/`accept`/`rematch`
  requests and only the deployer's newest board (by its own sequence) counts. There is no clock:
  a shared clock needs time every peer agrees on, which the update stream does not give.
- [Watch together](#watch-together) shares the controls for a link or matching local files.
- `poll/` — a poll. Sent by a person, it is set up at send time from its `[[yappers.setup]]`
  fields (question, up to ten answers, one or several answers) and every member's vote is a shared
  update everyone counts, one current vote per member (a device's newest by its own sequence, then
  the newest clock across the member's devices), so no host has to be online. Deployed by a bot,
  only the bot's updates carry the question and the counts and a ballot is a private host call.
- `xox-arena/` — tic-tac-toe refereed by whoever sent it: a bot in its process, or the person who
  sent it, from the one device that sent it (`webxdc.yappers.isHost`; the sender's other devices
  play or watch like anyone). Joins and moves are requests; only the deployer's board update
  changes the game, so a member cannot forge a win. The bot can play as the opponent. After a
  result either player may ask to play again: the next round swaps X and O. A host page publishes
  and a page joins only after the stored log has arrived (`info.max_serial`), so a reopen never
  publishes a stale board.
- `boncuk/` — a bead-claiming game. Whoever sent it keeps the ledger: a bot, or the sending
  device's open page (`webxdc.yappers.isHost`). Only the deployer's ledger counts. A person's
  ledger is a series of revisions (`rev`) that carry the totals and only the changed balances, so
  it has no member limit; every peer keeps each balance from the highest revision naming it. Each
  claim is judged at its own `at`, bounded by the keeper's last published point and by now, so
  claims made while the keeper was away all count when it comes back, and backdating buys nothing.
  A bot answers **Show my balance** privately with `webxdc.host.call("balance", {})`; a person's
  ledger is public and the page reads the balance from it.

- `whiteboard/` — a shared drawing board. Live strokes go on the realtime channel (previews only);
  finished strokes are batched shared updates (at most 40 strokes and 12,000 bytes each), painted in
  (clock, author, id) order so every device shows one picture in any arrival order. Undo takes back
  the author's own last path; clear is the sender's alone and works by epoch, so a stroke drawn at
  the same moment as a clear is cleared everywhere.
- `dice/` — dice (`NdM`), a coin, a random member or option and teams. Whoever sent it is the host:
  members send requests, the host's page draws the numbers (crypto, no modulo bias) and publishes
  results with the asker's verified address; members accept results only from the deployer, and a
  request is never rolled twice, also across a host reopen.
- `when/` — a meet time planner. The sender sets the title, days and daily hours; members mark
  half-hour units (absolute instants), the newest mark per member wins in any arrival order, and a
  heatmap and best times show in each viewer's own time zone. The sending device fixes the window's
  zone once, with the offset of each day, so a window across a daylight saving change keeps its
  hours. No host has to be online.
- `guess/` — draw and guess. The sender's page hosts (seats, drawer rotation, clock, score, judging);
  the drawer draws on the realtime channel. There is no private channel to one member, so the secret
  word uses commit-reveal: only a salted SHA-256 commitment is shared until the round ends.

While a hosted Yapp has no host state yet, or a member's request waits more than four seconds, it
says "<name>'s Yapp host is offline. It continues when they are back.", naming the sender with
`webxdc.yappers.deployerName`. Every official Yapp speaks English, Turkish, German, Spanish, French
and Brazilian Portuguese, in its page and its manifest.

Every official Yapp sets `[yappers] theme = "app"` and styles itself with `var(--yp-*, fallback)`:
in Yappers it takes the app's look (colours, radius, font, `color-scheme`), and elsewhere the
fallbacks follow `prefers-color-scheme`. Drawing inks and paper, game boards, dice faces, poll
bars and availability colors use fixed content palettes so shared information stays legible
even in a monochrome theme.

Every source file carries an MIT header; each app has the full `LICENSE`. There is no build step, no
network request, no external font and no framework. The UI language comes from
`navigator.language`, follows `prefers-color-scheme`, and has keyboard focus styles, labels and an
`aria-live` status.

## Host metadata

The apps use the standard `window.webxdc` API. When a Yappers host delivered the update, they read
the host-verified `update.yappers.sender.addr` and `update.yappers.sequence`; the sender's display
name comes from the payload and is only shown next to the verified address. In a standard host
without `yappers`, they fall back to the payload's `by`/`byName` plus `webxdc.selfName`. A
non-Yappers host therefore still works; it just cannot prove the sender. Tictactoe orders joins
by verified sender and author sequence, never the payload's `at`, and the first move names the two
joins it plays with; a join that arrives later is a spectator.

The apps also honor the Yappers `webxdc.yappers.canWrite` flag: a read-only member gets a read-only
list or board. `webxdc.yappers.deployer` is the deployer's per-instance keyed address; the
referee-style apps (`poll`, `xox-arena`, `boncuk`, `dice`, `guess`, and `chess` once its referee has published)
accept state only from that author.
`webxdc.host.call(method, params)` asks that deployer bot and resolves with its private result;
`boncuk` uses it for **Show my balance**.

## Realtime in a Yappers host

`webxdc.joinRealtimeChannel()` returns the standard channel (`send`, `setListener`, `leave`), plus
`joined`: a promise that resolves once the channel is live and rejects with an `Error` named
`RealtimeRefused` whose `reason` is one of:

- `"busy"`: this device is in a voice or DM call;
- `"full"`: the app room's live session is at its capacity (DMs, groups and text channels have
  none);
- `"unavailable"`: no network, a locked chat, or the app was closed.

A refused channel is left; the app may call `joinRealtimeChannel()` again later. A standard host has
no `joined`, so check for it before awaiting:

```js
const channel = webxdc.joinRealtimeChannel();
channel.joined?.catch((error) => showOffline(error.reason));
```

The persistent state (`sendUpdate`) keeps working whatever the realtime answer is.

## Manifest and updates

Each `manifest.toml` has the standard webxdc keys plus a `[yappers]` table:

```toml
[yappers]
min_api = 1
version = "1.0.0"
update_url = "https://github.com/yappersio/yappers-official-yapps/releases/latest/download/checklist.update.json"
auto_update = true
description = "A shared checklist everyone in the chat can tick off."
author = "Yappers"
homepage = "https://yappers.io/yapps/"
categories = ["productivity"]

[yappers.l10n.tr]
name = "Yapılacaklar"
description = "Sohbetteki herkesin işaretleyebildiği ortak bir liste."
```

The manifest is the single source for the catalog's name, description, category and translations.
The catalog requires English and carries every language written under `[yappers.l10n.*]`; the
host keeps at most 16 languages and drops bad tags. Categories are one or more of `games`,
`productivity`, `social`, `tools` and `fun`. Each app's
`CHANGELOG.md` has an `### en` section per released version; other languages are optional and the
existing Turkish sections are kept. The release tool turns the current version's sections into the
update document's changelog. The client shows that changelog and the person confirms the update.
See the repository README for the full release and signing flow.

## Preview and pack

Open an app through the included static server (ES modules do not load from `file://`):

```sh
npm run preview
# http://127.0.0.1:4173/checklist/
```

Without `window.webxdc` the app shows a preview banner and seeded content; it never pretends to be a
live room.

Build an `.xdc` (deterministic ZIP with `manifest.toml` and `icon.png`):

```sh
npm run pack -- yapps/checklist
# dist/checklist.xdc
```

Regenerate every icon with `node tools/make-icons.mjs`.

## Checkpoints

A Yappers host keeps 32 MiB of live updates per device and Yapp. Every Yapp ships `checkpoint.js`
(one identical copy each; `test/checkpoint.test.mjs` keeps them equal): when the host reports the
share `nearly_full` (`webxdc.yappers.storage`, `onStorageChange`) and the page has replayed the whole
log, it sends `webxdc.yappers.sendCheckpoint` and the host releases every earlier update of that
device. The checkpoint carries this account's own operations that the current state still needs
(each Yapp's `checkpointEntries` in `logic.js`), with the author sequence and device each first
had; a large one goes in parts. A receiver replays them through the normal reducer as updates of
the checkpoint's verified sender, so a checkpoint merges and never replaces, and nobody can restate
another member's operations. A host or page without `sendCheckpoint` never sends one.

| Yapp | Its checkpoint carries |
|---|---|
| checklist | each item's newest own add, check and remove |
| poll | the setup and each device's newest vote |
| when | the setup and range, each device's newest mark |
| watch-together | each device's newest durable state |
| dice | setup, newest hi, unanswered requests; the host also its last 60 results and every answered request (`answered`), so nothing is rolled twice |
| tictactoe | joins, the first round's opening move, every rematch vote, the current round |
| chess | seat claims, the first round's opening move, every rematch vote (each names the operation that ended its round, `end`), the current round |
| xox-arena | the newest join, the current round's requests; the referee page its newest board, which it resumes from |
| guess | setup, the host's newest state, the newest join, the current round's requests |
| whiteboard | the newest clear, every own stroke still on the board (redrawn in fresh batches) and every own undo |
| boncuk | the keeper's ledger revisions still newest for someone; a member's claims after the newest ledger |

## Tests

```sh
npm test
```

That runs the app tests, the pack tests and the release/catalog tests. The convergence tests drive
each app's update engine through a fake two-peer host (`test/host.mjs`) and apply the same operations
in opposite orders. The pack test inflates every entry back and checks the bytes.

## Watch together

The first action loads a video link in the Yappers host player. The `[yappers]` manifest
declares `link_video = true`. The Yapp has no direct internet connection. The entry notice
explains that the player and the video service see the viewer's IP address. Private mode
requires a session decision before the first network request.

Use **Load for everyone**, then the shared controls in the Yapp. Use the player itself to
unlock playback on devices that block autoplay. Provider buttons act locally. YouTube,
Vimeo, Twitch videos and direct HTTPS MP4 or WebM files support synchronized seeking.
Twitch VODs do not expose speed control. [Twitch clips](https://dev.twitch.tv/docs/embed/video-and-clips/)
support a shared start and stop only. Each start begins the clip again. Direct media needs
anonymous cross-origin playback, a public host and a codec the device can decode. The host
must serve the controlled video wrapper on yappers.io.

The room stores `{v:1, media, playing, position, rate, at, dev}` on each action. A verified
update selects a new `media.url`. Realtime controls and one-second beats can adjust only
the current link. Clock samples compensate for device skew. Late joiners seek to the current
position. A playing link corrects drift over 1.5 seconds with at least three seconds between
corrections. Without realtime, durable updates still drive playback. A read-only participant
can follow without publishing. The link is visible to chat members, so avoid private tokens.

Local mode uses a native file input and revocable browser object URL, or the bundled
`clip.wav` from `tools/make-clip.mjs`. Only file metadata and a fingerprint are shared.
Each viewer selects the same file. A mismatch stays local until the viewer chooses to switch
everyone. Fingerprinting yields between bounded chunks and samples three regions of large
files. Matching local players can nudge playback speed for smaller drift.

Run `npm test` to exercise link selection, local streaming, replay, drift and stale frames.
For a live check, open two devices, join a third mid-play, seek and pause, then switch from
the link to a local file and back. Repeat with realtime refused and with private mode enabled.
