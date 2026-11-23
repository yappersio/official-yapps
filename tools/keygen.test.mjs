// MIT License. Copyright (c) 2026 Yappers contributors.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { readPrivateKey, signBytes, verifyWithAnyKey } from "./lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const keygen = join(here, "keygen.mjs");

function run(args) {
  return spawnSync(process.execPath, [keygen, ...args], { encoding: "utf8" });
}

function generated(directory, label) {
  const path = join(directory, "nested", `${label}-key.pem`);
  const result = run(["--out", path, "--label", label]);
  assert.equal(result.status, 0, result.stderr);
  const [publicKey, fingerprint, extra] = result.stdout.trim().split("\n");
  assert.match(publicKey, /^[0-9a-f]{64}$/);
  assert.match(fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(extra, undefined);
  assert.equal(result.stdout.includes("PRIVATE"), false);
  return { path, publicKey, fingerprint };
}

test("keygen writes one PKCS#8 key and prints only its public key and fingerprint", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-keygen-"));
  try {
    const main = generated(directory, "main");
    const backup = generated(directory, "backup");
    assert.notEqual(main.publicKey, backup.publicKey);
    assert.equal(existsSync(main.path), true);
    assert.equal(existsSync(backup.path), true);
    assert.match(readFileSync(main.path, "utf8"), /^-----BEGIN PRIVATE KEY-----/);
    assert.equal(
      main.fingerprint,
      createHash("sha256").update(Buffer.from(main.publicKey, "hex")).digest("hex"),
    );
    const sample = Buffer.from("catalog bytes");
    const signature = signBytes(readPrivateKey(main.path), sample);
    assert.equal(verifyWithAnyKey(sample, signature, [main.publicKey]), main.publicKey);
    if (process.platform !== "win32") {
      assert.equal(statSync(main.path).mode & 0o777, 0o600);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("keygen refuses to overwrite an existing private key", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-keygen-existing-"));
  try {
    const path = join(directory, "main-key.pem");
    assert.equal(run(["--out", path, "--label", "main"]).status, 0);
    const again = run(["--out", path, "--label", "backup"]);
    assert.notEqual(again.status, 0);
    assert.match(again.stderr, /refusing to overwrite/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("keygen rejects an unknown label and a missing output path", () => {
  const directory = mkdtempSync(join(tmpdir(), "yappers-keygen-invalid-"));
  try {
    const label = run(["--out", join(directory, "key.pem"), "--label", "third"]);
    assert.notEqual(label.status, 0);
    assert.match(label.stderr, /main or backup/);
    const missing = run(["--label", "main"]);
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /--out/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
