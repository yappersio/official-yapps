<!-- MIT License. Copyright (c) 2026 Yappers contributors. -->

# Events

One event per Yapp. Whoever sends it into the chat (the Yappers deployer) organizes: title, date
and time (stored in UTC, shown in each reader's time zone, with the organizer's own time when it
differs), place and description. Members answer going, maybe or can't go.

- Every update is an operation; each field and each member's answer is last-writer-wins on
  `(at, op)` among the writes the host verified as that person's, so arrival order, duplicates and
  late joiners all converge. The host's verified sequence is per sending device, so it cannot order
  one account's writes from two devices; the author's own clock orders only their own answer. Only the organizer's `create`, `edit` and `cancel` count; in a standard
  webxdc host without a deployer, the sender of the earliest `create` organizes.
- The card's summary is "Sat 17:00 · Moda · 12 going" in the writer's language.
- **Remind me** uses `webxdc.notifications` (manifest `[yappers] permissions = ["notifications"]`):
  one reminder per event, an hour before the start, on this device only. It follows an edit or a
  cancel. The button is there only in a host with the API, and it asks nothing itself; when the
  permission is off it says where to turn it on.
- **Export .ics** hands an iCalendar file to the chat's composer with `webxdc.sendToChat`.
- In Yappers it uses the Yappers theme (`[yappers] theme = "app"`): its colours, fonts and radii
  are the app's `--yp-*` properties, with its own violet look as the fallback elsewhere.
- The UI follows `navigator.language`: English, Turkish, German, Spanish, French or Brazilian
  Portuguese.
