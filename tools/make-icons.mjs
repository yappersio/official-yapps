#!/usr/bin/env node
// MIT License. Copyright (c) 2026 Yappers contributors.
//
// Draw the Yapp icons without an image dependency. Run it after changing
// a color or shape: node tools/make-icons.mjs

import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUTPUT = 256;
const SCALE = 2;
const SIZE = OUTPUT * SCALE;

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, body) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  const name = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, body])));
  return Buffer.concat([length, name, body, crc]);
}

function encodePng(width, height, pixels) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

class Canvas {
  constructor(size) {
    this.size = size;
    this.pixels = Buffer.alloc(size * size * 4);
  }

  blend(x, y, [r, g, b, a]) {
    if (x < 0 || y < 0 || x >= this.size || y >= this.size) return;
    const index = (y * this.size + x) * 4;
    const alpha = a / 255;
    this.pixels[index] = Math.round(r * alpha + this.pixels[index] * (1 - alpha));
    this.pixels[index + 1] = Math.round(g * alpha + this.pixels[index + 1] * (1 - alpha));
    this.pixels[index + 2] = Math.round(b * alpha + this.pixels[index + 2] * (1 - alpha));
    this.pixels[index + 3] = 255;
  }

  rect(x, y, width, height, color) {
    for (let py = Math.round(y); py < Math.round(y + height); py += 1) {
      for (let px = Math.round(x); px < Math.round(x + width); px += 1) {
        this.blend(px, py, color);
      }
    }
  }

  roundRect(x, y, width, height, radius, color) {
    const inside = (px, py) => {
      const nearestX = Math.max(x + radius, Math.min(px, x + width - radius));
      const nearestY = Math.max(y + radius, Math.min(py, y + height - radius));
      const dx = px - nearestX;
      const dy = py - nearestY;
      return dx * dx + dy * dy <= radius * radius;
    };
    for (let py = Math.floor(y); py < Math.ceil(y + height); py += 1) {
      for (let px = Math.floor(x); px < Math.ceil(x + width); px += 1) {
        if (inside(px + 0.5, py + 0.5)) this.blend(px, py, color);
      }
    }
  }

  circle(cx, cy, radius, thickness, color) {
    const outer = radius + thickness / 2;
    const inner = radius - thickness / 2;
    for (let py = Math.floor(cy - outer); py <= Math.ceil(cy + outer); py += 1) {
      for (let px = Math.floor(cx - outer); px <= Math.ceil(cx + outer); px += 1) {
        const distance = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
        if (distance <= outer && distance >= inner) this.blend(px, py, color);
      }
    }
  }

  line(x0, y0, x1, y1, thickness, color) {
    const half = thickness / 2;
    const minX = Math.floor(Math.min(x0, x1) - half);
    const maxX = Math.ceil(Math.max(x0, x1) + half);
    const minY = Math.floor(Math.min(y0, y1) - half);
    const maxY = Math.ceil(Math.max(y0, y1) + half);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const length = dx * dx + dy * dy;
    for (let py = minY; py <= maxY; py += 1) {
      for (let px = minX; px <= maxX; px += 1) {
        const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px + 0.5 - x0) * dx + (py + 0.5 - y0) * dy) / length));
        const distance = Math.hypot(px + 0.5 - (x0 + t * dx), py + 0.5 - (y0 + t * dy));
        if (distance <= half) this.blend(px, py, color);
      }
    }
  }
}

function downsample(canvas) {
  const output = Buffer.alloc(OUTPUT * OUTPUT * 4);
  for (let y = 0; y < OUTPUT; y += 1) {
    for (let x = 0; x < OUTPUT; x += 1) {
      const sums = [0, 0, 0, 0];
      for (let sy = 0; sy < SCALE; sy += 1) {
        for (let sx = 0; sx < SCALE; sx += 1) {
          const index = ((y * SCALE + sy) * SIZE + (x * SCALE + sx)) * 4;
          for (let channel = 0; channel < 4; channel += 1) {
            sums[channel] += canvas.pixels[index + channel];
          }
        }
      }
      const index = (y * OUTPUT + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        output[index + channel] = Math.round(sums[channel] / (SCALE * SCALE));
      }
    }
  }
  return output;
}

