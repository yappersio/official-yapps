#!/usr/bin/env node
// MIT License. Copyright (c) 2026 Yappers contributors.
//
// A read-only static server for the Yapps, because ES modules do not load
// from file://. Stop it with Ctrl+C.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "yapps");
const portIndex = process.argv.indexOf("--port");
const port = portIndex >= 0 ? Number(process.argv[portIndex + 1]) : 4173;
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".wav": "audio/wav",
  ".toml": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    let relative = normalize(path).replace(/^([/\\])+/, "");
    if (relative.includes("..")) throw new Error("outside root");
    if (relative === "" || relative.endsWith("/") || relative.endsWith("\\")) {
      relative = join(relative, "index.html");
    }
    const file = join(root, relative);
    const body = await readFile(file);
    response.writeHead(200, {
      "content-type": types[extname(file)] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    response.end(body);
  } catch {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("not found");
  }
}).listen(port, "127.0.0.1", () => {
  process.stdout.write(`serving ${root}\nhttp://127.0.0.1:${port}/checklist/\n`);
});
