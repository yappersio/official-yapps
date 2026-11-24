#!/usr/bin/env node
// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Build the signed-catalog payload from every Yapp in `yapps/`:
//
//   node tools/catalog.mjs
//   node tools/catalog.mjs --sign /secure/yappers-catalog-main.pem
//
// `catalog.json` is the exact byte string the host verifies; `catalog.sig` is
// the raw Ed25519 signature over those bytes as 128 lowercase hex characters.
// A signed build prints the signing key's fingerprint. Signing is a local
// maintainer step; CI never holds the key.

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  serializeCatalog,
  validateCatalogApps,
  validIconUrl,
  validLanguage,
  validReleaseUrl,
} from "./catalog-format.mjs";
import {
  fingerprintPublicKey,
  listYapps,
  publicKeyHexFromPrivateKey,
  readManifest,
  readPrivateKey,
  REPO_ROOT,
  REPO_URL,
  requireString,
  requireStringArray,
  sha256Hex,
  signBytes,
  signatureHex,
} from "./lib.mjs";
import { buildXdc } from "./pack.mjs";
import { readYappRelease } from "./release-prepare.mjs";

export const OFFICIAL_ICON_BASE = "https://yappers.io/yapps/icons";
export const CATEGORIES = new Set(["games", "productivity", "social", "tools", "fun"]);
const GITHUB_ICON_BASE = "https://raw.githubusercontent.com/yappersio/yappers-official-yapps/main/yapps";

/**
 * Read the `[yappers]` metadata the manifest owns. Categories are validated
 * here and written into each catalog app as an extra field; the final 0.0.2
 * host ignores unknown app fields, so the catalog stays forward-compatible.
 */
export function readYappMetadata(root, id) {
  const { top, yappers } = readManifest(root, id);
  const name = requireString(top, "name", `${id}: name`);
  const description = requireString(yappers, "description", `${id}: [yappers].description`);
  const author = requireString(yappers, "author", `${id}: [yappers].author`);
  const homepage = requireString(yappers, "homepage", `${id}: [yappers].homepage`);
  let homepageUrl;
  try {
    homepageUrl = new URL(homepage);
  } catch {
    throw new Error(`${id}: [yappers].homepage must be an https URL`);
  }
  if (homepageUrl.protocol !== "https:") {
    throw new Error(`${id}: [yappers].homepage must be an https URL`);
  }

  const categories = requireStringArray(yappers, "categories", `${id}: [yappers].categories`);
  for (const category of categories) {
    if (!CATEGORIES.has(category)) {
      throw new Error(`${id}: unknown category ${category}; use ${[...CATEGORIES].join(", ")}`);
    }
  }

  const l10n = {};
  if (yappers.l10n !== undefined) {
    if (!yappers.l10n || typeof yappers.l10n !== "object" || Array.isArray(yappers.l10n)) {
      throw new Error(`${id}: [yappers.l10n] must be a table of languages`);
    }
    for (const [language, text] of Object.entries(yappers.l10n)) {
      // English comes from the standard top-level name and [yappers].description.
      if (language === "en") continue;
      // The catalog verifier drops bad tags, so do not make them fatal here.
      if (!validLanguage(language)) continue;
      if (!text || typeof text !== "object" || Array.isArray(text)) {
        throw new Error(`${id}: [yappers.l10n.${language}] must be a table`);
      }
      for (const key of Object.keys(text)) {
        if (key !== "name" && key !== "description") {
          throw new Error(`${id}: [yappers.l10n.${language}] may only have name and description`);
        }
      }
      l10n[language] = {
        name: requireString(text, "name", `${id}: [yappers.l10n.${language}].name`),
        description: requireString(
          text,
          "description",
          `${id}: [yappers.l10n.${language}].description`,
        ),
      };
    }
  }

  return { name, description, author, homepage, categories, l10n };
}

export function iconUrlFor(id, { iconBase = OFFICIAL_ICON_BASE, githubIcons = false } = {}) {
  return githubIcons
    ? `${GITHUB_ICON_BASE}/${id}/icon.png`
    : `${iconBase.replace(/\/+$/, "")}/${id}.png`;
}

/**
 * Build every catalog entry and the matching `.xdc` bytes. An entry is only
 * returned after the same field and URL checks the host applies.
 */
