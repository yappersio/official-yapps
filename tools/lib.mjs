// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Shared, dependency-free helpers for the Yapp release tools: a small manifest
// reader, the changelog reader, canonical JSON and Ed25519 signing.

import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_URL = "https://github.com/yappersio/yappers-official-yapps";
export const RELEASES_URL = `${REPO_URL}/releases`;

/** The catalog, its icons and its bundles are all served from here (see docs/signing.md). */
export const OFFICIAL_BUNDLE_BASE = "https://yappers.io/yapps";

/** Where the app downloads a bundle: beside the catalog on yappers.io (`dist/<id>.xdc`). */
export function bundleUrlFor(id, { bundleBase = OFFICIAL_BUNDLE_BASE } = {}) {
  return `${bundleBase.replace(/\/+$/, "")}/${id}.xdc`;
}
export const UPDATES_LATEST = `${RELEASES_URL}/latest/download`;
export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/** True when `id` is a directory name we are willing to read and put in a URL. */
export function validYappId(id) {
  return typeof id === "string"
    && /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/.test(id);
}

export function yappsRoot(root = REPO_ROOT) {
  return join(root, "yapps");
}

/** Every directory under `yapps/` that has a `manifest.toml`, sorted by id. */
export function listYapps(root = REPO_ROOT) {
  const directory = yappsRoot(root);
  return readdirSync(directory)
    .filter((name) => {
      if (!validYappId(name)) return false;
      const path = join(directory, name, "manifest.toml");
      try {
        return statSync(path).isFile();
      } catch {
        return false;
      }
    })
    .sort();
}

/**
 * Parse the TOML subset a Yapp manifest uses: dotted tables, array tables
 * (`[[yappers.setup]]`), strings, ints, booleans, one-line arrays and one-line
 * inline tables of those values. It is deliberately small; the manifest is a
 * flat document plus `[yappers]`, its setup fields and `[yappers.l10n.<language>]`.
 */
