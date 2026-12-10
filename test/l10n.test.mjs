// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Every official Yapp speaks the app's six languages: its manifest names and
// describes it in each, and its page picks each from `navigator.language`.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { loadApp } from "./dom.mjs";
import { FakePeer } from "./host.mjs";

const root = fileURLToPath(new URL("../yapps/", import.meta.url));
const apps = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const LANGUAGES = ["tr", "de", "es", "fr", "pt-BR"];

for (const app of apps) {
  test(`${app}: the manifest names the Yapp in every language`, () => {
    const manifest = readFileSync(`${root}${app}/manifest.toml`, "utf8");
    for (const language of LANGUAGES) {
      const table = new RegExp(`^\\[yappers\\.l10n\\.${language.replace("-", "\\-")}\\]\\s*\\nname = "[^"]+"\\s*\\ndescription = "[^"]+"`, "m");
      assert.match(manifest, table, `${app} lacks [yappers.l10n.${language}]`);
    }
  });

  test(`${app}: the page sets a different document language for each language`, async () => {
    const seen = new Set();
    for (const language of ["en", ...LANGUAGES]) {
      const peer = new FakePeer("ada", "Ada", { deployer: "ada" });
      // A page's ticking timers would keep the test process alive.
      const realSetInterval = globalThis.setInterval;
      globalThis.setInterval = () => 0;
      try {
        const page = await loadApp(`../yapps/${app}/app.js`, peer, language);
        seen.add(page.document.documentElement.lang);
        page.restore();
      } finally {
        globalThis.setInterval = realSetInterval;
      }
    }
    assert.deepEqual([...seen].sort(), ["de", "en", "es", "fr", "pt-BR", "tr"]);
  });
}