export function buildCatalog(root = REPO_ROOT, options = {}) {
  const apps = [];
  const bundles = new Map();
  const metadata = new Map();

  for (const id of listYapps(root)) {
    const { version, minApi } = readYappRelease(root, id);
    const meta = readYappMetadata(root, id);
    const name = { en: meta.name };
    const description = { en: meta.description };
    for (const language of Object.keys(meta.l10n).sort()) {
      if (language === "en") continue;
      name[language] = meta.l10n[language].name;
      description[language] = meta.l10n[language].description;
    }

    const directory = join(root, "yapps", id);
    const xdc = buildXdc(directory);
    const url = `${REPO_URL}/releases/download/${id}-v${version}/${id}.xdc`;
    const icon = iconUrlFor(id, options);
    if (!validReleaseUrl(url)) throw new Error(`${id}: the download URL would not pass the host`);
    if (!validIconUrl(icon)) throw new Error(`${id}: the icon URL would not pass the host: ${icon}`);

    apps.push({
      id,
      name,
      description,
      icon,
      version,
      url,
      sha256: sha256Hex(xdc),
      size: xdc.length,
      licence: "MIT",
      source: REPO_URL,
      minApi,
      categories: meta.categories,
    });
    bundles.set(id, xdc);
    metadata.set(id, {
      author: meta.author,
      homepage: meta.homepage,
      categories: meta.categories,
    });
  }

  apps.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  validateCatalogApps(apps);
  return { apps, bundles, metadata };
}

/** Write the catalog, its signature when asked, and the `.xdc` each entry hashes. */
export function writeCatalog(root = REPO_ROOT, {
  distDir = join(root, "dist"),
  signKey = null,
  iconBase = OFFICIAL_ICON_BASE,
  githubIcons = false,
} = {}) {
  const { apps, bundles, metadata } = buildCatalog(root, { iconBase, githubIcons });
  const bytes = serializeCatalog(apps);

  mkdirSync(distDir, { recursive: true });
  for (const [id, xdc] of bundles) {
    writeFileSync(join(distDir, `${id}.xdc`), xdc);
  }

  const catalogPath = join(distDir, "catalog.json");
  writeFileSync(catalogPath, bytes);

  // Never leave a signature from an earlier build beside a newer catalog.
  const signaturePath = join(distDir, "catalog.sig");
  rmSync(signaturePath, { force: true });
  let fingerprint = null;
  if (signKey) {
    const privateKey = readPrivateKey(signKey);
    const signature = signBytes(privateKey, bytes);
    writeFileSync(signaturePath, signatureHex(signature));
    fingerprint = fingerprintPublicKey(publicKeyHexFromPrivateKey(privateKey));
  }

  return {
    catalogPath,
    signaturePath: signKey ? signaturePath : null,
    apps,
    bytes,
    metadata,
    fingerprint,
  };
}

function parseArgs(argv) {
  const args = { sign: null, iconBase: OFFICIAL_ICON_BASE, githubIcons: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const [flag, inline] = arg.includes("=") ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)] : [arg, null];
    const value = () => {
      if (inline !== null) return inline;
      index += 1;
      const next = argv[index];
      if (next === undefined) throw new Error(`${flag} needs a value`);
      return next;
    };
    if (flag === "--sign") {
      args.sign = value();
    } else if (flag === "--icon-base") {
      args.iconBase = value();
    } else if (flag === "--github-icons") {
      args.githubIcons = true;
    } else if (flag === "--help" || flag === "-h") {
      args.help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return args;
}

function main(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stderr.write("usage: node tools/catalog.mjs [--sign <private-key>] [--icon-base <url>] [--github-icons]\n");
    return;
  }
  const result = writeCatalog(REPO_ROOT, {
    signKey: args.sign ? resolve(args.sign) : null,
    iconBase: args.iconBase,
    githubIcons: args.githubIcons,
  });
  process.stdout.write(`${result.catalogPath}\n`);
  if (result.signaturePath) {
    process.stdout.write(`${result.signaturePath}\n`);
    process.stdout.write(`signed with key fingerprint ${result.fingerprint}\n`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n`);
    process.exit(1);
  }
}
