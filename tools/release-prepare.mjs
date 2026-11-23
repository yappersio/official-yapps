#!/usr/bin/env node
// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Build one Yapp and its update document:
//
//   node tools/release-prepare.mjs checklist
//   node tools/release-prepare.mjs checklist --sign /secure/update-key.pem
//
// Output: dist/<id>.xdc and dist/<id>.update.json. Signing is always local; CI
// never receives a key.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MAX_API,
  MAX_APP_BYTES,
  validReleaseUrl,
  validVersion,
} from "./catalog-format.mjs";
import {
  canonicalJson,
  readChangelog,
  readManifest,
  readPrivateKey,
  REPO_ROOT,
  REPO_URL,
  requireBoolean,
  requireInteger,
  requireString,
  sha256Hex,
  signBytes,
  UPDATES_LATEST,
  validYappId,
} from "./lib.mjs";
import { buildXdc } from "./pack.mjs";

export { sha256Hex };

export function today(now = new Date()) {
  // A release date is the maintainer's calendar day, not the UTC day.
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export function readYappRelease(root, id) {
  if (!validYappId(id)) throw new Error(`invalid Yapp id: ${id}`);
  const manifest = readManifest(root, id);
  const top = manifest.top ?? {};
  const yappers = manifest.yappers ?? {};

  const version = requireString(top, "version", `${id}: version`);
  const yappersVersion = requireString(yappers, "version", `${id}: [yappers].version`);
  if (version !== yappersVersion) {
    throw new Error(`${id}: top-level version ${version} does not match [yappers].version ${yappersVersion}`);
  }
  if (!validVersion(version)) throw new Error(`${id}: version is not MAJOR.MINOR.PATCH[-prerelease]`);

  const minApi = requireInteger(yappers, "min_api", `${id}: [yappers].min_api`);
  if (minApi < 1 || minApi > MAX_API) {
    throw new Error(`${id}: [yappers].min_api must be from 1 to ${MAX_API}`);
  }
  requireBoolean(yappers, "auto_update", `${id}: [yappers].auto_update`);

  const source = requireString(top, "source_code_url", `${id}: source_code_url`);
  if (source !== REPO_URL) {
    throw new Error(`${id}: source_code_url must be ${REPO_URL}`);
  }
  const updateUrl = requireString(yappers, "update_url", `${id}: [yappers].update_url`);
  const expectedUpdateUrl = `${UPDATES_LATEST}/${id}.update.json`;
  if (updateUrl !== expectedUpdateUrl) {
    throw new Error(`${id}: [yappers].update_url must be ${expectedUpdateUrl}`);
  }

  return { manifest, version, minApi };
}

/**
 * Build the unsigned update object. `published` is injected so tests do not
 * depend on the clock; the CLI uses the maintainer's local date.
 */
export function buildUpdateDocument(root, id, { published = today() } = {}) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(published)) {
    throw new Error(`published must be YYYY-MM-DD, got ${published}`);
  }
  const parsed = new Date(`${published}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== published) {
    throw new Error(`published is not a real date: ${published}`);
  }

  const { version, minApi } = readYappRelease(root, id);
  const directory = join(root, "yapps", id);
  const xdc = buildXdc(directory);
  if (xdc.length < 1 || xdc.length > MAX_APP_BYTES) {
    throw new Error(`${id}: the .xdc is ${xdc.length} bytes; the host limit is ${MAX_APP_BYTES}`);
  }

  const url = `${REPO_URL}/releases/download/${id}-v${version}/${id}.xdc`;
  if (!validReleaseUrl(url)) throw new Error(`${id}: the release URL would not pass the host: ${url}`);

  const changelog = readChangelog(root, id, version);
  return {
    document: {
      id,
      version,
      min_api: minApi,
      url,
      sha256: sha256Hex(xdc),
      size: xdc.length,
      changelog,
      published,
    },
    xdc,
  };
}

/**
 * Write dist/<id>.xdc and dist/<id>.update.json. With `signKey`, add the raw
 * Ed25519 signature (128 lowercase hex) over the canonical JSON of the
 * document without its `signature` field.
 */
export function prepareRelease(root, id, {
  distDir = join(root, "dist"),
  signKey = null,
  published = today(),
} = {}) {
  const built = buildUpdateDocument(root, id, { published });
  const unsigned = built.document;
  const { xdc } = built;

  mkdirSync(distDir, { recursive: true });
  const xdcPath = join(distDir, `${id}.xdc`);
  writeFileSync(xdcPath, xdc);

  const written = readFileSync(xdcPath);
  const sha256 = sha256Hex(written);
  if (sha256 !== unsigned.sha256 || written.length !== unsigned.size) {
    throw new Error(`${id}: the written .xdc does not match its hash`);
  }

  const updatePath = join(distDir, `${id}.update.json`);
  rmSync(updatePath, { force: true });

  let document = unsigned;
  if (signKey) {
    const privateKey = readPrivateKey(signKey);
    const signature = signBytes(privateKey, Buffer.from(canonicalJson(unsigned), "utf8"));
    document = { ...unsigned, signature: signature.toString("hex") };
  }

  writeFileSync(updatePath, `${JSON.stringify(document, null, 2)}\n`);
  return { xdcPath, updatePath, update: document, sha256 };
}

function parseArgs(argv) {
  const args = { id: null, sign: null, published: today(), help: false };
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
    } else if (flag === "--published") {
      args.published = value();
    } else if (flag === "--help" || flag === "-h") {
      args.help = true;
    } else if (!args.id && !arg.startsWith("-")) {
      args.id = arg;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return args;
}

function main(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stderr.write("usage: node tools/release-prepare.mjs <id> [--sign <private-key>] [--published YYYY-MM-DD]\n");
    return;
  }
  if (!args.id) throw new Error("a Yapp id is required");
  const root = REPO_ROOT;
  const result = prepareRelease(root, args.id, {
    signKey: args.sign ? resolve(args.sign) : null,
    published: args.published,
  });
  process.stdout.write(`${result.xdcPath}\n${result.updatePath}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n`);
    process.exit(1);
  }
}
