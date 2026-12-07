'use strict';

function nearest(palette, r, g, b) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const p = palette[i];
    // weighted RGB distance (closer to perceived difference than plain RGB)
    const rm = (p[0] + r) / 2;
    const dr = p[0] - r, dg = p[1] - g, db = p[2] - b;
    const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// rgba -> palette indices. -1 = transparent (skipped).
function quantize(rgba, w, h, palette, opts = {}) {
  const dither = !!opts.dither;
  const bg = opts.bg || 'skip';
  const n = w * h;
  const indices = new Int16Array(n);
  const counts = new Array(palette.length).fill(0);
  const buf = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    buf[i * 3] = rgba[i * 4]; buf[i * 3 + 1] = rgba[i * 4 + 1]; buf[i * 3 + 2] = rgba[i * 4 + 2];
  }
  const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const a = rgba[i * 4 + 3];
      if (a < 128 && bg === 'skip') { indices[i] = -1; continue; }
      let r = buf[i * 3], g = buf[i * 3 + 1], b = buf[i * 3 + 2];
      if (a < 128) { r = g = b = 255; }
      r = clamp(r); g = clamp(g); b = clamp(b);
      const k = nearest(palette, r, g, b);
      indices[i] = k; counts[k]++;
      if (dither) {
        const er = r - palette[k][0], eg = g - palette[k][1], eb = b - palette[k][2];
        const spread = (dx, dy, f) => {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || xx >= w || yy >= h) return;
          const j = (yy * w + xx) * 3;
          buf[j] += er * f; buf[j + 1] += eg * f; buf[j + 2] += eb * f;
        };
        spread(1, 0, 7 / 16); spread(-1, 1, 3 / 16); spread(0, 1, 5 / 16); spread(1, 1, 1 / 16);
      }
    }
  }
  return { indices, counts };
}

// Area-average downscale (alpha-weighted colour).
function resizeBox(src, sw, sh, dw, dh) {
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * sh) / dh), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * sw) / dw), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / dw));
      let r = 0, g = 0, b = 0, a = 0, c = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * sw + xx) * 4, al = src[i + 3];
          r += src[i] * al; g += src[i + 1] * al; b += src[i + 2] * al; a += al; c++;
        }
      }
      const o = (y * dw + x) * 4;
      if (a > 0) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; }
      out[o + 3] = a / c;
    }
  }
  return out;
}

function drawOrder(indices, w, h) {
  const groups = new Map();
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const c = indices[row * w + col];
      if (c < 0) continue;
      if (!groups.has(c)) groups.set(c, []);
      groups.get(c).push({ col, row });
    }
  }
  // colours with most cells first; cells column-major within a colour is not needed, keep scan order
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([color, cells]) => ({ color, cells }));
}

Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { quantize, resizeBox, drawOrder, nearest });