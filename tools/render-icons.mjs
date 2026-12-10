#!/usr/bin/env node
// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Renders every Yapp's `icon.svg` (the source of its icon) to the 256x256
// `icon.png` that is packed, with a headless Chromium driven by Playwright.
// The repository has no dependencies, so Playwright is not one of them: pass
// the path of an installed `playwright-core` package (its browsers installed).
//
//   node tools/render-icons.mjs --playwright <path/to/playwright-core> [--sheet <out.png>]
//
// `--sheet` also writes a contact sheet: every icon at 64 px and at 24 px, on a
// light and a dark background, to check them side by side.
//
// The icons share one grid: a 256 tile with a 56 corner radius and a vertical
// gradient of the Yapp's hue, a white glyph inside the 44..212 safe area drawn
// with a 16 stroke (round caps and joins), and secondary parts at 55% white.

import { readdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const yapps = join(here, "..", "yapps");

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? (process.argv[index + 1] ?? null) : null;
}

const playwrightPath = argument("--playwright");
if (!playwrightPath) {
  process.stderr.write(
    "usage: node tools/render-icons.mjs --playwright <path/to/playwright-core> [--sheet <out.png>]\n",
  );
  process.exit(1);
}
const require = createRequire(import.meta.url);
const { chromium } = require(resolve(playwrightPath));

const apps = readdirSync(yapps, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(yapps, entry.name, "icon.svg")))
  .map((entry) => entry.name)
  .sort();

function dataUrl(app) {
  const svg = readFileSync(join(yapps, app, "icon.svg"));
  return `data:image/svg+xml;base64,${svg.toString("base64")}`;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 256, height: 256 }, deviceScaleFactor: 1 });
  for (const app of apps) {
    await page.setContent(
      `<html><body style="margin:0;background:transparent"><img src="${dataUrl(app)}" width="256" height="256" style="display:block"></body></html>`,
    );
    await page.waitForFunction(() => document.images[0]?.complete);
    const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: 256, height: 256 } });
    writeFileSync(join(yapps, app, "icon.png"), png);
    process.stdout.write(`${app}/icon.png\n`);
  }

  const sheet = argument("--sheet");
  if (sheet) {
    const cell = (app, size) =>
      `<figure><img src="${dataUrl(app)}" width="${size}" height="${size}"><figcaption>${app}</figcaption></figure>`;
    const row = (background, color, size) =>
      `<section style="background:${background};color:${color}">${apps.map((app) => cell(app, size)).join("")}</section>`;
    await page.setViewportSize({ width: apps.length * 96 + 32, height: 400 });
    await page.setContent(`<html><head><style>
      body { margin: 0; font: 11px system-ui, sans-serif; }
      section { display: flex; padding: 16px; }
      figure { margin: 0; width: 96px; display: flex; flex-direction: column; align-items: center; gap: 6px; }
      figcaption { opacity: 0.75; }
    </style></head><body>
      ${row("#f4f4f6", "#202024", 64)}
      ${row("#17171b", "#e8e8ee", 64)}
      ${row("#f4f4f6", "#202024", 24)}
      ${row("#17171b", "#e8e8ee", 24)}
    </body></html>`);
    await page.waitForFunction(() => [...document.images].every((image) => image.complete));
    await page.screenshot({ path: resolve(sheet), fullPage: true });
    process.stdout.write(`${resolve(sheet)}\n`);
  }
} finally {
  await browser.close();
}
