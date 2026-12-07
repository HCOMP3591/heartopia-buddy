const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { readBundleFromDir } = require('../src/main/bundle');
const { validateData } = require('../src/core/dataSchema');
const { shoppingList } = require('../src/core/recipes');

const bundle = readBundleFromDir(path.join(__dirname, '..', 'data'));

test('shipped data passes validation', () => {
  assert.deepStrictEqual(validateData(bundle), { ok: true, errors: [] });
});
test('collections and recipes are populated', () => {
  for (const k of ['fish', 'bugs', 'birds']) assert.ok(bundle.collections[k].length > 50, k);
  assert.ok(bundle.recipes.length > 100);
  assert.ok(bundle.plants.length > 5);
});
test('recipe quantities are positive and most recipes list ingredients', () => {
  for (const r of bundle.recipes) for (const i of r.ingredients) assert.ok(i.qty > 0, r.id);
  const withIng = bundle.recipes.filter((r) => r.ingredients.length).length;
  assert.ok(withIng / bundle.recipes.length > 0.8);
});
test('shopping list works on real recipes', () => {
  const r = bundle.recipes.find((x) => x.ingredients.length);
  const list = shoppingList(bundle.recipes, [{ id: r.id, qty: 2 }]);
  assert.ok(list.length > 0);
});
test('ids are unique across the whole bundle and use stable prefixes', () => {
  const all = [...bundle.plants, ...bundle.items, ...Object.values(bundle.collections).flat(), ...bundle.recipes].map((e) => e.id);
  assert.strictEqual(new Set(all).size, all.length);
  assert.ok(all.every((id) => /^(fish|bug|bird|plant|item|recipe|any)-[a-z0-9-]+$/.test(id)));
});
