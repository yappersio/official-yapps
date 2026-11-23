#!/usr/bin/env node
// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Generate one Ed25519 catalog signing key. The private key is written only to
// the path the maintainer gives; stdout carries only public information:
//
//   <64 lowercase hex public key>
//   <64 lowercase hex fingerprint>
//
// The first line is the value for `PUBLIC_KEY_HEX` in the app's key.rs. The
// second is key.rs::fingerprint, the SHA-256 of the raw public key bytes.

import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { fingerprintPublicKey, publicKeyHexFromPrivateKey } from "./lib.mjs";

function parseArgs(argv) {
  const args = { out: null, label: null, help: false };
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
    if (flag === "--out") {
      args.out = value();
    } else if (flag === "--label") {
      args.label = value();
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
    process.stderr.write("usage: node tools/keygen.mjs --out <private-key.pem> [--label main|backup]\n");
    return;
  }
  if (!args.out) throw new Error("--out <private-key.pem> is required");
  if (args.label !== null && args.label !== "main" && args.label !== "backup") {
    throw new Error("--label must be main or backup");
  }

  const out = resolve(args.out);
  if (existsSync(out)) throw new Error(`${out} already exists; refusing to overwrite a private key`);

  const { privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, pem, { mode: 0o600, flag: "wx" });

  const publicKey = publicKeyHexFromPrivateKey(privateKey);
  process.stdout.write(`${publicKey}\n${fingerprintPublicKey(publicKey)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n`);
    process.exit(1);
  }
}