export function parseManifest(text) {
  const result = {};
  let tablePath = ["top"];
  let current = null;
  const declaredTables = new Set();

  for (const [number, rawLine] of text.replace(/^\uFEFF/, "").split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;

    if (line.startsWith("[[")) {
      const match = /^\[\[([A-Za-z0-9_.-]+)\]\](?:\s*#.*)?$/.exec(line);
      const path = match ? match[1].split(".") : [];
      if (!match || path.some((part) => part === "")) {
        throw new Error(`line ${number + 1}: malformed array table header`);
      }
      const parent = tableAt(result, path.slice(0, -1), number + 1);
      const key = path[path.length - 1];
      if (parent[key] === undefined) parent[key] = [];
      if (!Array.isArray(parent[key])) {
        throw new Error(`line ${number + 1}: ${path.join(".")} is not an array of tables`);
      }
      current = {};
      parent[key].push(current);
      tablePath = path;
      continue;
    }
    if (line.startsWith("[")) {
      current = null;
      const match = /^\[([A-Za-z0-9_.-]+)\](?:\s*#.*)?$/.exec(line);
      if (!match) throw new Error(`line ${number + 1}: malformed table header`);
      tablePath = match[1].split(".");
      if (tablePath.some((part) => part === "")) {
        throw new Error(`line ${number + 1}: malformed table header`);
      }
      const name = tablePath.join(".");
      if (declaredTables.has(name)) throw new Error(`line ${number + 1}: duplicate table ${name}`);
      declaredTables.add(name);
      tableAt(result, tablePath, number + 1);
      continue;
    }

    const equals = line.indexOf("=");
    if (equals <= 0) throw new Error(`line ${number + 1}: expected key = value`);
    const key = line.slice(0, equals).trim();
    const rest = line.slice(equals + 1).trim();
    if (!/^[A-Za-z0-9_-]+$/.test(key)) throw new Error(`line ${number + 1}: malformed key`);
    const target = current ?? tableAt(result, tablePath, number + 1);
    if (Object.hasOwn(target, key)) {
      throw new Error(`line ${number + 1}: duplicate key ${tablePath.join(".")}.${key}`);
    }
    const { value, end } = parseTomlValue(rest, number + 1);
    if (!/^\s*(?:#.*)?$/.test(rest.slice(end))) {
      throw new Error(`line ${number + 1}: unexpected text after the value`);
    }
    target[key] = value;
  }

  return result;
}

function tableAt(root, path, line) {
  let current = root;
  for (const part of path) {
    const next = current[part];
    if (next === undefined) {
      current[part] = {};
    } else if (next === null || typeof next !== "object" || Array.isArray(next)) {
      throw new Error(`line ${line}: ${path.join(".")} is not a table`);
    }
    current = current[part];
  }
  return current;
}

function parseTomlValue(text, line) {
  if (text.startsWith("[")) {
    return parseTomlArray(text, line);
  }
  if (text.startsWith("{")) {
    return parseTomlInlineTable(text, line);
  }
  if (text.startsWith('"')) {
    let index = 1;
    let escaped = false;
    for (; index < text.length; index += 1) {
      const character = text[index];
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === '"') {
        break;
      }
    }
    if (index >= text.length) throw new Error(`line ${line}: unterminated string`);
    let value;
    try {
      value = JSON.parse(text.slice(0, index + 1));
    } catch {
      throw new Error(`line ${line}: unsupported string escape`);
    }
    return { value, end: index + 1 };
  }
  if (text.startsWith("'")) {
    const close = text.indexOf("'", 1);
    if (close < 0) throw new Error(`line ${line}: unterminated literal string`);
    return { value: text.slice(1, close), end: close + 1 };
  }
  const match = /^(true|false|-?\d+)/.exec(text);
  if (!match) throw new Error(`line ${line}: unsupported value`);
  return {
    value: match[1] === "true" ? true : match[1] === "false" ? false : Number(match[1]),
    end: match[0].length,
  };
}

function parseTomlArray(text, line) {
  const values = [];
  let index = 1;
  let expectValue = true;
  while (index < text.length) {
    while (index < text.length && /\s/.test(text[index])) index += 1;
    if (text[index] === "]") {
      return { value: values, end: index + 1 };
    }
    if (!expectValue) throw new Error(`line ${line}: expected a comma in an array`);
    const parsed = parseTomlValue(text.slice(index), line);
    values.push(parsed.value);
    index += parsed.end;
    while (index < text.length && /\s/.test(text[index])) index += 1;
    if (text[index] === ",") {
      index += 1;
      expectValue = true;
      continue;
    }
    if (text[index] === "]") {
      return { value: values, end: index + 1 };
    }
    throw new Error(`line ${line}: expected a comma or ] in an array`);
  }
  throw new Error(`line ${line}: unterminated array`);
}

function parseTomlInlineTable(text, line) {
  const table = {};
  let index = 1;
  let expectKey = true;
  while (index < text.length) {
    while (index < text.length && /\s/.test(text[index])) index += 1;
    if (text[index] === "}" && (Object.keys(table).length === 0 || !expectKey)) {
      return { value: table, end: index + 1 };
    }
    if (!expectKey) throw new Error(`line ${line}: expected a comma in an inline table`);
    const key = /^[A-Za-z0-9_-]+/.exec(text.slice(index));
    if (!key) throw new Error(`line ${line}: malformed inline table key`);
    index += key[0].length;
    while (index < text.length && /\s/.test(text[index])) index += 1;
    if (text[index] !== "=") throw new Error(`line ${line}: expected = in an inline table`);
    index += 1;
    while (index < text.length && /\s/.test(text[index])) index += 1;
    if (Object.hasOwn(table, key[0])) throw new Error(`line ${line}: duplicate key ${key[0]}`);
    const parsed = parseTomlValue(text.slice(index), line);
    table[key[0]] = parsed.value;
    index += parsed.end;
    while (index < text.length && /\s/.test(text[index])) index += 1;
    if (text[index] === ",") {
      index += 1;
      expectKey = true;
      continue;
    }
    expectKey = false;
  }
  throw new Error(`line ${line}: unterminated inline table`);
}

/** Read and parse one `yapps/<id>/manifest.toml`. */
export function readManifest(root, id) {
  if (!validYappId(id)) throw new Error(`invalid Yapp id: ${id}`);
  const path = join(yappsRoot(root), id, "manifest.toml");
  const manifest = parseManifest(readFileSync(path, "utf8"));
  return manifest;
}

export function requireString(object, key, label) {
  const value = object?.[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
}

export function requireInteger(object, key, label) {
  const value = object?.[key];
  if (!Number.isInteger(value)) throw new Error(`${label} must be an integer`);
  return value;
}

export function requireBoolean(object, key, label) {
  const value = object?.[key];
  if (typeof value !== "boolean") throw new Error(`${label} must be true or false`);
  return value;
}

export function requireStringArray(object, key, label) {
  const value = object?.[key];
  if (!Array.isArray(value) || value.length === 0
    || value.some((item) => typeof item !== "string" || item.length === 0)) {
    throw new Error(`${label} must be a non-empty array of strings`);
  }
  return value;
}

/**
 * The changelog section for one version. English is required; other
 * `### <language>` sections are optional and appear in the update document:
 *
 *   ## 1.0.0
 *   ### en
 *   ...
 *   ### tr
 *   ...
 */
export function readChangelog(root, id, version) {
  const path = join(yappsRoot(root), id, "CHANGELOG.md");
  const lines = readFileSync(path, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^##\\s+${escapeRegExp(version)}\\s*$`).test(line));
  if (start < 0) throw new Error(`${id}: CHANGELOG.md has no section for ${version}`);

  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^##\s+/.test(lines[index])) {
      end = index;
      break;
    }
  }

  const sections = new Map();
  let language = null;
  for (const line of lines.slice(start + 1, end)) {
    const heading = /^###\s+([A-Za-z0-9_-]+)\s*$/.exec(line);
    if (heading) {
      language = heading[1].toLowerCase();
      if (sections.has(language)) {
        throw new Error(`${id}: ${version} repeats the ${language} changelog section`);
      }
      sections.set(language, []);
      continue;
    }
    if (language !== null) sections.get(language).push(line);
  }

  const text = {};
  for (const [code, body] of sections) {
    const value = body.join("\n").trim();
    if (value === "") throw new Error(`${id}: ${version} has an empty ${code} changelog section`);
    text[code] = value;
  }
  if (typeof text.en !== "string") {
    throw new Error(`${id}: ${version} is missing its en changelog section`);
  }
  const others = Object.fromEntries(Object.entries(text).filter(([code]) => code !== "en"));
  return { en: text.en, ...others };
}

export function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** JSON with every object key sorted, no whitespace: the bytes an update signature covers. */
export function canonicalJson(value) {
  return JSON.stringify(sortValue(value));
}

function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const sorted = {};
    for (const key of Object.keys(value).sort()) sorted[key] = sortValue(value[key]);
    return sorted;
  }
  return value;
}

