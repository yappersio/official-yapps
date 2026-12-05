# XOX Arena

Tic-tac-toe where whoever sent it is the referee: a bot in its own process, or
the person who sent it, from the one device that sent it
(`webxdc.yappers.isHost`); the sender's other devices play or watch. The page referee folds requests in its device's arrival
order, seats the first two joiners and publishes a board only when it changes. Players send `join` and
`move` requests as updates; only the bot's `board` update changes the game.
`update.yappers.deployer` names that author, so a member's crafted board or
winning row changes nothing. The bot may take a seat and play as the opponent.

The sample bot `bots/examples/xox-bot` posts it, assigns seats, validates every
move, and answers with the next board.
