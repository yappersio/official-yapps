#!/usr/bin/env node
// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Build the signed-catalog payload from every Yapp in `yapps/`:
//
//   node tools/catalog.mjs
//   node tools/catalog.mjs --sign /secure/catalog-key.pem
//
// `catalog.json` is the exact byte string the host verifies; `catalog.sig` is
// the raw Ed25519 signature over those bytes as 128 lowercase hex characters.
// Signing is a local maintainer step. CI never holds the key.

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  serializeCatalog,
  validateCatalogApps,
  validIconUrl,
  validReleaseUrl,
} from "./catalog-format.mjs";
import {
  listYapps,
  readManifest,
  readPrivateKey,
  REPO_ROOT,
  REPO_URL,
  requireString,
  sha256Hex,
  signBytes,
  signatureHex,
} from "./lib.mjs";
import { buildXdc } from "./pack.mjs";
import { readYappRelease } from "./release-prepare.mjs";

export const OFFICIAL_ICON_BASE = "https://yappers.io/yapps/icons";
const GITHUB_ICON_BASE = "https://raw.githubusercontent.com/yappersio/yappers-official-yapps/main/yapps";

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

  for (const id of listYapps(root)) {
    const { version, minApi } = readYappRelease(root, id);
    const { top, yappers } = readManifest(root, id);
    const nameEn = requireString(top, "name", `${id}: name`);
    const nameTr = requireString(yappers, "name_tr", `${id}: [yappers].name_tr`);
    const descriptionEn = requireString(top, "description", `${id}: description`);
    const descriptionTr = requireString(yappers, "description_tr", `${id}: [yappers].description_tr`);

    const directory = join(root, "yapps", id);
    const xdc = buildXdc(directory);
    const url = `${REPO_URL}/releases/download/${id}-v${version}/${id}.xdc`;
    const icon = iconUrlFor(id, options);
    if (!validReleaseUrl(url)) throw new Error(`${id}: the download URL would not pass the host`);
    if (!validIconUrl(icon)) throw new Error(`${id}: the icon URL would not pass the host: ${icon}`);

    apps.push({
      id,
      name: { en: nameEn, tr: nameTr },
      description: { en: descriptionEn, tr: descriptionTr },
      icon,
      version,
      url,
      sha256: sha256Hex(xdc),
      size: xdc.length,
      licence: "MIT",
      source: REPO_URL,
      minApi,
    });
    bundles.set(id, xdc);
  }

  apps.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  validateCatalogApps(apps);
  return { apps, bundles };
}

/** Write the catalog, its signature when asked, and the `.xdc` each entry hashes. */
export function writeCatalog(root = REPO_ROOT, {
  distDir = join(root, "dist"),
  signKey = null,
  iconBase = OFFICIAL_ICON_BASE,
  githubIcons = false,
} = {}) {
  const { apps, bundles } = buildCatalog(root, { iconBase, githubIcons });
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
  if (signKey) {
    const privateKey = readPrivateKey(signKey);
    const signature = signBytes(privateKey, bytes);
    writeFileSync(signaturePath, signatureHex(signature));
  }

  return { catalogPath, signaturePath: signKey ? signaturePath : null, apps, bytes };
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
  if (result.signaturePath) process.stdout.write(`${result.signaturePath}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n`);
    process.exit(1);
  }
}
