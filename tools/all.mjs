// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Node 24 no longer treats a bare directory argument to `node --test` as a
// directory to search. This package entry point keeps the documented command
// `node --test test/ tools/` working on every supported Node version.

import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
for (const name of (await readdir(here)).sort()) {
  if (name.endsWith(".test.mjs")) {
    await import(pathToFileURL(join(here, name)).href);
  }
}