function ed25519(key, path) {
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error(`${path} is not an Ed25519 private key`);
  }
  return key;
}

/** Read a PKCS#8 PEM key, a PKCS#8 DER key or a raw 32-byte Ed25519 seed. */
export function readPrivateKey(path) {
  const bytes = readFileSync(resolve(path));
  const text = bytes.toString("utf8");
  if (text.includes("-----BEGIN")) {
    try {
      return ed25519(createPrivateKey(text), path);
    } catch (error) {
      throw new Error(`cannot read an Ed25519 private key from ${path}: ${error.message}`);
    }
  }
  try {
    return ed25519(createPrivateKey({ key: bytes, format: "der", type: "pkcs8" }), path);
  } catch (error) {
    if (bytes.length === 32) {
      return ed25519(createPrivateKey({
        key: Buffer.concat([ED25519_PKCS8_PREFIX, bytes]),
        format: "der",
        type: "pkcs8",
      }), path);
    }
    throw new Error(`cannot read an Ed25519 private key from ${path}: ${error.message}`);
  }
}

export function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The 32-byte Ed25519 public key as 64 lowercase hex: `key.rs::PUBLIC_KEY_HEX`. */
export function publicKeyHexFromPrivateKey(privateKey) {
  const key = createPublicKey(privateKey);
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error("the signing key is not Ed25519");
  }
  const spki = key.export({ type: "spki", format: "der" });
  return spki.subarray(spki.length - 32).toString("hex");
}

/** `key.rs::fingerprint`: SHA-256 of the raw public key bytes, lowercase hex. */
export function fingerprintPublicKey(publicKeyHex) {
  if (!/^[0-9a-f]{64}$/.test(publicKeyHex)) {
    throw new Error("an Ed25519 public key is 64 lowercase hex characters");
  }
  return sha256Hex(Buffer.from(publicKeyHex, "hex"));
}

export function publicKeyFromHex(publicKeyHex) {
  if (!/^[0-9a-f]{64}$/.test(publicKeyHex)) {
    throw new Error("an Ed25519 public key is 64 lowercase hex characters");
  }
  return createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyHex, "hex")]),
    format: "der",
    type: "spki",
  });
}

/**
 * The planned two-key verifier: accept the signature under either pinned key.
 * Returns the matching public key hex, or null.
 */
export function verifyWithAnyKey(bytes, signature, publicKeyHexes) {
  let value = signature;
  if (typeof value === "string") {
    const text = value.replace(/[\r\n]+$/, "");
    if (!/^[0-9a-f]{128}$/.test(text)) {
      throw new Error("catalog.sig must be 128 lowercase hex characters");
    }
    value = Buffer.from(text, "hex");
  }
  if (!Buffer.isBuffer(value) || value.length !== 64) {
    throw new Error("a catalog signature must be 64 raw bytes");
  }
  for (const publicKeyHex of publicKeyHexes) {
    if (verifyBytes(publicKeyFromHex(publicKeyHex), bytes, value)) return publicKeyHex;
  }
  return null;
}

export function signBytes(privateKey, bytes) {
  return sign(null, bytes, privateKey);
}

export function verifyBytes(publicKey, bytes, signature) {
  return verify(null, bytes, publicKey, signature);
}

/** `catalog.sig` is 128 lowercase hex characters plus a newline. */
export function signatureHex(signature) {
  return `${signature.toString("hex")}\n`;
}
