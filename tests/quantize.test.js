const test = require('node:test');
const assert = require('node:assert');
const { quantize, resizeBox, drawOrder } = require('../src/core/quantize');
const { cellCenter } = require('../src/core/calibration');

const px = (...p) => Uint8ClampedArray.from(p.flat());
const palette = [[255, 0, 0], [0, 255, 0], [0, 0, 255]];

test('exact and nearest colour matches', () => {
  const r = quantize(px([250, 5, 5, 255], [0, 200, 10, 255]), 2, 1, palette, { dither: false });
  assert.deepStrictEqual(Array.from(r.indices), [0, 1]);
  assert.deepStrictEqual(r.counts, [1, 1, 0]);
});
test('transparent pixel -> -1 when bg skip', () => {
  const r = quantize(px([255, 0, 0, 0]), 1, 1, palette, { dither: false, bg: 'skip' });
  assert.strictEqual(r.indices[0], -1);
});
test('1x1 image and single-colour palette do not throw', () => {
  const r = quantize(px([1, 2, 3, 255]), 1, 1, [[9, 9, 9]], { dither: true });
  assert.deepStrictEqual(Array.from(r.indices), [0]);
});
test('dither keeps indices valid', () => {
  const data = new Uint8ClampedArray(4 * 16).fill(128);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const r = quantize(data, 4, 4, palette, { dither: true });
  assert.ok(Array.from(r.indices).every((i) => i >= 0 && i < 3));
});
test('resizeBox averages down to target size', () => {
  const src = px([0, 0, 0, 255], [255, 255, 255, 255], [0, 0, 0, 255], [255, 255, 255, 255]);
  const out = resizeBox(src, 4, 1, 2, 1);
  assert.deepStrictEqual(Array.from(out), [128, 128, 128, 255, 128, 128, 128, 255]);
});
test('drawOrder groups cells by colour, each once, skipping -1', () => {
  const g = drawOrder(Int16Array.from([0, 1, 0, -1]), 2, 2);
  const total = g.reduce((s, x) => s + x.cells.length, 0);
  assert.strictEqual(total, 3);
  assert.deepStrictEqual(g.find((x) => x.color === 0).cells, [{ col: 0, row: 0 }, { col: 0, row: 1 }]);
});
test('cellCenter maps grid cells to screen px', () => {
  const calib = { x0: 100, y0: 200, x1: 300, y1: 400, cols: 10, rows: 10 };
  assert.deepStrictEqual(cellCenter(calib, 0, 0), { x: 110, y: 210 });
  assert.deepStrictEqual(cellCenter(calib, 9, 9), { x: 290, y: 390 });
});
