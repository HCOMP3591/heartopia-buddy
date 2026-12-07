'use strict';
const SCHEMA_VERSION = 1;

function checkEntries(list, label, ids, errors) {
  if (!Array.isArray(list)) { errors.push(`${label}: must be an array`); return; }
  for (const e of list) {
    if (!e || typeof e.id !== 'string' || !e.id) { errors.push(`${label}: entry without id`); continue; }
    if (ids.has(e.id)) errors.push(`${label}: duplicate id ${e.id}`);
    ids.add(e.id);
    if (!e.names || typeof e.names.en !== 'string' || !e.names.en) {
      errors.push(`${label}: ${e.id} missing names.en`);
    }
  }
}

function validateData(bundle) {
  const errors = [];
  const m = bundle && bundle.manifest;
  if (!m || typeof m.schema !== 'number') {
    errors.push('manifest.schema missing');
  } else if (m.schema > SCHEMA_VERSION) {
    errors.push(`schema ${m.schema} is newer than supported ${SCHEMA_VERSION}`);
  }
  const ids = new Set();
  checkEntries(bundle && bundle.plants, 'plants', ids, errors);
  if (bundle && bundle.items) checkEntries(bundle.items, 'items', ids, errors);
  for (const [cat, list] of Object.entries((bundle && bundle.collections) || {})) {
    checkEntries(list, `collections.${cat}`, ids, errors);
  }
  const recipeIds = new Set();
  checkEntries(bundle && bundle.recipes, 'recipes', recipeIds, errors);
  for (const r of (bundle && bundle.recipes) || []) {
    for (const ing of r.ingredients || []) {
      if (!ids.has(ing.item) && !recipeIds.has(ing.item)) {
        errors.push(`recipes: ${r.id} uses unknown item ${ing.item}`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { SCHEMA_VERSION, validateData });