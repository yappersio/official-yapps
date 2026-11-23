// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildUpdateDocument,
  prepareRelease,
  sha256Hex,
} from "./release-prepare.mjs";
import { canonicalJson, REPO_ROOT, REPO_URL } from "./lib.mjs";

const published = "2026-11-24";

function keyPair(directory) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const path = join(directory, "throwaway-update-key.pem");
  writeFileSync(path, privateKey.export({ type: "pkcs8", format: "pem" }));
  return { path, publicKey };
}

test("the update document has the documented shape and a real hash", () => {
  const { document, xdc } = buildUpdateDocument(REPO_ROOT, "checklist", { published });
  assert.deepEqual(Object.keys(document), [
    "id",
    "version",
    "min_api",
    "url",
    "sha256",
    "size",
    "changelog",
    "published",
  ]);
  assert.equal(document.id, "checklist");
  assert.equal(document.version, "1.0.0");
  assert.equal(document.min_api, 1);
  assert.equal(
    document.url,
    `${REPO_URL}/releases/download/checklist-v1.0.0/checklist.xdc`,
  );
  assert.equal(document.sha256, sha256Hex(xdc));
  assert.equal(document.size, xdc.length);
  assert.match(document.sha256, /^[0-9a-f]{64}$/);
  assert.equal(document.published, published);
  assert.match(document.changelog.en, /shared checklist/i);
  assert.match(document.changelog.tr, /ortak bir yapılacaklar listesi/i);
  assert.equal("signature" in document, false);
});

test("release-prepare writes the .xdc and update document together", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-release-"));
  try {
    const result = prepareRelease(REPO_ROOT, "tictactoe", {
      distDir: directory,
      published,
    });
    assert.equal(existsSync(result.xdcPath), true);
    assert.equal(existsSync(result.updatePath), true);

    const xdc = readFileSync(result.xdcPath);
    const document = JSON.parse(readFileSync(result.updatePath, "utf8"));
    assert.equal(document.id, "tictactoe");
    assert.equal(document.version, "1.0.0");
    assert.equal(document.size, xdc.length);
    assert.equal(document.sha256, sha256Hex(xdc));
    assert.equal("signature" in document, false);
    assert.match(document.changelog.en, /two players/i);
    assert.match(document.changelog.tr, /iki oyuncu/i);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("--sign adds an Ed25519 signature over the canonical JSON without it", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-release-sign-"));
  try {
    const { path, publicKey } = keyPair(directory);
    const result = prepareRelease(REPO_ROOT, "checklist", {
      distDir: directory,
      signKey: path,
      published,
    });
    const document = JSON.parse(readFileSync(result.updatePath, "utf8"));
    assert.match(document.signature, /^[0-9a-f]{128}$/);

    const unsigned = { ...document };
    delete unsigned.signature;
    const signature = Buffer.from(document.signature, "hex");
    assert.equal(
      verify(null, Buffer.from(canonicalJson(unsigned), "utf8"), publicKey, signature),
      true,
    );

    unsigned.changelog.en = "tampered";
    assert.equal(
      verify(null, Buffer.from(canonicalJson(unsigned), "utf8"), publicKey, signature),
      false,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("an impossible date is refused", () => {
  assert.throws(
    () => buildUpdateDocument(REPO_ROOT, "checklist", { published: "2026-02-31" }),
    /not a real date/,
  );
  assert.throws(
    () => buildUpdateDocument(REPO_ROOT, "checklist", { published: "24.11.2026" }),
    /YYYY-MM-DD/,
  );
});

test("a PKCS#8 DER key can sign too", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-release-der-"));
  try {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const path = join(directory, "key.der");
    writeFileSync(path, privateKey.export({ type: "pkcs8", format: "der" }));

    const result = prepareRelease(REPO_ROOT, "checklist", {
      distDir: directory,
      signKey: path,
      published,
    });
    const document = JSON.parse(readFileSync(result.updatePath, "utf8"));
    const unsigned = { ...document };
    delete unsigned.signature;
    assert.equal(
      verify(
        null,
        Buffer.from(canonicalJson(unsigned), "utf8"),
        publicKey,
        Buffer.from(document.signature, "hex"),
      ),
      true,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a raw 32-byte Ed25519 seed can sign too", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-release-raw-"));
  try {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    // Ed25519 PKCS#8 DER is a fixed prefix followed by the 32-byte seed.
    const der = privateKey.export({ type: "pkcs8", format: "der" });
    const seed = der.subarray(der.length - 32);
    const path = join(directory, "raw-seed.key");
    writeFileSync(path, seed);

    const result = prepareRelease(REPO_ROOT, "checklist", {
      distDir: directory,
      signKey: path,
      published,
    });
    const document = JSON.parse(readFileSync(result.updatePath, "utf8"));
    const unsigned = { ...document };
    delete unsigned.signature;
    assert.equal(
      verify(
        null,
        Buffer.from(canonicalJson(unsigned), "utf8"),
        publicKey,
        Buffer.from(document.signature, "hex"),
      ),
      true,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
