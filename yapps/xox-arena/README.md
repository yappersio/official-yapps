# XOX Arena

Tic-tac-toe where the deployer bot is the referee. Players send `join` and
`move` requests as updates; only the bot's `board` update changes the game.
`update.yappers.deployer` names that author, so a member's crafted board or
winning row changes nothing. The bot may take a seat and play as the opponent.

The sample bot `bots/examples/xox-bot` posts it, assigns seats, validates every
move, and answers with the next board.