function checklistIcon() {
  const canvas = new Canvas(SIZE);
  const green = [31, 111, 74, 255];
  const white = [255, 255, 255, 255];
  canvas.roundRect(0, 0, SIZE, SIZE, 112, green);
  const rows = [140, 236, 332];
  for (let row = 0; row < rows.length; row += 1) {
    const y = rows[row];
    canvas.roundRect(104, y, 64, 64, 14, white);
    canvas.roundRect(112, y + 8, 48, 48, 9, green);
    if (row < 2) {
      canvas.line(122, y + 32, 134, y + 46, 10, white);
      canvas.line(134, y + 46, 152, y + 18, 10, white);
    }
    canvas.roundRect(200, y + 24, row === 2 ? 150 : 210, 16, 8, white);
  }
  return encodePng(OUTPUT, OUTPUT, downsample(canvas));
}

function ticTacToeIcon() {
  const canvas = new Canvas(SIZE);
  const blue = [31, 58, 111, 255];
  const white = [255, 255, 255, 255];
  const orange = [213, 106, 63, 255];
  const teal = [59, 156, 146, 255];
  canvas.roundRect(0, 0, SIZE, SIZE, 112, blue);
  const line = 12;
  canvas.rect(171 - line / 2, 56, line, 400, white);
  canvas.rect(341 - line / 2, 56, line, 400, white);
  canvas.rect(56, 171 - line / 2, 400, line, white);
  canvas.rect(56, 341 - line / 2, 400, line, white);
  canvas.line(94, 94, 158, 158, 18, orange);
  canvas.line(158, 94, 94, 158, 18, orange);
  canvas.circle(256, 256, 48, 18, teal);
  canvas.line(354, 354, 418, 418, 18, orange);
  canvas.line(418, 354, 354, 418, 18, orange);
  return encodePng(OUTPUT, OUTPUT, downsample(canvas));
}

function watchTogetherIcon() {
  const canvas = new Canvas(SIZE);
  const purple = [106, 42, 143, 255];
  const white = [255, 255, 255, 255];
  const dark = [40, 14, 58, 255];
  canvas.roundRect(0, 0, SIZE, SIZE, 112, purple);
  canvas.roundRect(76, 118, 360, 240, 28, white);
  canvas.roundRect(96, 138, 320, 200, 16, dark);
  // A play triangle, filled row by row.
  for (let y = 178; y <= 298; y += 1) {
    const reach = 60 - Math.abs(y - 238);
    canvas.rect(222, y, Math.max(0, Math.round(reach * 1.6)), 1, white);
  }
  canvas.roundRect(176, 378, 160, 18, 9, white);
  canvas.roundRect(216, 358, 80, 24, 6, white);
  return encodePng(OUTPUT, OUTPUT, downsample(canvas));
}

function pollIcon() {
  const canvas = new Canvas(SIZE);
  const teal = [31, 111, 116, 255];
  const white = [255, 255, 255, 255];
  const mint = [126, 214, 203, 255];
  canvas.roundRect(0, 0, SIZE, SIZE, 112, teal);
  const bars = [
    [112, 286, 56, 128],
    [208, 226, 56, 188],
    [304, 166, 56, 248],
  ];
  for (const [x, y, width, height] of bars) {
    canvas.roundRect(x, y, width, height, 18, white);
  }
  canvas.line(128, 360, 360, 360, 10, mint);
  return encodePng(OUTPUT, OUTPUT, downsample(canvas));
}

