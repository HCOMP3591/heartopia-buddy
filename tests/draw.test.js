const test = require('node:test');
const assert = require('node:assert');
const { buildDrawSequence } = require('../src/core/draw');

const rect = { x0: 0, y0: 0, x1: 100, y1: 100, cols: 10, rows: 10 };
const groups = [
  { color: 0, cells: [{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 2, row: 0 }, { col: 5, row: 0 }, { col: 0, row: 1 }] },
  { color: 2, cells: [{ col: 9, row: 9 }] },
];
const colorPos = { 0: { x: 500, y: 500 }, 2: { x: 520, y: 500 } };

function check(items) {
  let down = false, last = -1;
  for (const it of items) {
    assert.ok(it.atMs >= last, 'time never goes backwards'); last = it.atMs;
    if (it.action === 'down') { assert.strictEqual(down, false, 'double down'); down = true; }
    if (it.action === 'up') { assert.strictEqual(down, true, 'up without down'); down = false; }
  }
  assert.strictEqual(down, false, 'mouse left pressed');
}

test('click mode: one press per cell plus one per colour select', () => {
  const items = buildDrawSequence(groups, rect, colorPos, { stepMs: 50 });
  check(items);
  assert.strictEqual(items.filter((i) => i.action === 'down').length, 6 + 2);
  assert.deepStrictEqual({ x: items[0].x, y: items[0].y }, { x: 500, y: 500 }); // selects colour first
});

test('drag mode: consecutive cells in a row share one press', () => {
  const items = buildDrawSequence(groups, rect, colorPos, { stepMs: 50, drag: true });
  check(items);
  // colour0: runs [0-2],[5],[row1 0] = 3 presses, colour2: 1 press, plus 2 colour selects
  assert.strictEqual(items.filter((i) => i.action === 'down').length, 3 + 1 + 2);
});

test('missing colour position throws with the colour index', () => {
  assert.throws(() => buildDrawSequence(groups, rect, { 0: { x: 1, y: 1 } }, {}), /colour 2/);
});

test('empty input gives empty sequence', () => {
  assert.deepStrictEqual(buildDrawSequence([], rect, {}, {}), []);
});
