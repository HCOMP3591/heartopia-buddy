'use strict';
// Expand selected recipes (and nested recipe ingredients) into raw item totals.
function shoppingList(recipes, selection) {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const totals = new Map();
  const add = (id, qty, path) => {
    const r = byId.get(id);
    if (!r || path.includes(id) || path.length > 8) return;
    for (const ing of r.ingredients || []) {
      const q = ing.qty * qty;
      if (byId.has(ing.item)) {
        if (path.includes(ing.item) || ing.item === id) continue;
        add(ing.item, q, [...path, id]);
      } else {
        totals.set(ing.item, (totals.get(ing.item) || 0) + q);
      }
    }
  };
  for (const s of selection) add(s.id, s.qty, []);
  return [...totals.entries()].map(([itemId, qty]) => ({ itemId, qty }));
}
Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { shoppingList });