function boncukIcon() {
  const canvas = new Canvas(SIZE);
  const brown = [108, 58, 28, 255];
  const cream = [255, 246, 232, 255];
  const gold = [232, 176, 92, 255];
  canvas.roundRect(0, 0, SIZE, SIZE, 112, brown);
  for (const [x, y, color] of [
    [126, 140, cream],
    [256, 108, gold],
    [386, 140, cream],
    [176, 272, gold],
    [326, 272, cream],
  ]) {
    canvas.circle(x, y, 44, 36, color);
  }
  canvas.circle(256, 390, 30, 26, cream);
  return encodePng(OUTPUT, OUTPUT, downsample(canvas));
}

function xoxArenaIcon() {
  const canvas = new Canvas(SIZE);
  const navy = [24, 34, 64, 255];
  const white = [255, 255, 255, 255];
  const orange = [232, 134, 74, 255];
  const mint = [108, 219, 198, 255];
  canvas.roundRect(0, 0, SIZE, SIZE, 112, navy);
  const line = 10;
  canvas.rect(171 - line / 2, 72, line, 368, white);
  canvas.rect(341 - line / 2, 72, line, 368, white);
  canvas.rect(72, 171 - line / 2, 368, line, white);
  canvas.rect(72, 341 - line / 2, 368, line, white);
  canvas.line(100, 100, 150, 150, 16, orange);
  canvas.line(150, 100, 100, 150, 16, orange);
  canvas.circle(256, 256, 34, 16, mint);
  canvas.line(364, 364, 412, 412, 16, orange);
  canvas.line(412, 364, 364, 412, 16, orange);
  return encodePng(OUTPUT, OUTPUT, downsample(canvas));
}

function chessIcon() {
  const canvas = new Canvas(SIZE);
  const walnut = [70, 48, 32, 255];
  const light = [238, 230, 211, 255];
  const dark = [138, 111, 82, 255];
  const white = [255, 255, 255, 255];
  const ink = [27, 27, 27, 255];
  canvas.roundRect(0, 0, SIZE, SIZE, 112, walnut);
  // A 4x4 corner of a board.
  const tile = 96;
  const origin = 64;
  for (let row = 0; row < 4; row += 1) {
    for (let column = 0; column < 4; column += 1) {
      canvas.rect(origin + column * tile, origin + row * tile, tile, tile, (row + column) % 2 === 0 ? light : dark);
    }
  }
  // A pawn: outlined in ink, filled in white.
  const pawn = (grow, color) => {
    canvas.circle(256, 168, (40 + grow) / 2, 40 + grow, color);
    canvas.roundRect(206 - grow, 214 - grow, 100 + grow * 2, 26 + grow * 2, 12, color);
    for (let y = 236; y <= 372; y += 1) {
      const half = 30 + ((y - 236) / 136) * 50 + grow;
      canvas.rect(256 - half, y, half * 2, 1, color);
    }
    canvas.roundRect(160 - grow, 364 - grow, 192 + grow * 2, 44 + grow * 2, 14, color);
  };
  pawn(10, ink);
  pawn(0, white);
  return encodePng(OUTPUT, OUTPUT, downsample(canvas));
}

function whiteboardIcon() {
  const canvas = new Canvas(SIZE);
  const slate = [34, 40, 49, 255];
  const paper = [246, 244, 238, 255];
  const blue = [58, 124, 230, 255];
  const red = [226, 85, 76, 255];
  const green = [72, 178, 118, 255];
  canvas.roundRect(0, 0, SIZE, SIZE, 112, slate);
  canvas.roundRect(64, 80, 384, 300, 24, paper);
  for (const [x0, y0, x1, y1] of [[110, 300, 190, 190], [190, 190, 260, 290], [260, 290, 330, 170]]) {
    canvas.line(x0, y0, x1, y1, 18, blue);
  }
  canvas.circle(380, 250, 40, 16, red);
  canvas.line(110, 340, 300, 340, 14, green);
  // The tray under the board and a pen lying on it.
  canvas.roundRect(96, 392, 320, 22, 11, [150, 156, 166, 255]);
  canvas.line(300, 403, 380, 403, 14, red);
  return encodePng(OUTPUT, OUTPUT, downsample(canvas));
}

