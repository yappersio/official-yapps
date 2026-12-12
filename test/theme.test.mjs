// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Host colors style the chrome. Content with a shared meaning (e.g. a
// pen index) uses a fixed palette in :root, even under a monochrome theme.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../yapps/", import.meta.url));
const apps = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

/// Removes every `var(--yp-*, fallback)` expression, nesting included.
export function withoutFallbacks(css) {
  let out = "";
  let index = 0;
  while (index < css.length) {
    const start = css.indexOf("var(--yp-", index);
    if (start < 0) {
      out += css.slice(index);
      break;
    }
    out += css.slice(index, start);
    let depth = 0;
    let end = start;
    for (; end < css.length; end += 1) {
      if (css[end] === "(") depth += 1;
      else if (css[end] === ")") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    out += "THEMED";
    index = end + 1;
  }
  return out.replace(/\/\*[\s\S]*?\*\//g, "");
}

const NAMED = /\b(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|gold|teal|navy|cyan|magenta|brown|lime)\b/i;

/// Removes the blocks whose selector matches `selector`, braces balanced.
function withoutBlocks(css, selector) {
  let out = "";
  let index = 0;
  for (;;) {
    const match = selector.exec(css.slice(index));
    if (!match) break;
    const start = index + match.index;
    out += css.slice(index, start);
    let depth = 0;
    let end = css.indexOf("{", start);
    for (; end < css.length; end += 1) {
      if (css[end] === "{") depth += 1;
      else if (css[end] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    index = end + 1;
  }
  return out + css.slice(index);
}

/// The fallback palette lives in `:root` and the `prefers-color-scheme` block;
/// everything else must read a variable.
export function themeViolations(css) {
  const outside = withoutBlocks(
    withoutBlocks(css.replace(/\/\*[\s\S]*?\*\//g, ""), /^:root\s*\{/m),
    /@media\s*\(prefers-color-scheme[^)]*\)\s*\{/,
  );
  const bare = withoutFallbacks(outside);
  const found = [];
  for (const line of bare.split("\n")) {
    if (/#[0-9a-fA-F]{3,8}\b/.test(line)) found.push(line.trim());
    else if (/\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i.test(line)) found.push(line.trim());
    else if (/:\s*[^;{]*\b(color|background|border[a-z-]*|fill|stroke|outline)\b[^;]*:/.test(line)) continue;
    else if (/^\s*(color|background(-color)?|border(-[a-z]+)?(-color)?|fill|stroke|outline(-color)?|box-shadow|text-shadow)\s*:/.test(line) && NAMED.test(line.replace(/var\([^)]*\)/g, ""))) {
      found.push(line.trim());
    } else if (/^\s*border(-[a-z]+)*-radius\s*:/.test(line) && !/^\s*[a-z-]+\s*:\s*(0|THEMED|inherit|50%|var\(--[a-z-]+\))(\s+(0|THEMED|var\(--[a-z-]+\)))*\s*;?\s*$/.test(line)) {
      found.push(line.trim());
    } else if (/^\s*font-family\s*:/.test(line) && !/THEMED|inherit|var\(--font|Symbol/.test(line)) {
      found.push(line.trim());
    }
  }
  return found;
}

test("the checker flags a literal colour, radius and font", () => {
  assert.equal(themeViolations(":root {\n  --a: #fff;\n}\na {\n  color: var(--a);\n}").length, 0);
  assert.equal(
    themeViolations("@media (prefers-color-scheme: dark) {\n  :root {\n    --a: #000;\n  }\n}").length,
    0,
  );
  assert.equal(themeViolations("a {\n  color: #123456;\n}").length, 1);
  assert.equal(themeViolations("a {\n  background: rgba(0,0,0,.3);\n}").length, 1);
  assert.equal(themeViolations("a {\n  border-radius: 8px;\n}").length, 1);
  assert.equal(themeViolations("a {\n  border-radius: var(--radius);\n}").length, 0);
  assert.equal(themeViolations("a {\n  font-family: Arial;\n}").length, 1);
  assert.equal(themeViolations("a {\n  color: white;\n}").length, 1);
});

for (const app of apps) {
  test(`${app}: manifest opts into the app theme`, () => {
    const manifest = readFileSync(`${root}${app}/manifest.toml`, "utf8");
    assert.match(manifest, /^theme\s*=\s*"app"\s*$/m);
  });

  test(`${app}: CSS keeps palettes in variables and respects host typography and radii`, () => {
    const path = `${root}${app}/style.css`;
    assert.ok(existsSync(path));
    assert.deepEqual(themeViolations(readFileSync(path, "utf8")), []);
  });

  test(`${app}: scripts hold no literal colours`, () => {
    for (const file of ["app.js", "logic.js"]) {
      const path = `${root}${app}/${file}`;
      if (!existsSync(path)) continue;
      const source = readFileSync(path, "utf8");
      assert.doesNotMatch(source, /["'`]#[0-9a-fA-F]{3,8}["'`]/, `${app}/${file} has a hex colour`);
      assert.doesNotMatch(source, /["'`]rgba?\(/, `${app}/${file} has an rgb colour`);
    }
  });
}

test("content colors never resolve through the host theme or change in dark mode", () => {
  const pens = (count) => ["paper", ...Array.from({ length: count }, (_, i) => `pen-${i}`)];
  for (const [app, palette] of Object.entries({
    whiteboard: pens(8),
    guess: pens(6),
    chess: ["light-square", "dark-square", "white-piece", "black-piece"],
    tictactoe: ["tile", "grid", "x", "o"],
    "xox-arena": ["tile", "grid", "x", "o"],
    dice: ["face", "number"],
    poll: ["track", "fill"],
    when: ["heat-high", "heat-low", "heat-ink"],
  })) {
    const css = readFileSync(`${root}${app}/style.css`, "utf8");
    const colors = palette.map((name) => {
      const declarations = [...css.matchAll(new RegExp(`--${name}: *([^;]+);`, "g"))];
      assert.equal(declarations.length, 1, `${app} --${name}`);
      const color = declarations[0][1].toLowerCase();
      assert.match(color, /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/);
      return color;
    });
    assert.equal(new Set(colors).size, colors.length, app);
  }
});
