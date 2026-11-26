# Signing the Yapp catalog

The catalog is two files: `catalog.json` and `catalog.sig`. The signature is one Ed25519
signature over the exact bytes of `catalog.json`. The Yappers app will pin **two** public keys,
a main key and a backup key, and accepts a signature made with either one. You only ever sign
with one of them.

`tools/keygen.mjs` prints two lines:

1. the **public key**, 64 lowercase hex characters, the value the app pins in
   `apps/desktop/src-tauri/src/webxdc_catalog/key.rs`;
2. the **fingerprint**, 64 lowercase hex characters: the SHA-256 of the raw 32-byte public key,
   the same value the app shows beside a catalog (`key.rs::fingerprint`).

It never prints or copies the private key anywhere except the file you name.

## 1. Make the main and backup keys

Run this twice, with different output paths:

```sh
node tools/keygen.mjs --out /secure/yappers-catalog-main.pem --label main
node tools/keygen.mjs --out /secure/yappers-catalog-backup.pem --label backup
```

Each run prints the public key on the first line and its fingerprint on the second. The `--label`
only checks that you meant `main` or `backup`; the output file name identifies the key. The key
file itself is a normal PKCS#8 PEM file. On Windows, use a path such as
`C:\Users\<you>\secure\yappers-catalog-main.pem` instead of `/secure/...`.

Store both private key files offline, like the app's updater key. Keep the backup somewhere else,
for example on a USB stick in a drawer. Do not put either file in this repository, a chat, a build
log or a cloud note. `*.key` and `*.pem` are ignored by git, but keep them outside the repository
anyway.

## 2. Give the public keys to the developer

Send the two **first lines** (the public keys, not the private files) to the developer. The
developer pins both in the Yappers app before the release. The two printed fingerprints are for
comparing what you sent with what the app shows; they are not secret.

## 3. Publish a catalog change

Build and sign with the main key:

```sh
npm run catalog -- --sign /secure/yappers-catalog-main.pem
```

The command writes `dist/catalog.json`, `dist/catalog.sig`, every `dist/<id>.xdc`, and prints the
catalog's generation and the fingerprint of the key it used. Check that it matches the main key's
fingerprint. Upload the catalog, its signature, the `.xdc` files and the icons (`icons/<id>.png`) to
the site's `/yapps/` folder, so the catalog is served at `https://yappers.io/yapps/catalog.json` and
`https://yappers.io/yapps/catalog.sig`: the app takes catalog files from nowhere else.

Every signing raises the catalog's `generation` (the Unix time in seconds, or one more than the
catalog in `dist/`). The app refuses a catalog older than the newest it has seen, so never upload an
older build over a newer one: build again instead. Keep `dist/catalog.json` from the last signing
(or pass `--generation` above the published one) when you sign on another machine.

Do not edit `catalog.json` after signing, and do not upload a signature from an earlier build. If
you need to change anything, run the command again.

## 4. If the main key is lost

Sign with the backup key:

```sh
npm run catalog -- --sign /secure/yappers-catalog-backup.pem
```

That keeps the catalog working because the app pins the backup too. Then plan a new app release
that pins a fresh main/backup pair and retire the old pair. A lost key cannot be recovered; the
backup is for continuity, not for guessing the lost key.
