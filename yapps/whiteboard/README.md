# Whiteboard

A shared drawing board: pen, eraser, eight colours, four sizes.

- **Live strokes.** While a pen is down its new points go out on the realtime channel
  (`webxdc.joinRealtimeChannel()`), about ten times a second, so others see the line grow. Frames
  are previews only: nothing is stored, they expire after 8 s, and the finished stroke replaces
  them. If the channel is refused (a call, no network) drawing and saving still work.
- **Saved strokes.** A finished stroke (at most 240 points on a 1000 x 1000 grid; a longer path is
  split) goes out as a shared update. Strokes are batched, at most 40 and 12,000 bytes per update, so
  a fast scribble stays under the host's update size and pace limits.
- **One picture on every device.** A stroke belongs to its host-verified author; strokes are
  painted in (clock, author, id) order, and an eraser stroke removes what is under it at its place
  in that order. Arrival order, duplicates and replays change nothing.
- **Undo** takes back the author's own newest path (every part of it); it works whichever of
  the stroke and the undo arrives first. Nobody can undo someone else's stroke.
- **Clear** is the sender's (`webxdc.yappers.deployer`) alone. It carries an epoch: strokes of an
  older epoch are dropped on every peer, and a stroke drawn at the same moment as a clear is cleared
  everywhere, not only on some devices. A clear from anyone else is ignored.
- **Bounded.** The newest 4,000 strokes are kept; a long board stays cheap to replay.
- Colours come from the app's theme (text, accent, danger, success, warning, muted); the paper is
  the app's surface colour.
