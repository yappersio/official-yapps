// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import {
  existsSync,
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
  OFFICIAL_ICON_BASE,
  writeCatalog,
} from "./catalog.mjs";
import {
  FORMAT_RS_ICON_HOSTS,
  validateCatalogApps,
  validId,
  validLicence,
  validReleaseUrl,
  validSha256,
  validVersion,
} from "./catalog-format.mjs";
import { REPO_ROOT, REPO_URL, sha256Hex } from "./lib.mjs";

function keyPair(directory) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const path = join(directory, "throwaway-catalog-key.pem");
  writeFileSync(path, privateKey.export({ type: "pkcs8", format: "pem" }));
  return { path, publicKey };
}

test("the catalog carries every Yapp with the host's exact field names", () => {
  const { apps, bundles } = buildCatalog(REPO_ROOT);
  assert.deepEqual(apps.map((app) => app.id), ["checklist", "tictactoe"]);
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
    ]);
    assert.equal(app.version, "1.0.0");
    assert.equal(app.minApi, 1);
    assert.equal(app.licence, "MIT");
    assert.equal(app.source, REPO_URL);
    assert.equal(app.icon, `${OFFICIAL_ICON_BASE}/${app.id}.png`);
    assert.equal(
      app.url,
      `${REPO_URL}/releases/download/${app.id}-v${app.version}/${app.id}.xdc`,
    );
    const xdc = bundles.get(app.id);
    assert.equal(app.size, xdc.length);
    assert.equal(app.sha256, sha256Hex(xdc));
  }
  assert.equal(apps[0].name.tr, "Yapılacaklar");
  assert.equal(apps[1].name.tr, "XOX");
});

test("the catalog bytes and every bundle are written together", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-catalog-"));
  try {
    const result = writeCatalog(REPO_ROOT, { distDir: directory });
    assert.equal(existsSync(result.catalogPath), true);
    assert.equal(result.signaturePath, null);
    assert.equal(existsSync(join(directory, "catalog.sig")), false);

    const bytes = readFileSync(result.catalogPath);
    const apps = JSON.parse(bytes.toString("utf8"));
    validateCatalogApps(apps);
    assert.equal(Buffer.from(`${JSON.stringify(apps, null, 2)}\n`, "utf8").equals(bytes), true);

    for (const app of apps) {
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
    const { path, publicKey } = keyPair(directory);
    const result = writeCatalog(REPO_ROOT, { distDir: directory, signKey: path });
    const bytes = readFileSync(result.catalogPath);
    const signatureText = readFileSync(result.signaturePath, "utf8");
    assert.match(signatureText, /^[0-9a-f]{128}\n$/);

    const signature = Buffer.from(signatureText.trim(), "hex");
    assert.equal(verify(null, bytes, publicKey, signature), true);

    const tampered = Buffer.from(bytes);
    tampered[0] ^= 1;
    assert.equal(verify(null, tampered, publicKey, signature), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the GitHub icon mode passes the current format.rs icon allowlist", () => {
  const { apps } = buildCatalog(REPO_ROOT, { githubIcons: true });
  validateCatalogApps(apps, { iconHosts: FORMAT_RS_ICON_HOSTS });
  for (const app of apps) {
    assert.match(
      app.icon,
      /^https:\/\/raw\.githubusercontent\.com\/yappersio\/yappers-official-yapps\/main\/yapps\/[a-z0-9]+\/icon\.png$/,
    );
  }

  // The default official URL is on yappers.io, which format.rs:33-38 does not
  // allow yet. Kept as a test so the mismatch cannot be forgotten.
  assert.throws(
    () => validateCatalogApps(buildCatalog(REPO_ROOT).apps, { iconHosts: FORMAT_RS_ICON_HOSTS }),
    /icon is not an allowed/,
  );
});

test("the format bounds from format.rs are enforced", () => {
  const { apps } = buildCatalog(REPO_ROOT);
  const base = apps[0];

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
    (app) => { app.extra = true; },
  ]) {
    const app = structuredClone(base);
    mutate(app);
    assert.throws(() => validateCatalogApps([app]));
  }

  assert.throws(() => validateCatalogApps([base, structuredClone(base)]), /duplicate/);
});

test("only GitHub release assets are accepted as download URLs", () => {
  for (const valid of [
    "https://github.com/yappersio/yappers-official-yapps/releases/download/checklist-v1.0.0/checklist.xdc",
    "https://github.com/o/r/releases/download/v1/app.xdc",
    "https://objects.githubusercontent.com/github-production-release-asset/app.xdc?X-Amz-Signature=x",
  ]) {
    assert.equal(validReleaseUrl(valid), true, valid);
  }
  for (const refused of [
    "http://github.com/o/r/releases/download/v1/app.xdc",
    "https://example.com/o/r/releases/download/v1/app.xdc",
    "https://github.com/o/r/releases/latest/app.xdc",
    "https://github.com/o/r/releases/download/v1",
    "https://github.com/o/r/releases/download/v1/app.xdc/",
    "https://user:pass@github.com/o/r/releases/download/v1/app.xdc",
    "https://github.com:444/o/r/releases/download/v1/app.xdc",
    "https://raw.githubusercontent.com/o/r/main/app.xdc",
    "https://objects.githubusercontent.com/",
    "file:///C:/app.xdc",
    "https://github.com/o/r/releases/download/v1/app.xdc#fragment",
  ]) {
    assert.equal(validReleaseUrl(refused), false, refused);
  }
});
