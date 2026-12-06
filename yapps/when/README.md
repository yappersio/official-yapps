# Meet time planner

The sender sets, when sending (`[[yappers.setup]]`, ADR 0069): a title, the first day (an ISO date,
or empty for today), the last day (an ISO date) or a number of days (at most 31, a week when blank),
the daily hours window and a 30 or 60 minute slot.

- **Marks are absolute.** A member's availability is a list of ranges of 30-minute units counted
  from the epoch (`{ kind: "mark", r: [first, last, ...], n, at }`, at most 200 ranges). It means the
  same instants whatever time zone or window anyone sees.
- **Latest mark wins.** Each member has one current mark: the newest by (`at`, author sequence,
  author device), so every peer holds the same marks in any arrival order. Someone who has not
  marked is not counted.
- **Heatmap and best times.** A cell's colour is how many members are free for all of it; the best
  list gives the runs of cells with the highest count, then the earliest.
- **Time zones.** The window is in the sender's time. The sender's page publishes its offset (and
  the start day, when it was empty) once as a `range` update; only the deployer's counts, the lowest
  author sequence wins, and offsets are rounded to half hours. Until then each viewer plans in their
  own offset ("provisional"). Every cell shows the viewer's own local time and the page names the
  viewer's zone (`UTC+3`).
- No host has to be online: everyone folds the same updates.
