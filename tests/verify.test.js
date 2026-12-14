const test = require('node:test');
const assert = require('node:assert');
const { sampleCells, findMistakes, groupMistakes } = require('../src/core/verify');
const { pressTiming, buildDrawSequence } = require('../src/core/draw');
const { quantize } = require('../src/core/quantize');

const palette = [[208, 52, 77], [67, 97, 238], [254, 255, 255], [40, 40, 40]];
// The game shows colours a bit darker and warmer than the palette data.
const onScreen = (p) => [p[0] * 0.9 + 8, p[1] * 0.88 + 5, p[2] * 0.85];

function scene(cols, rows, indices, missing = new Set(), wrong = new Map(), cell = 6) {
  const w = cols * cell, h = rows * cell, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = Math.floor(y / cell) * cols + Math.floor(x / cell);
      const k = wrong.has(c) ? wrong.get(c) : indices[c];
      const rgb = missing.has(c) || k < 0 ? onScreen([255, 255, 255]) : onScreen(palette[k]);
      const edge = x % cell === 0 || y % cell === 0; // grid line
      const i = (y * w + x) * 4;
      data[i] = edge ? 90 : rgb[2]; data[i + 1] = edge ? 90 : rgb[1]; data[i + 2] = edge ? 90 : rgb[0]; data[i + 3] = 255; // BGRA
    }
  }
  return { w, h, data, bgra: true };
}

test('finds blank and wrong-colour cells, ignores grid lines and colour shift', () => {
  const cols = 10, rows = 8;
  const indices = Int16Array.from({ length: cols * rows }, (_, i) => (i % cols < 5 ? 0 : i % 3 === 0 ? 3 : 1));
  indices[0] = -1;
  const missing = new Set([3, 17, 44, 79]);
  const wrong = new Map([[22, 1]]); // should be colour 0, painted colour 1
  const obs = sampleCells(scene(cols, rows, indices, missing, wrong), cols, rows);
  const r = findMistakes({ indices, cols, rows, obs, palette });
  const got = r.mistakes.map((m) => m.row * cols + m.col).sort((a, b) => a - b);
  assert.deepStrictEqual(got, [3, 17, 22, 44, 79]);
  assert.strictEqual(r.suspect, false);
  assert.strictEqual(r.mistakes.find((m) => m.row * cols + m.col === 22).color, 0, 'redraws with the pattern colour');
});

test('a colour whose few cells are all missing is still caught', () => {
  const cols = 6, rows = 6;
  const indices = Int16Array.from({ length: 36 }, () => 1);
  indices[7] = 0; indices[8] = 0;
  const obs = sampleCells(scene(cols, rows, indices, new Set([7, 8])), cols, rows);
  const got = findMistakes({ indices, cols, rows, obs, palette }).mistakes.map((m) => m.row * cols + m.col);
  assert.deepStrictEqual(got.sort((a, b) => a - b), [7, 8]);
});

test('white cells left blank are not mistakes; a clean canvas gives none', () => {
  const cols = 5, rows = 5;
  const indices = Int16Array.from({ length: 25 }, (_, i) => (i % 2 ? 2 : 1));
  const obs = sampleCells(scene(cols, rows, indices, new Set([1, 3])), cols, rows);
  assert.deepStrictEqual(findMistakes({ indices, cols, rows, obs, palette }).mistakes, []);
});

test('a moved canvas is flagged as suspect instead of repainting everything', () => {
  const cols = 6, rows = 6;
  const indices = Int16Array.from({ length: 36 }, (_, i) => (i < 18 ? 0 : 1));
  const shifted = Int16Array.from({ length: 36 }, (_, i) => (i < 18 ? 1 : 0));
  const obs = sampleCells(scene(cols, rows, shifted), cols, rows);
  assert.strictEqual(findMistakes({ indices, cols, rows, obs, palette }).suspect, true);
});

test('groupMistakes keeps the drawing colour order', () => {
  const g = groupMistakes([{ col: 0, row: 0, color: 3 }, { col: 1, row: 0, color: 1 }, { col: 2, row: 0, color: 3 }], [1, 3]);
  assert.deepStrictEqual(g.map((x) => x.color), [1, 3]);
  assert.strictEqual(g[1].cells.length, 2);
});

test('presses rest and hold long enough for a 60 fps game even at top speed', () => {
  const t = pressTiming(40);
  assert.ok(t.settle >= 16 && t.hold >= 24 && t.step >= t.settle + t.hold);
  const items = buildDrawSequence([{ color: 0, cells: [{ col: 0, row: 0 }, { col: 1, row: 0 }] }], { x0: 0, y0: 0, x1: 20, y1: 10, cols: 2, rows: 1 }, { 0: { x: 50, y: 50 } }, { stepMs: 40, park: { x: 99, y: 99 } });
  const cellMoves = items.filter((i) => i.cell);
  assert.strictEqual(items.cells, 2);
  assert.ok(items.durationMs >= items[items.length - 1].atMs);
  const after = items[items.indexOf(cellMoves[0]) + 1];
  assert.ok(after.action === 'down' && after.atMs - cellMoves[0].atMs >= 16, 'cursor rests before pressing');
  assert.deepStrictEqual({ x: items[items.length - 1].x, y: items[items.length - 1].y }, { x: 99, y: 99 }, 'parks off the canvas');
});

