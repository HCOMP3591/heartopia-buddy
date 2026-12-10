'use strict';
// Compares a screenshot of the game canvas with the pattern and lists cells that need another click.
// The game shows colours a little differently from the palette data (lighting, filters), so each
// colour is compared with how that colour actually looks on screen, not with its hex value.
(function () {
  const oklab = (...a) => (typeof module !== 'undefined' ? require('./quantize').oklab : globalThis.HB.oklab)(...a);

  // img: { w, h, data, bgra } covering exactly the canvas rect. Returns RGB per cell (Float32 x3),
  // averaged over the middle of the cell so grid lines and neighbours don't leak in.
  function sampleCells(img, cols, rows) {
    const out = new Float32Array(cols * rows * 3);
    const cw = img.w / cols, ch = img.h / rows;
    const ri = img.bgra ? 2 : 0, bi = img.bgra ? 0 : 2;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x0 = Math.floor(col * cw + cw * 0.3), x1 = Math.max(x0 + 1, Math.ceil(col * cw + cw * 0.7));
        const y0 = Math.floor(row * ch + ch * 0.3), y1 = Math.max(y0 + 1, Math.ceil(row * ch + ch * 0.7));
        let r = 0, g = 0, b = 0, n = 0;
        for (let y = Math.max(0, y0); y < Math.min(img.h, y1); y++) {
          for (let x = Math.max(0, x0); x < Math.min(img.w, x1); x++) {
            const i = (y * img.w + x) * 4;
            r += img.data[i + ri]; g += img.data[i + 1]; b += img.data[i + bi]; n++;
          }
        }
        const o = (row * cols + col) * 3;
        if (n) { out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; }
      }
    }
    return out;
  }

  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const median = (arr) => { const s = [...arr].sort((x, y) => x - y); return s[s.length >> 1]; };

  // Per-channel straight-line fit, palette value -> on-screen value, weighted by how many cells use it.
  function fitChannels(pairs) {
    const fit = [];
    for (let c = 0; c < 3; c++) {
      let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (const { pal, seen, w } of pairs) { sw += w; sx += w * pal[c]; sy += w * seen[c]; sxx += w * pal[c] * pal[c]; sxy += w * pal[c] * seen[c]; }
      const den = sw * sxx - sx * sx;
      const a = sw && Math.abs(den) > 1e-6 ? (sw * sxy - sx * sy) / den : 1;
      const k = a > 0.3 && a < 3 ? a : 1;
      fit.push({ a: k, b: sw ? (sy - k * sx) / sw : 0 });
    }
    return (p) => p.map((v, c) => Math.min(255, Math.max(0, fit[c].a * v + fit[c].b)));
  }

  // indices: target palette index per cell (-1 = leave blank). obs: from sampleCells.
  // baseline (optional): sampleCells of the canvas before drawing.
  function findMistakes({ indices, cols, rows, obs, palette, baseline, tol = 0.06 }) {
    const n = cols * rows;
    const rgbAt = (arr, i) => [arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]];
    const byColor = new Map();
    for (let i = 0; i < n; i++) { const k = indices[i]; if (k >= 0) { if (!byColor.has(k)) byColor.set(k, []); byColor.get(k).push(i); } }

    // How each used colour looks on screen: the median of its cells (most are drawn right).
    const seen = new Map();
    for (const [k, cells] of byColor) {
      seen.set(k, [0, 1, 2].map((c) => median(cells.map((i) => obs[i * 3 + c]))));
    }
    const predict = fitChannels([...byColor].map(([k, cells]) => ({ pal: palette[k], seen: seen.get(k), w: cells.length })));
    // A colour with few cells may be mostly missing, so its median can't be trusted: use the fit instead.
    const ref = new Map();
    for (const [k, cells] of byColor) {
      const m = oklab(...seen.get(k)), p = oklab(...predict(palette[k]));
      ref.set(k, cells.length >= 6 && dist(m, p) < tol * 1.5 ? m : p);
    }
    const blankGlobal = oklab(...predict([255, 255, 255]));
    const keys = [...ref.keys()];

    const mistakes = [];
    for (let i = 0; i < n; i++) {
      const k = indices[i];
      if (k < 0) continue;
      const o = oklab(...rgbAt(obs, i));
      const mine = ref.get(k);
      const d = dist(o, mine);
      if (d <= tol) continue;
      let wrong = d > tol * 2.5;
      if (!wrong) {
        const blank = baseline ? oklab(...rgbAt(baseline, i)) : blankGlobal;
        if (dist(blank, mine) > tol && dist(o, blank) < d) wrong = true;
        for (const j of keys) {
          if (wrong) break;
          if (j !== k && dist(ref.get(j), mine) > tol && dist(o, ref.get(j)) < d) wrong = true;
        }
      }
      if (wrong) mistakes.push({ col: i % cols, row: Math.floor(i / cols), color: k });
    }
    const total = [...byColor.values()].reduce((s, c) => s + c.length, 0);
    // Most of the canvas "wrong" means the canvas moved or the capture missed it, not missing paint.
    return { mistakes, total, suspect: total > 0 && mistakes.length > total * 0.6 };
  }

  // mistakes -> drawOrder-style groups, following the given colour order.
  function groupMistakes(mistakes, order) {
    const m = new Map();
    for (const x of mistakes) { if (!m.has(x.color)) m.set(x.color, []); m.get(x.color).push({ col: x.col, row: x.row }); }
    return [...m.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([color, cells]) => ({ color, cells }));
  }

  Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { sampleCells, findMistakes, groupMistakes });
})();
