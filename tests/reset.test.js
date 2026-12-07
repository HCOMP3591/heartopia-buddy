const test = require('node:test');
const assert = require('node:assert');
const { lastReset, lastWeeklyReset, needsReset } = require('../src/core/reset');
const { dueTimers } = require('../src/core/timers');
const { shoppingList } = require('../src/core/recipes');

const utc = (s) => Date.parse(s);
const cfg = { hour: 6, tzOffsetMin: 0 };

test('before 06:00 the last reset is yesterday 06:00', () => {
  assert.strictEqual(lastReset(utc('2026-03-10T05:59:00Z'), cfg), utc('2026-03-09T06:00:00Z'));
});
test('at 06:00 the reset is today', () => {
  assert.strictEqual(lastReset(utc('2026-03-10T06:00:00Z'), cfg), utc('2026-03-10T06:00:00Z'));
});
test('timezone offset shifts the boundary', () => {
  const c = { hour: 6, tzOffsetMin: 540 }; // UTC+9 -> 06:00 local = 21:00 UTC prev day
  assert.strictEqual(lastReset(utc('2026-03-10T21:30:00Z'), c), utc('2026-03-10T21:00:00Z'));
});
test('needsReset flips once across the boundary, never double', () => {
  const checked = utc('2026-03-10T05:00:00Z');
  assert.strictEqual(needsReset(checked, utc('2026-03-10T05:59:00Z'), cfg), false);
  assert.strictEqual(needsReset(checked, utc('2026-03-10T06:01:00Z'), cfg), true);
  assert.strictEqual(needsReset(utc('2026-03-10T06:02:00Z'), utc('2026-03-10T23:00:00Z'), cfg), false);
});
test('weekly reset is Saturday 06:00', () => {
  // 2026-03-14 is a Saturday
  assert.strictEqual(lastWeeklyReset(utc('2026-03-14T05:00:00Z'), cfg), utc('2026-03-07T06:00:00Z'));
  assert.strictEqual(lastWeeklyReset(utc('2026-03-14T06:00:00Z'), cfg), utc('2026-03-14T06:00:00Z'));
  assert.strictEqual(lastWeeklyReset(utc('2026-03-18T12:00:00Z'), cfg), utc('2026-03-14T06:00:00Z'));
});
test('dueTimers returns only finished timers', () => {
  const t = [{ id: 'a', endsAtMs: 100 }, { id: 'b', endsAtMs: 300 }];
  assert.deepStrictEqual(dueTimers(t, 200).map((x) => x.id), ['a']);
});
test('shoppingList sums shared ingredients and expands sub-recipes', () => {
  const recipes = [
    { id: 'soup', ingredients: [{ item: 'tomato', qty: 2 }, { item: 'stock', qty: 1 }] },
    { id: 'stock', ingredients: [{ item: 'tomato', qty: 1 }, { item: 'water', qty: 3 }] },
    { id: 'salad', ingredients: [{ item: 'tomato', qty: 1 }] },
  ];
  const r = shoppingList(recipes, [{ id: 'soup', qty: 2 }, { id: 'salad', qty: 1 }]);
  const m = Object.fromEntries(r.map((x) => [x.itemId, x.qty]));
  assert.deepStrictEqual(m, { tomato: 7, water: 6 });
});
test('shoppingList ignores unknown recipe ids and survives cycles', () => {
  const recipes = [{ id: 'a', ingredients: [{ item: 'a', qty: 1 }] }];
  assert.deepStrictEqual(shoppingList(recipes, [{ id: 'zzz', qty: 1 }]), []);
  assert.doesNotThrow(() => shoppingList(recipes, [{ id: 'a', qty: 1 }]));
});
