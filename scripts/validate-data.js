'use strict';
const path = require('path');
const { readBundleFromDir } = require('../src/main/bundle');
const { validateData } = require('../src/core/dataSchema');
const { missingKeys } = require('../src/core/i18n');

const dir = path.join(__dirname, '..', 'data');
const bundle = readBundleFromDir(dir);
const r = validateData(bundle);
const miss = missingKeys(bundle.i18n);
let bad = !r.ok;
r.errors.forEach((e) => console.error('data:', e));
for (const [l, keys] of Object.entries(miss)) {
  if (keys.length) { bad = true; console.error(`i18n ${l} missing:`, keys.join(', ')); }
}
if (bad) process.exit(1);
console.log('data OK, version', bundle.manifest.dataVersion);
