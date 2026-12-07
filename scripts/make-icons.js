'use strict';
// Draws the app icon (a cozy heart) as a PNG without any image dependencies.
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

function crc32(buf) {
  let c, crc = ~0;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return ~crc >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function sample(u, v) { // u,v in 0..1 ; returns [r,g,b,a]
  // rounded square background
  const r = 0.22, cx = Math.min(Math.max(u, r), 1 - r), cy = Math.min(Math.max(v, r), 1 - r);
  const inBg = (u - cx) ** 2 + (v - cy) ** 2 <= r * r;
  if (!inBg) return [0, 0, 0, 0];
  let c = mix([255, 232, 214], [255, 196, 214], v);
  // heart
  const x = (u - 0.5) * 2.7, y = (0.56 - v) * 2.7;
  const f = (x * x + y * y - 1) ** 3 - x * x * y ** 3;
  if (f <= 0) {
    c = mix([255, 150, 170], [255, 99, 132], v);
    const hx = (u - 0.36) / 0.07, hy = (v - 0.36) / 0.045;
    if (hx * hx + hy * hy < 1) c = [255, 235, 240];
    for (const ex of [0.4, 0.6]) {
      const dx = (u - ex) / 0.028, dy = (v - 0.52) / 0.034;
      if (dx * dx + dy * dy < 1) c = [107, 74, 58];
    }
    for (const bx of [0.33, 0.67]) {
      const dx = (u - bx) / 0.05, dy = (v - 0.58) / 0.03;
      if (dx * dx + dy * dy < 1) c = mix(c, [255, 190, 200], 0.8);
    }
  }
  return [c[0], c[1], c[2], 255];
}

function render(size) {
  const buf = Buffer.alloc(size * size * 4);
  const ss = 3;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const s = sample((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size);
      r += s[0] * s[3]; g += s[1] * s[3]; b += s[2] * s[3]; a += s[3];
    }
    const o = (y * size + x) * 4;
    if (a > 0) { buf[o] = r / a; buf[o + 1] = g / a; buf[o + 2] = b / a; }
    buf[o + 3] = a / (ss * ss);
  }
  return png(size, size, buf);
}

const root = path.join(__dirname, '..');
fs.writeFileSync(path.join(root, 'build', 'icon.png'), render(256));
fs.writeFileSync(path.join(root, 'site', 'icon.png'), render(256));
fs.writeFileSync(path.join(root, 'site', 'favicon.png'), render(64));
console.log('icons written');
