'use strict';
// Expand selected recipes (and nested recipe ingredients) into raw item totals.
// Returns the raw items to gather and the intermediate dishes to cook first.
function planRecipes(recipes, selection) {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const raw = new Map();
  const cook = new Map();
  const add = (id, qty, path) => {
    const r = byId.get(id);
    if (!r || path.includes(id) || path.length > 8) return;
    for (const ing of r.ingredients || []) {
      const q = ing.qty * qty;
      if (byId.has(ing.item)) {
        if (path.includes(ing.item) || ing.item === id) continue;
        cook.set(ing.item, (cook.get(ing.item) || 0) + q);
        add(ing.item, q, [...path, id]);
      } else {
        raw.set(ing.item, (raw.get(ing.item) || 0) + q);
      }
    }
  };
  for (const s of selection) add(s.id, s.qty, []);
  return {
    raw: [...raw.entries()].map(([itemId, qty]) => ({ itemId, qty })),
    cook: [...cook.entries()].map(([recipeId, qty]) => ({ recipeId, qty })),
  };
}

function shoppingList(recipes, selection) {
  return planRecipes(recipes, selection).raw;
}

Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { shoppingList, planRecipes });
