'use strict';
// Writes <out>/manifest.json and <out>/bundle.json for GitHub Pages.
const fs = require('fs');
const path = require('path');
const { readBundleFromDir } = require('../src/main/bundle');
const out = process.argv[2];
if (!out) { console.error('usage: build-bundle.js <outDir>'); process.exit(1); }
const bundle = readBundleFromDir(path.join(__dirname, '..', 'data'));
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(bundle.manifest));
fs.writeFileSync(path.join(out, 'bundle.json'), JSON.stringify(bundle));
console.log('wrote bundle v' + bundle.manifest.dataVersion);
