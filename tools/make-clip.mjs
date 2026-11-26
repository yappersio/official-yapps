#!/usr/bin/env node
// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Writes watch-together's bundled clip, `yapps/watch-together/clip.wav`: ten
// seconds of 8 kHz mono 8-bit tones, a rising note each second and a click on
// every half second, so two devices playing it side by side can be heard to
// be in step. Generated here, so it is ours and MIT like the rest.
//
//   node tools/make-clip.mjs

import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RATE = 8_000;
const SECONDS = 10;
const NOTES = [262, 294, 330, 349, 392, 440, 494, 523, 587, 659];

export function clipBytes() {
  const samples = RATE * SECONDS;
  const data = Buffer.alloc(samples);
  for (let index = 0; index < samples; index += 1) {
    const t = index / RATE;
    const second = Math.floor(t);
    const within = t - second;
    const envelope = Math.max(0, 1 - within * 1.6);
    let value = 0.45 * envelope * Math.sin(2 * Math.PI * NOTES[second] * t);
    const half = (t * 2) % 1;
    if (half < 0.004) value += 0.4;
    data[index] = Math.max(0, Math.min(255, Math.round(128 + 127 * value)));
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + samples, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(samples, 40);
  return Buffer.concat([header, data]);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const here = dirname(fileURLToPath(import.meta.url));
  writeFileSync(join(here, "..", "yapps", "watch-together", "clip.wav"), clipBytes());
}
