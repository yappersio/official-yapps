# Contributing an official Yapp

Official Yapps are the ones Yappers signs into its catalog. They are held to a higher bar than a
Yapp someone shares in a chat. A new Yapp is accepted only when every rule below is true.

## The rules

- **No network.** The app must work with no `fetch`, `XMLHttpRequest`, WebSocket, WebRTC, external
  font, CDN script, remote image or analytics call. The host's sandbox blocks the network anyway;
  an app that needs it is not an official Yapp.
- **No tracking.** No analytics, no fingerprinting, no advertising identifiers, no third-party
  pixels. The only state is the chat's own webxdc updates and the host's local app storage.
- **Works in light and dark.** Use `prefers-color-scheme` (and `color-scheme`) so text and controls
  stay readable in both. Check contrast and focus rings, not only the default theme.
- **English and Turkish text.** Every user-visible string in the app has an `en` and a `tr`
  version, selected from `navigator.language` and exposed with correct `lang` attributes. The
  catalog requires English and carries any other language you write; `[yappers.l10n.tr]` is
  welcome and is present for both official Yapps. Changelog entries are different: English is
  required there, and other language sections are optional.
- **Tests for its logic.** The update engine and any nontrivial rule need `node --test` coverage,
  including delivery-order convergence where peers can receive updates in different orders. UI code
  should be testable through the small fake DOM/host in `test/` rather than only by hand.
- **Never asks for recovery words or passwords.** No official Yapp may request, display, store or
  transmit a recovery phrase, password, private key or any other secret. If a future capability
  needs authentication, the host provides it; the app does not ask.

## Adding a Yapp

1. Create `yapps/<id>/` with a lowercase id (`[a-z0-9]` at both ends, then `[a-z0-9._-]`), and keep
   the id stable forever: it is the catalog identity and the update lineage.
2. Include `index.html`, `app.js`, `logic.js`, `style.css`, `icon.svg` and the
   `icon.png` (256x256) rendered from it, `manifest.toml`,
   `CHANGELOG.md` and the MIT `LICENSE`. Put an MIT header in every source file.
3. Add the standard manifest keys (`name`, `description`, `version`, `source_code_url`) and the
   `[yappers]` table used by this repository: `min_api`, `version`, `update_url`, `auto_update`,
   `description`, `author`, `homepage`, `categories`, plus an optional
   `[yappers.l10n.<language>]` tables with a `name` and `description` for `tr`, `de`, `es`, `fr`
   and `pt-BR`. Categories are one or more of
   `games`, `productivity`, `social`, `tools` and `fun`.
4. Start `CHANGELOG.md` at the manifest version with an `### en` section. Add other languages only
   when their text is actually written; `### tr` is welcome but optional.
5. Keep the app dependency-free unless a dependency is truly necessary; the build is a plain
   deterministic ZIP, with no bundler or install step.
6. Run `npm test`, `node tools/render-icons.mjs --playwright <path/to/playwright-core>` if the
   icon changed, and `npm run preview` to check both themes and the six languages.
7. Open a pull request. A maintainer reviews the privacy rules, the Turkish copy and the tests
   before the Yapp is released and added to the signed catalog.
