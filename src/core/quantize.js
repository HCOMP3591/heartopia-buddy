'use strict';
// Colour matching happens in OKLab, where equal distances look roughly equally different.
(function () {
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const LIN = new Float32Array(256).map((_, i) => lin(i));

  function oklab(r, g, b) {
    const R = r <= 0 ? 0 : r >= 255 ? LIN[255] : lin(r);
    const G = g <= 0 ? 0 : g >= 255 ? LIN[255] : lin(g);
    const B = b <= 0 ? 0 : b >= 255 ? LIN[255] : lin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ];
  }

  const labCache = new WeakMap();
  function paletteLab(palette) {
    let v = labCache.get(palette);
    if (!v) { v = palette.map((p) => oklab(p[0], p[1], p[2])); labCache.set(palette, v); }
    return v;
  }

  function nearestLab(labs, L, A, B) {
    let best = 0, bd = Infinity;
    for (let i = 0; i < labs.length; i++) {
      const p = labs[i];
      const dl = p[0] - L, da = p[1] - A, db = p[2] - B;
      const d = dl * dl + da * da + db * db;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  function nearest(palette, r, g, b) {
    const [L, A, B] = oklab(r, g, b);
    return nearestLab(paletteLab(palette), L, A, B);
  }

  // rgba -> palette indices. -1 = transparent (skipped).
  // Dithering spreads the error in OKLab, serpentine, at reduced strength, so flat areas stay clean.
  function quantize(rgba, w, h, palette, opts = {}) {
    const dither = !!opts.dither;
    const strength = opts.strength == null ? 0.6 : opts.strength;
    const bg = opts.bg || 'skip';
    const n = w * h;
    const indices = new Int16Array(n);
    const counts = new Array(palette.length).fill(0);
    const labs = paletteLab(palette);
    const buf = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const transparent = rgba[i * 4 + 3] < 128;
      const v = transparent ? oklab(255, 255, 255) : oklab(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
      buf[i * 3] = v[0]; buf[i * 3 + 1] = v[1]; buf[i * 3 + 2] = v[2];
    }
    const MAXE = 0.08; // cap carried error so one bad match can't streak across the image
    const cap = (e) => (e > MAXE ? MAXE : e < -MAXE ? -MAXE : e);
    for (let y = 0; y < h; y++) {
      const rev = dither && (y & 1);
      for (let k = 0; k < w; k++) {
        const x = rev ? w - 1 - k : k;
        const i = y * w + x;
        if (rgba[i * 4 + 3] < 128 && bg === 'skip') { indices[i] = -1; continue; }
        const L = buf[i * 3], A = buf[i * 3 + 1], B = buf[i * 3 + 2];
        const c = nearestLab(labs, L, A, B);
        indices[i] = c; counts[c]++;
        if (!dither) continue;
        const el = cap((L - labs[c][0]) * strength), ea = cap((A - labs[c][1]) * strength), eb = cap((B - labs[c][2]) * strength);
        const dir = rev ? -1 : 1;
        const spread = (dx, dy, f) => {
          const xx = x + dx * dir, yy = y + dy;
          if (xx < 0 || xx >= w || yy >= h) return;
          const j = yy * w + xx;
          if (rgba[j * 4 + 3] < 128 && bg === 'skip') return;
          buf[j * 3] += el * f; buf[j * 3 + 1] += ea * f; buf[j * 3 + 2] += eb * f;
        };
        spread(1, 0, 7 / 16); spread(-1, 1, 3 / 16); spread(0, 1, 5 / 16); spread(1, 1, 1 / 16);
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
        out[o + 3] = Math.round(a / c);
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
    return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([color, cells]) => ({ color, cells }));
  }

  Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { quantize, resizeBox, drawOrder, nearest, oklab });
})();
