// MIT License. Copyright (c) 2026 Yappers contributors.
//
// The signed catalog format, mirrored field for field from the Yappers host
// verifier in `apps/desktop/src-tauri/src/webxdc_catalog/format.rs` in
// integrate-b17. The bounds and the URL rules below are deliberately strict:
// the host rejects the whole catalog on one bad entry.

export const MAX_CATALOG_BYTES = 256 * 1024;
export const MAX_SIGNATURE_BYTES = 512;
export const MAX_CATALOG_APPS = 500;
export const MAX_APP_BYTES = 10 * 1024 * 1024;
export const MAX_API = 1_000;

const MAX_ID_BYTES = 64;
const MAX_NAME_CHARS = 80;
const MAX_NAME_BYTES = 240;
const MAX_DESCRIPTION_CHARS = 500;
const MAX_DESCRIPTION_BYTES = 2_000;
const MAX_VERSION_BYTES = 32;
const MAX_URL_BYTES = 2_048;
const MAX_LICENCE_BYTES = 64;

// format.rs:33-38 allows these GitHub hosts. The official catalog is served
// from yappers.io, so the planned icon host is included too; see the README.
export const FORMAT_RS_ICON_HOSTS = new Set([
  "raw.githubusercontent.com",
  "github.com",
  "objects.githubusercontent.com",
]);
export const OFFICIAL_ICON_HOST = "yappers.io";
export const ICON_HOSTS = new Set([OFFICIAL_ICON_HOST, ...FORMAT_RS_ICON_HOSTS]);

const APP_HOSTS = new Set(["github.com", "objects.githubusercontent.com"]);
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

export function validIconUrl(value, hosts = ICON_HOSTS) {
  const url = parseHttps(value);
  return Boolean(url)
    && url.hash === ""
    && hosts.has(url.hostname)
    && url.pathname.length > 1;
}

export function validSourceUrl(value) {
  return Boolean(parseHttps(value));
}

export function validReleaseUrl(value) {
  const url = parseHttps(value);
  if (!url || url.hash !== "" || !APP_HOSTS.has(url.hostname)) return false;
  if (url.hostname === "objects.githubusercontent.com") {
    return url.pathname.length > 1;
  }
  const path = url.pathname.startsWith("/") ? url.pathname.slice(1) : url.pathname;
  const segments = path.split("/");
  return segments.length >= 6
    && segments[0] !== ""
    && segments[1] !== ""
    && segments[2] === "releases"
    && segments[3] === "download"
    && segments.slice(4).every((segment) => segment !== "");
}

function exactKeys(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    throw new Error(`${label} must have exactly these fields: ${keys.join(", ")}`);
  }
}

function localized(value, label, maxChars, maxBytes) {
  exactKeys(value, ["en", "tr"], label);
  if (!boundedText(value.en, maxChars, maxBytes)) {
    throw new Error(`${label}.en is empty, too long or contains a control character`);
  }
  if (!boundedText(value.tr, maxChars, maxBytes)) {
    throw new Error(`${label}.tr is empty, too long or contains a control character`);
  }
}

/** Throw on the first field the host's `validate_app` (format.rs:199-240) refuses. */
export function validateCatalogApp(app, { iconHosts = ICON_HOSTS } = {}) {
  exactKeys(app, [
    "id",
    "name",
    "description",
    "icon",
    "version",
    "url",
    "sha256",
    "size",
    "licence",
    "source",
    "minApi",
  ], "app");
  if (!validId(app.id)) throw new Error(`invalid app id: ${JSON.stringify(app.id)}`);
  localized(app.name, `${app.id}.name`, MAX_NAME_CHARS, MAX_NAME_BYTES);
  localized(app.description, `${app.id}.description`, MAX_DESCRIPTION_CHARS, MAX_DESCRIPTION_BYTES);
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

/** The array-level checks in format.rs:163-175. */
export function validateCatalogApps(apps, options) {
  if (!Array.isArray(apps)) throw new Error("the catalog must be a JSON array");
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

/** The exact bytes that are signed: pretty JSON plus one trailing newline. */
export function serializeCatalog(apps) {
  const bytes = Buffer.from(`${JSON.stringify(apps, null, 2)}\n`, "utf8");
  if (bytes.length > MAX_CATALOG_BYTES) {
    throw new Error(`the catalog is ${bytes.length} bytes; the host limit is ${MAX_CATALOG_BYTES}`);
  }
  return bytes;
}
