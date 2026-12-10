// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildCatalog,
  nextGeneration,
  OFFICIAL_ICON_BASE,
  previousGeneration,
  readYappMetadata,
  writeCatalog,
} from "./catalog.mjs";
import {
  MAX_LANGUAGES,
  serializeCatalog,
  validateCatalogApp,
  validateCatalogApps,
  verifyCatalogFile,
  validIconUrl,
  validId,
  validLanguage,
  validLicence,
  validReleaseUrl,
  validSha256,
  validVersion,
} from "./catalog-format.mjs";
import {
  fingerprintPublicKey,
  publicKeyHexFromPrivateKey,
  REPO_ROOT,
  REPO_URL,
  sha256Hex,
  verifyWithAnyKey,
} from "./lib.mjs";

function keyPair(directory, label = "catalog") {
  const { privateKey } = generateKeyPairSync("ed25519");
  const path = join(directory, `${label}-throwaway-catalog-key.pem`);
  writeFileSync(path, privateKey.export({ type: "pkcs8", format: "pem" }));
  return { path, publicKeyHex: publicKeyHexFromPrivateKey(privateKey) };
}

function catalogFile(apps, generation = 1) {
  return { generation, apps };
}

const SAMPLE_IDS = [
  "boncuk",
  "checklist",
  "chess",
  "dice",
  "guess",
  "poll",
  "tictactoe",
  "watch-together",
  "when",
  "whiteboard",
  "xox-arena",
];

function checklistApp() {
  const app = buildCatalog(REPO_ROOT).apps.find((entry) => entry.id === "checklist");
  assert.ok(app, "checklist is in the catalog");
  return app;
}

test("the catalog carries every Yapp with the final field names", () => {
  const { apps, bundles, metadata } = buildCatalog(REPO_ROOT);
  assert.deepEqual(apps.map((app) => app.id), SAMPLE_IDS);
  for (const app of apps) {
    assert.deepEqual(Object.keys(app), [
      "id",
      "name",
      "description",
      "icon",
      "version",
      "url",
      "sha256",
      "size",
      "licence",
      "source",
      "minApi",
      "categories",
    ]);
    assert.equal(app.version, "1.0.0");
    assert.equal(app.minApi, 1);
    assert.equal(app.licence, "MIT");
    assert.equal(app.source, REPO_URL);
    assert.equal(app.icon, `${OFFICIAL_ICON_BASE}/${app.id}.png`);
    assert.equal(app.url, `https://yappers.io/yapps/${app.id}.xdc`);
    const xdc = bundles.get(app.id);
    assert.equal(app.size, xdc.length);
    assert.equal(app.sha256, sha256Hex(xdc));
    assert.deepEqual(app.categories, metadata.get(app.id).categories);
  }
  const checklist = apps.find((app) => app.id === "checklist");
  const tictactoe = apps.find((app) => app.id === "tictactoe");
  assert.equal(checklist.name.tr, "Yapılacaklar");
  assert.equal(tictactoe.name.tr, "XOX");
  assert.equal(
    checklist.description.en,
    "A shared checklist everyone in the chat can tick off.",
  );
  assert.equal(
    tictactoe.description.en,
    "Play tic-tac-toe with a friend, move by move.",
  );
  assert.deepEqual(metadata.get("checklist").categories, ["productivity"]);
  assert.deepEqual(metadata.get("tictactoe").categories, ["games"]);
  assert.equal(metadata.get("checklist").author, "Yappers");
  assert.equal(metadata.get("checklist").homepage, "https://yappers.io/yapps/");
});