test('skin tones map to a skin colour, not yellow', () => {
  const pal = [[233, 196, 160], [240, 200, 40], [200, 120, 110]];
  const r = quantize(Uint8ClampedArray.from([236, 190, 165, 255]), 1, 1, pal);
  assert.strictEqual(r.indices[0], 0);
});

test('dithering keeps a flat colour flat', () => {
  const pal = [[0, 0, 0], [255, 255, 255], [200, 60, 60]];
  const data = new Uint8ClampedArray(4 * 64);
  for (let i = 0; i < 64; i++) data.set([205, 58, 62, 255], i * 4);
  const r = quantize(data, 8, 8, pal, { dither: true });
  assert.ok(Array.from(r.indices).every((k) => k === 2));
});

// The game lifts dark colours (black shows as dark grey) and the lift is not a straight line,
// so a palette-based guess for black is off. Small, scattered black spots must still be judged right.
function liftedScene(pal, indices, missing, cols, rows, cell = 6, blur = 0) {
  const lift = (p) => p.map((v) => 62 + 0.72 * 255 * (v / 255) ** 1.7);
  const w = cols * cell, h = rows * cell, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = Math.floor(y / cell) * cols + Math.floor(x / cell);
    const rgb = lift(missing.has(c) || indices[c] < 0 ? [255, 255, 255] : pal[indices[c]]);
    data.set([rgb[2], rgb[1], rgb[0], 255], (y * w + x) * 4);
  }
  // Small cells on a scaled screen get soft edges: an isolated dark cell picks up its light neighbours.
  let img = data;
  if (blur) {
    img = new Uint8ClampedArray(data.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) {
      let sum = 0, n = 0;
      for (let dy = -blur; dy <= blur; dy++) for (let dx = -blur; dx <= blur; dx++) {
        const xx = Math.min(w - 1, Math.max(0, x + dx)), yy = Math.min(h - 1, Math.max(0, y + dy));
        sum += data[(yy * w + xx) * 4 + c]; n++;
      }
      img[(y * w + x) * 4 + c] = sum / n;
    }
  }
  return sampleCells({ w, h, data: img, bgra: true }, cols, rows);
}

for (const [label, blacks, missing] of [
  ['8 black cells, 2 missing', [3, 14, 40, 41, 77, 90, 101, 118], [41, 101, 55]],
  ['4 black cells, 1 missing', [3, 40, 77, 118], [77, 55]],
  ['2 black cells, both drawn', [14, 90], [55]],
  ['4 black cells, 3 missing', [3, 40, 77, 118], [3, 40, 118, 55]],
  ['8 black cells, 5 missing', [3, 14, 40, 41, 77, 90, 101, 118], [3, 14, 41, 90, 118]],
]) {
  test(`scattered black: ${label} -> only missing cells are redrawn`, () => {
    // many mid and bright colours fill most of the picture; black is only a few small spots
    const pal = [[5, 22, 22], [239, 110, 114], [249, 131, 88], [254, 174, 59], [120, 190, 120], [110, 150, 230], [200, 160, 210], [254, 255, 255]];
    const cols = 12, rows = 10;
    const indices = Int16Array.from({ length: cols * rows }, (_, i) => 1 + (Math.floor(i / 3) % 6));
    blacks.forEach((i) => { indices[i] = 0; });
    for (const [cell, blur] of [[6, 0], [5, 2], [4, 2]]) {
      const obs = liftedScene(pal, indices, new Set(missing), cols, rows, cell, blur);
      const got = findMistakes({ indices, cols, rows, obs, palette: pal }).mistakes.map((m) => m.row * cols + m.col).sort((a, b) => a - b);
      assert.deepStrictEqual(got, [...missing].sort((a, b) => a - b), `${cell}px cells, blur ${blur}`);
    }
  });
}

test('a pale colour drawn everywhere is not mistaken for empty canvas', () => {
  const pal = [[245, 225, 228], [67, 97, 238], [254, 255, 255]];
  const cols = 8, rows = 8;
  const indices = Int16Array.from({ length: 64 }, (_, i) => (i % 8 < 4 ? 0 : 1));
  const obs = liftedScene(pal, indices, new Set([2, 60]), cols, rows);
  const got = findMistakes({ indices, cols, rows, obs, palette: pal }).mistakes.map((m) => m.row * cols + m.col);
  assert.ok(!got.some((i) => i % 8 < 4 && i !== 2), 'drawn pale cells stay: ' + got);
  assert.ok(got.includes(60), 'missing blue cell found');
});
