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
  assert.strictEqual(buildDrawSequence([], rect, {}, {}).length, 0);
});

test('palette paging: arrow clicks move from the start group to each colour group', () => {
  const next = { x: 900, y: 50 }, prev = { x: 800, y: 50 };
  const gs = [{ color: 0, cells: [{ col: 0, row: 0 }] }, { color: 1, cells: [{ col: 1, row: 0 }] }, { color: 2, cells: [{ col: 2, row: 0 }] }];
  const pos = { 0: { x: 500, y: 500 }, 1: { x: 520, y: 500 }, 2: { x: 500, y: 520 } };
  const items = buildDrawSequence(gs, rect, pos, { stepMs: 50, nav: { next, prev, start: 3, groupOf: { 0: 5, 1: 5, 2: 2 } } });
  check(items);
  const clicks = items.filter((i) => i.action === 'move').map((m) => (m.x === 900 ? '>' : m.x === 800 ? '<' : m.y < 100 ? 'cell' : 'slot'));
  // start on group 3: two > to reach group 5, slot, cell, slot, cell (same group), three < to group 2, slot, cell
  assert.deepStrictEqual(clicks, ['>', '>', 'slot', 'cell', 'slot', 'cell', '<', '<', '<', 'slot', 'cell']);
  assert.strictEqual(items.endGroup, 2);
  // arrow presses are spaced out so the game can turn the page
  const arrowTimes = items.filter((i) => i.action === 'down' && items[items.indexOf(i) - 1].x === 900).map((i) => i.atMs);
  assert.ok(arrowTimes[1] - arrowTimes[0] >= 250);
});

test('palette paging without a group for a colour throws', () => {
  assert.throws(() => buildDrawSequence(groups, rect, colorPos, { nav: { next: { x: 1, y: 1 }, prev: { x: 2, y: 2 }, groupOf: { 0: 1 } } }), /group for colour 2/);
});

test('home: pages left to group 1 before drawing, whatever the start group', () => {
  const next = { x: 900, y: 50 }, prev = { x: 800, y: 50 };
  const gs = [{ color: 0, cells: [{ col: 0, row: 0 }] }];
  const items = buildDrawSequence(gs, rect, { 0: { x: 500, y: 500 } }, { stepMs: 50, nav: { next, prev, start: 9, home: 12, groupOf: { 0: 3 } } });
  check(items);
  const clicks = items.filter((i) => i.action === 'move').map((m) => (m.x === 900 ? '>' : m.x === 800 ? '<' : m.y < 100 ? 'cell' : 'slot'));
  assert.deepStrictEqual(clicks, [...Array(12).fill('<'), '>', '>', 'slot', 'cell']);
  assert.strictEqual(items.endGroup, 3);
});
