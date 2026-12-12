# Draw & guess

A party game. The sender sets the word language, the number of rounds and the seconds to draw
(`[[yappers.setup]]`, ADR 0069). People join, and the sender starts it.

**Who does what.** Whoever sent the game is its host: their page (`webxdc.yappers.isHost`, one
device) seats players, picks each round's drawer (in join order), keeps the clock and the score and
judges guesses. It publishes one `state` update (`rev`, phase, players with scores, drawer, deadline,
and after a round the word and the winner). Members accept `state` only from
`webxdc.yappers.deployer`, the highest `rev` wins, so nobody can forge a score or a result. When the
host is offline the clock stops and the page says "<name>'s Yapp host is offline. It continues when
they are back."; the host's page replays the log, adopts its own last state, folds what came in
meanwhile and gives a round that was running a fresh clock.

**The secret word (commit-reveal).** A Yapp has no way to send something to one member only:
`webxdc.host.call` is answered by a deploying bot, and every update and realtime frame reaches the
whole chat. So the host never knows the word. The drawer's own device picks a word from the bundled
list and a random salt and publishes only `SHA-256(round|salt|word)` and the word's length. Guesses
are public updates. The drawer's device reveals `{ word, salt }` when a guess matches or time runs
out; the host checks the hash, that the word is in the language's list and its length, and scores the
first matching guess in its own arrival order (50 to 100 points, more when faster; the drawer gets
25). The word is in no shared message before the round ends, the salt stops the short public list
being tried against the hash, and the commitment stops the drawer changing the word afterwards. If
the drawer never reveals, the round is void after a grace period and scores nothing. Not
preventable: a drawer telling a friend the word outside the chat, or guessers trying the public word
list (each player gets 12 guesses a round).

**Drawing.** The drawer's strokes travel on the realtime channel (`joinRealtimeChannel()`), small
chunks about ten times a second plus a periodic snapshot for people who join late, bounded in size
and count. Frames carry no proof of who sent them, so someone could scribble on the picture, never on
the word or the score. The picture is not stored; if the channel is refused the round still plays,
without the picture.

Every theme uses the same inks on white paper. Use the arrow keys to move the pen and Space to begin or end a stroke.
