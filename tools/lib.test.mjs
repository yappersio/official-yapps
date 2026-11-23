// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { parseManifest, readChangelog } from "./lib.mjs";

function fixture(manifest, changelog) {
  const root = mkdtempSync(join(tmpdir(), "yappers-lib-"));
  mkdirSync(join(root, "yapps", "demo"), { recursive: true });
  if (manifest !== null) writeFileSync(join(root, "yapps", "demo", "manifest.toml"), manifest);
  if (changelog !== null) writeFileSync(join(root, "yapps", "demo", "CHANGELOG.md"), changelog);
  return root;
}

test("the manifest reader builds nested tables and arrays", () => {
  const manifest = parseManifest(`
name = "Checklist"
description = "A shared checklist for a chat."
source_code_url = "https://example.org/checklist"

[yappers] # Yappers metadata
min_api = 1
version = "1.0.0"
auto_update = true
categories = ["productivity", "tools"] # fixed list
author = "Yappers"

[yappers.l10n.tr]
name = "Yapılacaklar"
description = "Sohbetteki herkesin işaretleyebildiği ortak bir liste."
`);
  assert.equal(manifest.top.name, "Checklist");
  assert.deepEqual(manifest.yappers.categories, ["productivity", "tools"]);
  assert.equal(manifest.yappers.auto_update, true);
  assert.equal(manifest.yappers.l10n.tr.name, "Yapılacaklar");
  assert.equal(
    manifest.yappers.l10n.tr.description,
    "Sohbetteki herkesin işaretleyebildiği ortak bir liste.",
  );
});

test("the manifest reader refuses duplicate keys and malformed arrays", () => {
  assert.throws(
    () => parseManifest("[yappers]\nauthor = \"Yappers\"\nauthor = \"Other\"\n"),
    /duplicate key/,
  );
  assert.throws(
    () => parseManifest("categories = [\"games\",,\"fun\"]\n"),
    /unsupported value|expected a comma/,
  );
});

test("the changelog requires English and keeps other languages when written", () => {
  const onlyEnglish = fixture(null, `# Changelog

## 1.0.0

### en

English only.
`);
  try {
    assert.deepEqual(readChangelog(onlyEnglish, "demo", "1.0.0"), { en: "English only." });
  } finally {
    rmSync(onlyEnglish, { recursive: true, force: true });
  }

  const withTurkish = fixture(null, `# Changelog

## 1.0.0

### en

English text.

### tr

Türkçe metin.
`);
  try {
    assert.deepEqual(readChangelog(withTurkish, "demo", "1.0.0"), {
      en: "English text.",
      tr: "Türkçe metin.",
    });
  } finally {
    rmSync(withTurkish, { recursive: true, force: true });
  }
});

test("the changelog refuses a missing English section or an empty optional section", () => {
  const missingEnglish = fixture(null, `# Changelog

## 1.0.0

### tr

Sadece Türkçe.
`);
  try {
    assert.throws(
      () => readChangelog(missingEnglish, "demo", "1.0.0"),
      /missing its en changelog section/,
    );
  } finally {
    rmSync(missingEnglish, { recursive: true, force: true });
  }

  const emptyTurkish = fixture(null, `# Changelog

## 1.0.0

### en

English text.

### tr

`);
  try {
    assert.throws(
      () => readChangelog(emptyTurkish, "demo", "1.0.0"),
      /empty tr changelog section/,
    );
  } finally {
    rmSync(emptyTurkish, { recursive: true, force: true });
  }
});