test("the manifest is the single source for catalog metadata and categories", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-metadata-"));
  try {
    const yapp = join(directory, "yapps", "demo");
    mkdirSync(yapp, { recursive: true });
    writeFileSync(join(yapp, "manifest.toml"), `
name = "Demo"
description = "Standard manifest description"
[yappers]
description = "Catalog description"
author = "Yappers"
homepage = "https://yappers.io/yapps/"
categories = ["tools", "fun"]
[yappers.l10n.tr]
name = "Demo TR"
description = "Açıklama"
`);

    const meta = readYappMetadata(directory, "demo");
    assert.equal(meta.name, "Demo");
    assert.equal(meta.description, "Catalog description");
    assert.deepEqual(meta.categories, ["tools", "fun"]);
    assert.equal(meta.l10n.tr.name, "Demo TR");

    writeFileSync(join(yapp, "manifest.toml"), `
name = "Demo"
[yappers]
description = "Catalog description"
author = "Yappers"
homepage = "https://yappers.io/yapps/"
categories = ["not-a-category"]
`);
    assert.throws(() => readYappMetadata(directory, "demo"), /unknown category/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the catalog language maps contain exactly the manifest languages", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-extra-language-"));
  try {
    const source = join(REPO_ROOT, "yapps", "checklist");
    const target = join(directory, "yapps", "checklist");
    cpSync(source, target, { recursive: true });
    const manifestPath = join(target, "manifest.toml");
    const manifest = readFileSync(manifestPath, "utf8");
    const withoutTurkish = manifest.split("[yappers.l10n.tr]")[0].trimEnd();
    writeFileSync(manifestPath, `${withoutTurkish}

[yappers.l10n.de]
name = "Checkliste"
description = "Eine gemeinsame Liste."
`);
    const { apps } = buildCatalog(directory);
    assert.deepEqual(Object.keys(apps[0].name), ["en", "de"]);
    assert.deepEqual(Object.keys(apps[0].description), ["en", "de"]);
    assert.equal(apps[0].name.en, "Checklist");
    assert.equal(apps[0].name.de, "Checkliste");
    assert.equal(apps[0].description.de, "Eine gemeinsame Liste.");
    assert.equal("tr" in apps[0].name, false, "no English fallback is invented");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the catalog file is the { generation, apps } object and every bundle is written", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-catalog-"));
  try {
    const result = writeCatalog(REPO_ROOT, { distDir: directory });
    assert.equal(existsSync(result.catalogPath), true);
    assert.equal(result.signaturePath, null);
    assert.equal(existsSync(join(directory, "catalog.sig")), false);

    const bytes = readFileSync(result.catalogPath);
    const file = JSON.parse(bytes.toString("utf8"));
    assert.deepEqual(Object.keys(file), ["generation", "apps"]);
    assert.equal(file.generation, result.generation);
    validateCatalogApps(file.apps);
    assert.equal(serializeCatalog(file.apps, file.generation).equals(bytes), true);

    const verified = verifyCatalogFile(file);
    assert.deepEqual(verified.map((app) => app.id), SAMPLE_IDS);
    assert.equal("categories" in verified[0], false, "the host drops unknown app fields");

    for (const app of file.apps) {
      const xdc = readFileSync(join(directory, `${app.id}.xdc`));
      assert.equal(xdc.length, app.size);
      assert.equal(sha256Hex(xdc), app.sha256);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("--sign writes 128 lowercase hex over the exact catalog bytes", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-catalog-sign-"));
  try {
    const { path, publicKeyHex } = keyPair(directory);
    const result = writeCatalog(REPO_ROOT, { distDir: directory, signKey: path });
    const bytes = readFileSync(result.catalogPath);
    const signatureText = readFileSync(result.signaturePath, "utf8");
    assert.match(signatureText, /^[0-9a-f]{128}\n$/);
    assert.equal(result.fingerprint, fingerprintPublicKey(publicKeyHex));
    assert.equal(verifyWithAnyKey(bytes, signatureText, [publicKeyHex]), publicKeyHex);

    const tampered = Buffer.from(bytes);
    tampered[0] ^= 1;
    assert.equal(verifyWithAnyKey(tampered, signatureText, [publicKeyHex]), null);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a catalog signed by either pinned key verifies, and anything else is refused", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-catalog-two-keys-"));
  try {
    const main = keyPair(directory, "main");
    const backup = keyPair(directory, "backup");
    const outsider = keyPair(directory, "outsider");
    const pinned = [main.publicKeyHex, backup.publicKeyHex];

    for (const signer of [main, backup]) {
      const result = writeCatalog(REPO_ROOT, { distDir: directory, signKey: signer.path });
      const bytes = readFileSync(result.catalogPath);
      const signature = readFileSync(result.signaturePath, "utf8");
      assert.equal(verifyWithAnyKey(bytes, signature, pinned), signer.publicKeyHex);
      assert.equal(result.fingerprint, fingerprintPublicKey(signer.publicKeyHex));
      assert.equal(verifyWithAnyKey(bytes, signature, [outsider.publicKeyHex]), null);

      const tampered = Buffer.from(bytes);
      tampered[tampered.length - 1] ^= 1;
      assert.equal(verifyWithAnyKey(tampered, signature, pinned), null);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the final verifier keeps another language and drops bad tags and unknown fields", () => {
  const base = checklistApp();
  const withGerman = structuredClone(base);
  withGerman.name.de = "Checkliste";
  withGerman.description.de = "Eine gemeinsame Liste.";

  const verified = verifyCatalogFile({
    generation: 1,
    apps: [withGerman],
    later: { permissions: ["net"] },
  });
  assert.equal(verified.length, 1);
  assert.equal(verified[0].name.de, "Checkliste");
  assert.equal(verified[0].name.en, "Checklist");
  assert.equal("categories" in verified[0], false);

  const withBadTag = structuredClone(base);
  withBadTag.name["bad tag!"] = "Bad";
  const badTag = verifyCatalogFile(catalogFile([withBadTag]));
  assert.equal(badTag.length, 1);
  assert.equal("bad tag!" in badTag[0].name, false);
  assert.equal(badTag[0].name.tr, "Yapılacaklar");
});

test("one invalid app is skipped, while the valid apps stay", () => {
  const good = checklistApp();
  const missingEnglish = structuredClone(good);
  missingEnglish.id = "missing.english";
  delete missingEnglish.name.en;
  const overlongOptional = structuredClone(good);
  overlongOptional.id = "overlong.optional";
  overlongOptional.name.tr = "a".repeat(81);
  const missingVersion = structuredClone(good);
  missingVersion.id = "missing.version";
  delete missingVersion.version;

  const verified = verifyCatalogFile(catalogFile([
    missingEnglish,
    overlongOptional,
    missingVersion,
    good,
    structuredClone(good),
  ]));
  assert.deepEqual(verified.map((app) => app.id), [good.id]);
});

test("the verifier requires the apps object and caps the app count", () => {
  const base = checklistApp();
  assert.throws(() => verifyCatalogFile([base]), /object with an apps array/);
  assert.throws(() => verifyCatalogFile({}), /object with an apps array/);
  assert.throws(
    () => verifyCatalogFile(catalogFile(Array(501).fill(base))),
    /at most 500 apps/,
  );
});

test("the language map keeps English plus at most fifteen other languages", () => {
  const base = checklistApp();
  const many = structuredClone(base);
  many.name = { en: base.name.en };
  for (let index = 0; index < 20; index += 1) {
    many.name[`l${String(index).padStart(2, "0")}`] = `Name ${index}`;
  }
  const [kept] = verifyCatalogFile(catalogFile([many]));
  assert.equal(Object.keys(kept.name).length, MAX_LANGUAGES);
  assert.equal(kept.name.en, "Checklist");
  assert.deepEqual(
    Object.keys(kept.name).slice(1),
    Array.from({ length: MAX_LANGUAGES - 1 }, (_, index) => `l${String(index).padStart(2, "0")}`),
  );
});

test("every icon and bundle the catalog names is on yappers.io below /yapps/", () => {
  for (const app of buildCatalog(REPO_ROOT).apps) {
    assert.equal(app.icon, `https://yappers.io/yapps/icons/${app.id}.png`);
    assert.equal(app.url, `https://yappers.io/yapps/${app.id}.xdc`);
  }
  for (const valid of ["https://yappers.io/yapps/icons/checklist.png"]) {
    assert.equal(validIconUrl(valid), true, valid);
  }
  for (const refused of [
    "https://raw.githubusercontent.com/yappersio/yappers-official-yapps/main/icon.png",
    "https://github.com/o/r/raw/main/icon.png",
    "https://yappers.io/icons/checklist.png",
    "https://yappers.io/yapps/",
    "https://yappers.io/yapps",
    "https://example.com/yapps/icons/checklist.png",
  ]) {
    assert.equal(validIconUrl(refused), false, refused);
  }
});

test("the format bounds from format.rs are enforced", () => {
  const { apps } = buildCatalog(REPO_ROOT);
  const base = apps.find((app) => app.id === "checklist");

  assert.equal(validId("checklist"), true);
  assert.equal(validId("Bad Id"), false);
  assert.equal(validId("a"), true);
  assert.equal(validVersion("1.0.0"), true);
  assert.equal(validVersion("1.0"), false);
  assert.equal(validVersion("1.0.0-rc.1"), true);
  assert.equal(validSha256("a".repeat(64)), true);
  assert.equal(validSha256("A".repeat(64)), false);
  assert.equal(validLicence("MIT"), true);
  assert.equal(validLicence("MIT\n"), false);
  assert.equal(validLanguage("en"), true);
  assert.equal(validLanguage("pt-BR"), true);
  assert.equal(validLanguage("e"), false);
  assert.equal(validLanguage("1en"), false);
  assert.equal(validLanguage("en!"), false);
  assert.equal(validLanguage("a".repeat(36)), false);

  for (const mutate of [
    (app) => { app.id = "Bad Id"; },
    (app) => { app.name.en = "a".repeat(81); },
    (app) => { app.description.tr = "a".repeat(501); },
    (app) => { app.version = "1.0"; },
    (app) => { app.sha256 = "A".repeat(64); },
    (app) => { app.size = 0; },
    (app) => { app.size = 10 * 1024 * 1024 + 1; },
    (app) => { app.licence = "MIT\n"; },
    (app) => { app.minApi = 0; },
    (app) => { app.url = "https://example.com/checklist.xdc"; },
    (app) => { app.icon = "https://example.com/checklist.png"; },
    (app) => { app.name = { tr: "Türkçe" }; },
  ]) {
    const app = structuredClone(base);
    mutate(app);
    assert.throws(() => validateCatalogApps([app]));
  }

  const extra = structuredClone(base);
  extra.extraField = true;
  assert.doesNotThrow(() => validateCatalogApp(extra));
  assert.throws(() => validateCatalogApps([base, structuredClone(base)]), /duplicate/);
});

test("only yappers.io/yapps/ paths are accepted as download URLs, as format.rs", () => {
  for (const valid of [
    "https://yappers.io/yapps/checklist.xdc",
    "https://yappers.io/yapps/apps/v1/checklist.xdc",
  ]) {
    assert.equal(validReleaseUrl(valid), true, valid);
  }
  for (const refused of [
    "https://github.com/yappersio/yappers-official-yapps/releases/download/apps-v1/checklist.xdc",
    "https://objects.githubusercontent.com/github-production-release-asset/app.xdc",
    "http://yappers.io/yapps/checklist.xdc",
    "https://example.com/o/r/releases/download/v1/app.xdc",
    "https://raw.githubusercontent.com/o/r/main/app.xdc",
    "file:///C:/app.xdc",
    "https://yappers.io/other/checklist.xdc",
    "https://yappers.io/yapps",
    "https://yappers.io/yapps/",
    "https://yappers.io/yapps/checklist.xdc#fragment",
    "https://user:pass@yappers.io/yapps/checklist.xdc",
    "https://yappers.io:444/yapps/checklist.xdc",
  ]) {
    assert.equal(validReleaseUrl(refused), false, refused);
  }
});

test("every signing raises the generation, and an older catalog is refused", () => {
  // The next generation is the Unix time in seconds, or one above the previous if that is higher.
  assert.equal(nextGeneration(0, { now: 1_767_225_600_000 }), 1_767_225_600);
  assert.equal(nextGeneration(1_767_225_600, { now: 1_767_225_600_000 }), 1_767_225_601);
  assert.equal(nextGeneration(5, { now: 0 }), 6);
  assert.equal(nextGeneration(5, { requested: 9 }), 9);
  assert.throws(() => nextGeneration(5, { requested: 5 }), /above the previous/);
  assert.throws(() => nextGeneration(5, { requested: 1.5 }), /above the previous/);
  assert.throws(() => serializeCatalog([], 0), /generation/);

  const directory = mkdtempSync(join(tmpdir(), "yappers-catalog-generation-"));
  try {
    const first = writeCatalog(REPO_ROOT, { distDir: directory, now: 0 });
    assert.equal(first.generation, 1);
    assert.equal(previousGeneration(directory), 1);
    const second = writeCatalog(REPO_ROOT, { distDir: directory, now: 0 });
    assert.equal(second.generation, 2, "a second build in the same dist rises");
    assert.throws(() => writeCatalog(REPO_ROOT, { distDir: directory, generation: 2 }), /above the previous/);

    const replay = JSON.parse(first.bytes.toString("utf8"));
    assert.throws(() => verifyCatalogFile(replay, { minGeneration: 2 }), /older than one already accepted/);
    assert.equal(verifyCatalogFile(replay, { minGeneration: 1 }).length, SAMPLE_IDS.length, "the same generation is a re-fetch");
    assert.throws(() => verifyCatalogFile({ apps: [] }), /whole-number generation/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
