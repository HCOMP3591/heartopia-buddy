'use strict';
const fs = require('fs');
const path = require('path');

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

// Reads the whole data/ folder into one bundle object.
function readBundleFromDir(dir) {
  const bundle = {
    manifest: readJson(path.join(dir, 'manifest.json')),
    plants: readJson(path.join(dir, 'plants.json')),
    recipes: readJson(path.join(dir, 'recipes.json')),
    items: fs.existsSync(path.join(dir, 'items.json')) ? readJson(path.join(dir, 'items.json')) : [],
    pianoLayouts: readJson(path.join(dir, 'piano-layouts.json')),
    palettes: readJson(path.join(dir, 'palette.json')),
    dailyTasks: readJson(path.join(dir, 'daily-tasks.json')),
    canvases: fs.existsSync(path.join(dir, 'canvases.json')) ? readJson(path.join(dir, 'canvases.json')) : { groups: [] },
    collections: {},
    i18n: {},
  };
  const cdir = path.join(dir, 'collection');
  if (fs.existsSync(cdir)) {
    for (const f of fs.readdirSync(cdir).filter((x) => x.endsWith('.json')).sort()) {
      bundle.collections[f.replace(/\.json$/, '')] = readJson(path.join(cdir, f));
    }
  }
  const idir = path.join(dir, 'i18n');
  for (const f of fs.readdirSync(idir).filter((x) => x.endsWith('.json'))) {
    bundle.i18n[f.replace(/\.json$/, '')] = readJson(path.join(idir, f));
  }
  return bundle;
}
module.exports = { readBundleFromDir };
