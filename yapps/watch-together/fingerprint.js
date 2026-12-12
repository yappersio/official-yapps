// MIT License. Copyright (c) 2026 Yappers contributors.
// Keep the 0.0.2 fingerprints. Small files use SHA-256 of their contents.
// Larger files use the decimal size and three 4 MiB samples. Never concatenate
// the file, even below the threshold. Adapted from Draw & Guess's SHA-256.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export async function fingerprint(file, cancelled = () => false) {
  const sample = 4 * 1024 * 1024;
  const sampled = file.size > 64 * 1024 * 1024;
  const middle = Math.floor((file.size - sample) / 2);
  const offsets = sampled ? [0, middle, file.size - sample] : [0];
  const length = sampled ? sample : file.size;
  const block = new Uint8Array(64);
  const view = new DataView(block.buffer);
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  function compress() {
    for (let index = 0; index < 16; index += 1) w[index] = view.getUint32(index * 4);
    for (let index = 16; index < 64; index += 1) {
      const s0 = rotr(w[index - 15], 7) ^ rotr(w[index - 15], 18) ^ (w[index - 15] >>> 3);
      const s1 = rotr(w[index - 2], 17) ^ rotr(w[index - 2], 19) ^ (w[index - 2] >>> 10);
      w[index] = (w[index - 16] + s0 + w[index - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let index = 0; index < 64; index += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const choose = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + choose + K[index] + w[index]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + majority) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  let used = 0;
  let total = 0;
  function add(bytes) {
    total += bytes.length;
    for (let offset = 0; offset < bytes.length;) {
      const take = Math.min(64 - used, bytes.length - offset);
      block.set(bytes.subarray(offset, offset + take), used);
      used += take;
      offset += take;
      if (used === 64) {
        compress();
        used = 0;
      }
    }
  }

  if (sampled) add(new TextEncoder().encode(String(file.size)));
  const chunk = Math.min(256 * 1024, Math.ceil(length / 2));
  for (const start of offsets) {
    for (let pos = start; pos < start + length; pos += chunk) {
      if (cancelled()) return null;
      const reader = file.slice(pos, Math.min(start + length, pos + chunk)).stream().getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        add(value);
      }
      // Some webviews disable workers. Yield between bounded chunks there too.
      if (typeof document !== "undefined") await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  block.fill(0, used);
  block[used] = 0x80;
  if (used >= 56) {
    compress();
    block.fill(0);
  }
  // At most 64 MiB, so the bit count fits in the low 32 bits.
  view.setUint32(60, total * 8);
  compress();
  return [...h].map((value) => value.toString(16).padStart(8, "0")).join("");
}

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data }) => fingerprint(data).then(
    (hash) => self.postMessage(hash),
    () => self.postMessage(null),
  );
}
