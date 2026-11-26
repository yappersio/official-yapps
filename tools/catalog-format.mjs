// MIT License. Copyright (c) 2026 Yappers contributors.
//
// The signed catalog format, mirrored from the final Yappers 0.0.2 verifier in
// `apps/desktop/src-tauri/src/webxdc_catalog/format.rs` in integrate-b17.
// Unknown top-level fields and unknown app fields are ignored; one invalid app
// is skipped instead of failing the file.

export const MAX_CATALOG_BYTES = 256 * 1024;
export const MAX_SIGNATURE_BYTES = 512;
export const MAX_CATALOG_APPS = 500;
export const MAX_APP_BYTES = 10 * 1024 * 1024;
export const MAX_API = 1_000;
export const MAX_LANGUAGES = 16;

const MAX_ID_BYTES = 64;
const MAX_NAME_CHARS = 80;
const MAX_NAME_BYTES = 240;
const MAX_DESCRIPTION_CHARS = 500;
const MAX_DESCRIPTION_BYTES = 2_000;
const MAX_VERSION_BYTES = 32;
const MAX_URL_BYTES = 2_048;
const MAX_LICENCE_BYTES = 64;

// format.rs `ASSET_HOSTS` and `YAPPERS_APP_PREFIX`: every icon and bundle a
// catalog names is on yappers.io below /yapps/, the one host the app's
// privacy notice names (no third party sees which Yapp a person downloads).
export const OFFICIAL_ICON_HOST = "yappers.io";
export const ICON_HOSTS = new Set([OFFICIAL_ICON_HOST]);
export const YAPPERS_APP_PREFIX = "/yapps/";

/**
 * The signed catalog's `generation` (format.rs `verify_catalog`): a required
 * whole number. The app keeps the highest it accepted per account and refuses
 * an older catalog, so every signing must raise it. The host reads it as a
 * u64; JavaScript keeps it exact up to 2^53 - 1.
 */
export const MIN_GENERATION = 1;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/;

export function validId(id) {
  return typeof id === "string"
    && id.length >= 1
    && Buffer.byteLength(id, "utf8") <= MAX_ID_BYTES
    && /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/.test(id);
}

export function boundedText(value, maxChars, maxBytes) {
  return typeof value === "string"
    && value.length > 0
    && [...value].length <= maxChars
    && Buffer.byteLength(value, "utf8") <= maxBytes
    && !CONTROL_CHARACTERS.test(value);
}

/** format.rs:296-303: 2-35 ASCII bytes, first alphabetic, then alnum or `-`. */
export function validLanguage(value) {
  return typeof value === "string"
    && Buffer.byteLength(value, "utf8") >= 2
    && Buffer.byteLength(value, "utf8") <= 35
    && /^[A-Za-z][A-Za-z0-9-]+$/.test(value);
}

/**
 * Keep `en` and as many other valid-tag languages as the 16-language cap
 * allows. Bad tags and extra languages are dropped; a non-string value means
 * the app itself did not parse and is rejected by the caller.
 */
export function sanitizeLocalized(value) {
  if (!isPlainObject(value)) return null;
  if (Object.values(value).some((text) => typeof text !== "string")) return null;

  const kept = {};
  if (Object.hasOwn(value, "en")) kept.en = value.en;
  for (const [language, text] of Object.entries(value).sort(([left], [right]) => (
    left < right ? -1 : left > right ? 1 : 0
  ))) {
    if (language === "en") continue;
    if (Object.keys(kept).length >= MAX_LANGUAGES) break;
    if (validLanguage(language)) kept[language] = text;
  }
  return kept;
}

/** format.rs:285-294: one language map, `en` required, every kept text bounded. */
export function validLocalized(value, maxChars, maxBytes) {
  const languages = Object.keys(value);
  return languages.length >= 1
    && languages.length <= MAX_LANGUAGES
    && Object.hasOwn(value, "en")
    && boundedText(value.en, maxChars, maxBytes)
    && languages.every((language) => (
      validLanguage(language) && boundedText(value[language], maxChars, maxBytes)
    ));
}