function diceIcon() {
  const canvas = new Canvas(SIZE);
  const plum = [74, 44, 110, 255];
  const white = [255, 255, 255, 255];
  const ink = [38, 28, 56, 255];
  const gold = [240, 190, 70, 255];
  canvas.roundRect(0, 0, SIZE, SIZE, 112, plum);
  // Two dice, one turned: five and three.
  canvas.roundRect(76, 120, 190, 190, 36, white);
  for (const [x, y] of [[116, 160], [226, 160], [171, 215], [116, 270], [226, 270]]) canvas.circle(x, y, 9, 18, ink);
  canvas.roundRect(246, 250, 190, 190, 36, gold);
  for (const [x, y] of [[286, 290], [341, 345], [396, 400]]) canvas.circle(x, y, 9, 18, ink);
  return encodePng(OUTPUT, OUTPUT, downsample(canvas));
}

function whenIcon() {
  const canvas = new Canvas(SIZE);
  const navy = [26, 52, 92, 255];
  const white = [255, 255, 255, 255];
  const heat = [[90, 196, 170, 255], [60, 150, 140, 255], [255, 255, 255, 40]];
  canvas.roundRect(0, 0, SIZE, SIZE, 112, navy);
  canvas.roundRect(72, 96, 368, 332, 28, white);
  canvas.rect(72, 96, 368, 64, [232, 134, 74, 255]);
  const levels = [
    [2, 1, 0, 1],
    [1, 2, 2, 0],
    [0, 2, 2, 1],
  ];
  levels.forEach((row, y) => {
    row.forEach((level, x) => {
      const color = level === 0 ? [226, 232, 240, 255] : level === 1 ? heat[0] : heat[1];
      canvas.roundRect(100 + x * 82, 184 + y * 74, 68, 60, 10, color);
    });
  });
  return encodePng(OUTPUT, OUTPUT, downsample(canvas));
}

function guessIcon() {
  const canvas = new Canvas(SIZE);
  const teal = [18, 92, 102, 255];
  const white = [255, 255, 255, 255];
  const sun = [250, 204, 80, 255];
  const coral = [240, 112, 96, 255];
  canvas.roundRect(0, 0, SIZE, SIZE, 112, teal);
  canvas.roundRect(76, 84, 360, 260, 28, white);
  canvas.line(120, 290, 200, 160, 16, coral);
  canvas.line(200, 160, 270, 270, 16, coral);
  canvas.line(270, 270, 340, 140, 16, coral);
  canvas.circle(372, 180, 26, 14, sun);
  // A pencil under the board.
  canvas.line(190, 440, 330, 372, 30, sun);
  canvas.line(150, 458, 190, 440, 16, white);
  return encodePng(OUTPUT, OUTPUT, downsample(canvas));
}

const here = dirname(fileURLToPath(import.meta.url));
const samples = join(here, "..", "yapps");
writeFileSync(join(samples, "checklist", "icon.png"), checklistIcon());
writeFileSync(join(samples, "tictactoe", "icon.png"), ticTacToeIcon());
writeFileSync(join(samples, "watch-together", "icon.png"), watchTogetherIcon());
writeFileSync(join(samples, "poll", "icon.png"), pollIcon());
writeFileSync(join(samples, "boncuk", "icon.png"), boncukIcon());
writeFileSync(join(samples, "xox-arena", "icon.png"), xoxArenaIcon());
writeFileSync(join(samples, "chess", "icon.png"), chessIcon());
writeFileSync(join(samples, "whiteboard", "icon.png"), whiteboardIcon());
writeFileSync(join(samples, "dice", "icon.png"), diceIcon());
writeFileSync(join(samples, "when", "icon.png"), whenIcon());
writeFileSync(join(samples, "guess", "icon.png"), guessIcon());
