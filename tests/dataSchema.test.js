const test = require('node:test');
const assert = require('node:assert');
const { validateData, SCHEMA_VERSION } = require('../src/core/dataSchema');

const good = () => ({
  manifest: { schema: SCHEMA_VERSION, dataVersion: 1 },
  collections: { fish: [{ id: 'f1', names: { en: 'Carp' } }] },
  plants: [{ id: 'p1', names: { en: 'Tomato' } }],
  recipes: [{ id: 'r1', names: { en: 'Soup' }, ingredients: [{ item: 'p1', qty: 2 }] }],
});

test('valid bundle passes', () => {
  assert.deepStrictEqual(validateData(good()), { ok: true, errors: [] });
});
test('rejects duplicate ids', () => {
  const d = good();
  d.plants.push({ id: 'p1', names: { en: 'Dup' } });
  assert.strictEqual(validateData(d).ok, false);
});
test('rejects missing en name', () => {
  const d = good();
  d.plants[0].names = { ko: 'x' };
  assert.strictEqual(validateData(d).ok, false);
});
test('rejects newer schema', () => {
  const d = good();
  d.manifest.schema = SCHEMA_VERSION + 1;
  const r = validateData(d);
  assert.strictEqual(r.ok, false);
  assert.match(r.errors[0], /schema/);
});
test('rejects recipe with unknown ingredient item', () => {
  const d = good();
  d.recipes[0].ingredients[0].item = 'ghost';
  assert.strictEqual(validateData(d).ok, false);
});

test('recipe ingredients may reference items.json entries', () => {
  const d = good();
  d.items = [{ id: 'i1', names: { en: 'Egg' } }];
  d.recipes[0].ingredients.push({ item: 'i1', qty: 1 });
  assert.strictEqual(validateData(d).ok, true);
});
