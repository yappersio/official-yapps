# Yappers official Yapps

This repository is the home of the **official Yapps**: the mini apps Yappers publishes in its
signed catalog, plus the tooling that builds, releases and catalogs them.

A Yapp is a webxdc `.xdc` bundle: a small web app that runs sealed off from the internet inside a
DM, a group or a Space app channel. It shares state with the people in that chat through
`window.webxdc`, and it never gets a network connection from the host. The developer kit, the
specification and the examples for building your own Yapp live at
[github.com/yappersio/yapps](https://github.com/yappersio/yapps).

Everything here is MIT licensed and has no npm dependencies. The tools run on Node 18 or newer.

## Layout

```text
yapps/<id>/                 one official Yapp
  app.js                    UI and host wiring
  logic.js                  the pure update engine, tested from test/
  index.html, style.css     the app shell, light and dark
  icon.png                  256x256 app icon
  manifest.toml             webxdc manifest plus the [yappers] table
  CHANGELOG.md              one en and one tr section per version
  LICENSE                   MIT
test/                       Yapp tests and the fake two-peer host/DOM
tools/                      pack, preview, icon, release and catalog tools
dist/                       build output, ignored by git
.github/workflows/          the tag-driven release workflow
```

## Develop and preview

```sh
npm test                              # every app test and every tool test
npm run preview                       # http://127.0.0.1:4173/checklist/
npm run pack -- yapps/checklist       # dist/checklist.xdc
node tools/make-icons.mjs             # redraw both icons
```

`preview` serves `yapps/` over a local static server because ES modules do not load from `file://`.
Without `window.webxdc` an app shows a preview banner and seeded content; it never pretends to be a
live room. Open `/checklist/` or `/tictactoe/` after starting it.

`pack` is a deterministic ZIP writer: the same source bytes produce the same `.xdc`, and the test
inflates every entry back and compares it with the source.

## Manifest and update metadata

The standard webxdc keys stay at the top of `manifest.toml`. Yappers-only keys live in one
`[yappers]` table so another host can ignore the table as a whole:

```toml
name = "Checklist"
description = "A shared checklist for a chat."
version = "1.0.0"
source_code_url = "https://github.com/yappersio/yappers-official-yapps"

[yappers]
min_api = 1
version = "1.0.0"
update_url = "https://github.com/yappersio/yappers-official-yapps/releases/latest/download/checklist.update.json"
auto_update = true
name_tr = "Yapılacaklar"
description_tr = "Sohbet için ortak bir yapılacaklar listesi."
```

`name_tr` and `description_tr` are catalog translations; the catalog requires English and Turkish
for both. The app UI itself also ships both languages.

`auto_update = true` means the author allows update checks. It does **not** mean an update is
applied silently: the person still sees the changelog and confirms it.

## How updates reach users

The installed Yapp's manifest names a stable `update_url`. When the Yappers client checks it (on
open, while open, and from the app's info, as the client design specifies), it fetches an update
document like this one:

```json
{
  "id": "checklist",
  "version": "1.0.0",
  "min_api": 1,
  "url": "https://github.com/yappersio/yappers-official-yapps/releases/download/checklist-v1.0.0/checklist.xdc",
  "sha256": "…64 lowercase hex…",
  "size": 12345,
  "changelog": { "en": "…", "tr": "…" },
  "published": "2026-11-24"
}
```

The document points at one immutable release asset. The client shows the new version's changelog in
the person's language when it has one, otherwise English, and the person confirms before anything is
downloaded or opened. After the download the host requires the exact `size` and `sha256`; the new
bundle is then a new app hash, so the trust card shows it as changed. A Space app channel updates
its pin; a DM or group sends the new version as a new Yapp, as described in the client design.

`tools/release-prepare.mjs` reads the version from the manifest and the matching English and Turkish
sections from `CHANGELOG.md`. It refuses a version mismatch, a missing section or a URL the catalog
host would not accept. Signing is optional:

```sh
node tools/release-prepare.mjs checklist --sign /secure/yappers-update-key.pem
```

The signature is the raw Ed25519 signature (128 lowercase hex) over the **canonical JSON of the
document without its `signature` field**. Canonical JSON here means every object key sorted
recursively, arrays in order, and no whitespace. Keys are UTF-8 strings, numbers are integers.

## Release a Yapp

1. Bump `version` in both places in `manifest.toml`.
2. Add matching `## <version>` / `### en` / `### tr` sections to that Yapp's `CHANGELOG.md`.
3. Run `npm test`, and preview the app.
4. Run `npm run release:prepare -- <id>`. Optional: add `--sign <key>` to sign the update document.
5. Commit, then tag and push `<id>-v<version>` (for example `checklist-v1.0.0`).

The tag workflow runs the tests, checks that the tag version equals the manifest version, builds the
`.xdc` and update document with `release:prepare`, and creates the GitHub release. The tag must
match the manifest; a tag that says `1.0.1` while the manifest says `1.0.0` fails.

### "latest" is per repository, not per Yapp

The manifest URL uses `releases/latest/download/<id>.update.json`, which is stable across versions.
GitHub's "latest" release is one release for the whole repository, so releasing Tic-tac-toe would
otherwise hide Checklist's update document.

Every release therefore carries **every** Yapp's current update document:

- the released Yapp's document is freshly built from the tag;
- every other Yapp's document is copied from that Yapp's most recent published release, so its hash
  still matches the `.xdc` at its own version tag.

The release is marked latest, so `releases/latest/download/<id>.update.json` resolves for every
Yapp, whichever one released most recently. This is simpler than a second rolling release tag per
Yapp, and the manifest URL never has to change. A Yapp that has never been released simply has no
document to copy; its first release adds it.

### Signing stays local

CI never receives a private key and never signs. The workflow builds unsigned update documents. To
ship a signed document, run `release:prepare --sign` locally and attach/replace it with
`gh release upload <tag> dist/<id>.update.json --clobber`, or create that release locally. The
catalog signature is also produced locally; see below. Keys live outside this repository and
`*.key` is ignored.

## The signed catalog

`tools/catalog.mjs` builds every Yapp, computes its SHA-256 and size, and writes
`dist/catalog.json` in the exact format the Yappers host verifies. It also writes each `.xdc` it
hashed, so the catalog always describes real local bytes.

```sh
npm run catalog
npm run catalog -- --sign /secure/yappers-catalog-key.pem
```

The official catalog is served at `https://yappers.io/yapps/catalog.json` with
`https://yappers.io/yapps/catalog.sig` beside it. App downloads point at this repository's GitHub
release assets; icons point at `https://yappers.io/yapps/icons/<id>.png`.

`catalog.json` is a UTF-8 JSON array (at most 500 apps, at most 256 KiB). `catalog.sig` is the raw
Ed25519 signature over the exact `catalog.json` bytes, written as 128 lowercase hex characters plus
a newline. The host checks the signature before parsing, then applies the bounds below. The pinned
public key and the catalog URLs live in the Yappers client, not here.

The field mapping to
`apps/desktop/src-tauri/src/webxdc_catalog/format.rs` in the Yappers client repository:

| Catalog field | `format.rs` | Rule |
|---|---|---|
| `id` | `CatalogApp.id`, `valid_id` at 242-252 | 1-64 bytes, lowercase letters/digits/`.`/`_`/`-`, letter or digit at both ends, unique |
| `name.en`, `name.tr` | `Localized` at 40-46, bounds at 203-215 | 1-80 characters and at most 240 bytes each, no control characters |
| `description.en`, `description.tr` | same, bounds at 203-215 | 1-500 characters and at most 2,000 bytes each, no control characters |
| `icon` | `valid_icon_url` at 298-302, hosts at 33-37 | absolute `https`, no credentials or fragment, host allowlist, path longer than `/` |
| `version` | `valid_version` at 261-283 | `MAJOR.MINOR.PATCH`, each 1-5 digits, optional `-prerelease` of at most 16 characters |
| `url` | `valid_release_url` / `release_path` at 310-336 | `github.com/<owner>/<repo>/releases/download/<tag>/<asset>` or `objects.githubusercontent.com/...` |
| `sha256` | `valid_sha256` at 285-290 | exactly 64 lowercase hex characters |
| `size` | bounds at 227-229 | 1 to 10,485,760 bytes |
| `licence` | `valid_licence` at 292-296 | 1-64 printable ASCII bytes, an SPDX expression such as `MIT` |
| `source` | `valid_source_url` at 304-306 | any `https` URL without credentials |
| `minApi` | `CatalogApp` camelCase rename at 51, bounds at 236-238 | 1 to 1,000; the catalog parses strictly (`deny_unknown_fields`) |
| whole array | `verify_catalog` at 149-176 | at most 500 apps, at most 256 KiB, duplicate ids refused |

**Icon host note.** The current `format.rs` icon allowlist (lines 33-37) names only
`raw.githubusercontent.com`, `github.com` and `objects.githubusercontent.com`. The release brief for
this repository points icons at `https://yappers.io/yapps/icons/<id>.png`, so that is the default;
a client build whose allowlist has not added `yappers.io` will refuse the catalog. Until that host
change lands, `npm run catalog -- --github-icons` emits
`https://raw.githubusercontent.com/yappersio/yappers-official-yapps/main/yapps/<id>/icon.png`,
which passes today's allowlist. Both forms use the same catalog bytes and signature rules.

## Tests

```sh
npm test
```

The suite moves the original app tests (convergence, host-verified sender, keyboard/DOM flows and
the linear-time replay checks) and adds release and catalog tests. The new tests build a throwaway
Ed25519 key in a temporary directory and round-trip both signatures; no real key exists in the
repository. Every script can be syntax-checked with `node --check`.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for the rules a new official Yapp must meet. In short: no
network, no tracking, light and dark, English and Turkish, tests for its logic, and it never asks for
recovery words or passwords.

## License

MIT. See [LICENSE](LICENSE).