export function validVersion(value) {
  if (typeof value !== "string"
    || Buffer.byteLength(value, "utf8") > MAX_VERSION_BYTES
    || CONTROL_CHARACTERS.test(value)) {
    return false;
  }
  const dash = value.indexOf("-");
  const core = dash < 0 ? value : value.slice(0, dash);
  if (dash >= 0) {
    const preRelease = value.slice(dash + 1);
    if (preRelease.length === 0
      || Buffer.byteLength(preRelease, "utf8") > 16
      || !/^[A-Za-z0-9.-]+$/.test(preRelease)) {
      return false;
    }
  }
  const parts = core.split(".");
  return parts.length === 3
    && parts.every((part) => /^[0-9]{1,5}$/.test(part));
}

export function validSha256(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export function validLicence(value) {
  return typeof value === "string"
    && value.length > 0
    && Buffer.byteLength(value, "utf8") <= MAX_LICENCE_BYTES
    && /^[\x20-\x7e]+$/.test(value);
}

function parseHttps(value) {
  if (typeof value !== "string"
    || value.length === 0
    || Buffer.byteLength(value, "utf8") > MAX_URL_BYTES
    || CONTROL_CHARACTERS.test(value)) {
    return null;
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:"
    || url.username !== ""
    || url.password !== ""
    || url.hostname === ""
    || (url.port !== "" && url.port !== "443")) {
    return null;
  }
  return url;
}

/** format.rs `yappers_path`: below /yapps/, and more than the prefix itself. */
function yappersPath(url) {
  return url.pathname.startsWith(YAPPERS_APP_PREFIX) && url.pathname.length > YAPPERS_APP_PREFIX.length;
}

export function validIconUrl(value, hosts = ICON_HOSTS) {
  const url = parseHttps(value);
  return Boolean(url) && url.hash === "" && hosts.has(url.hostname) && yappersPath(url);
}

export function validSourceUrl(value) {
  return Boolean(parseHttps(value));
}

/** format.rs `is_release_asset`: a bundle only from yappers.io below /yapps/. */
export function validReleaseUrl(value) {
  const url = parseHttps(value);
  return Boolean(url) && url.hash === "" && url.hostname === OFFICIAL_ICON_HOST && yappersPath(url);
}

/** A generation the host accepts: a whole number of at least 1, exact in JavaScript. */
export function validGeneration(value) {
  return Number.isSafeInteger(value) && value >= MIN_GENERATION;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Throw on an app the host's `validate_app` (format.rs:208-243) would skip.
 * Unknown app fields are allowed; localized maps are sanitized first, so bad
 * tags and languages beyond the cap disappear while `en` remains required.
 */
export function validateCatalogApp(app, { iconHosts = ICON_HOSTS } = {}) {
  if (!isPlainObject(app)) throw new Error("app must be an object");
  const name = sanitizeLocalized(app.name);
  const description = sanitizeLocalized(app.description);
  if (!name || !validLocalized(name, MAX_NAME_CHARS, MAX_NAME_BYTES)) {
    throw new Error(`${String(app.id)}: name must be a language map with a bounded en`);
  }
  if (!description
    || !validLocalized(description, MAX_DESCRIPTION_CHARS, MAX_DESCRIPTION_BYTES)) {
    throw new Error(`${String(app.id)}: description must be a language map with a bounded en`);
  }
  if (!validId(app.id)) throw new Error(`invalid app id: ${JSON.stringify(app.id)}`);
  if (!validIconUrl(app.icon, iconHosts)) {
    throw new Error(`${app.id}: icon is not an allowed https icon URL`);
  }
  if (!validReleaseUrl(app.url)) {
    throw new Error(`${app.id}: url is not a GitHub release asset URL`);
  }
  if (!validVersion(app.version)) {
    throw new Error(`${app.id}: version is not MAJOR.MINOR.PATCH[-prerelease]`);
  }
  if (!validSha256(app.sha256)) throw new Error(`${app.id}: sha256 must be 64 lowercase hex characters`);
  if (!Number.isInteger(app.size) || app.size < 1 || app.size > MAX_APP_BYTES) {
    throw new Error(`${app.id}: size must be an integer from 1 to ${MAX_APP_BYTES}`);
  }
  if (!validLicence(app.licence)) throw new Error(`${app.id}: licence must be printable ASCII up to 64 bytes`);
  if (!validSourceUrl(app.source)) throw new Error(`${app.id}: source must be an https URL`);
  if (!Number.isInteger(app.minApi) || app.minApi < 1 || app.minApi > MAX_API) {
    throw new Error(`${app.id}: minApi must be an integer from 1 to ${MAX_API}`);
  }
  return app;
}

/**
 * The host's kept app: sanitize the language maps, drop unknown fields and
 * validate. Returns null when serde or `validate_app` would skip this app.
 */
export function normalizeCatalogApp(app, options) {
  if (!isPlainObject(app)) return null;
  const name = sanitizeLocalized(app.name);
  const description = sanitizeLocalized(app.description);
  if (!name || !description) return null;
  const candidate = {
    id: app.id,
    name,
    description,
    icon: app.icon,
    version: app.version,
    url: app.url,
    sha256: app.sha256,
    size: app.size,
    licence: app.licence,
    source: app.source,
    minApi: app.minApi,
  };
  try {
    validateCatalogApp(candidate, options);
  } catch {
    return null;
  }
  return candidate;
}

/**
 * Mirror `verify_catalog` after the signature: require the `{ "apps": [] }`
 * object, cap the array, then keep every valid app and the first of duplicate
 * ids. Unknown top-level fields are ignored.
 */
export function verifyCatalogFile(file, options = {}) {
  if (!isPlainObject(file) || !Array.isArray(file.apps)) {
    throw new Error("the catalog must be an object with an apps array");
  }
  // format.rs: the generation is required, and one below the highest this
  // account accepted is refused whole (a replayed or downgraded catalog).
  if (!validGeneration(file.generation)) {
    throw new Error("the catalog must carry a whole-number generation");
  }
  if (file.generation < (options.minGeneration ?? 0)) {
    throw new Error("the catalog is older than one already accepted");
  }
  if (file.apps.length > MAX_CATALOG_APPS) {
    throw new Error(`the catalog may carry at most ${MAX_CATALOG_APPS} apps`);
  }
  const ids = new Set();
  const kept = [];
  for (const value of file.apps) {
    const app = normalizeCatalogApp(value, options);
    if (!app || ids.has(app.id)) continue;
    ids.add(app.id);
    kept.push(app);
  }
  return kept;
}

/** Build-time validation of the generated array; duplicates are a mistake. */
export function validateCatalogApps(apps, options) {
  if (!Array.isArray(apps)) throw new Error("the catalog apps must be an array");
  if (apps.length > MAX_CATALOG_APPS) {
    throw new Error(`the catalog may carry at most ${MAX_CATALOG_APPS} apps`);
  }
  const ids = new Set();
  for (const app of apps) {
    validateCatalogApp(app, options);
    if (ids.has(app.id)) throw new Error(`duplicate app id: ${app.id}`);
    ids.add(app.id);
  }
  return apps;
}

/** The exact bytes that are signed: `{ "generation": n, "apps": [...] }` plus one newline. */
export function serializeCatalog(apps, generation) {
  if (!validGeneration(generation)) {
    throw new Error(`the catalog generation must be a whole number of at least ${MIN_GENERATION}`);
  }
  const bytes = Buffer.from(`${JSON.stringify({ generation, apps }, null, 2)}\n`, "utf8");
  if (bytes.length > MAX_CATALOG_BYTES) {
    throw new Error(`the catalog is ${bytes.length} bytes; the host limit is ${MAX_CATALOG_BYTES}`);
  }
  return bytes;
}
