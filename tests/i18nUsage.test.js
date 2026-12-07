const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { missingKeys } = require('../src/core/i18n');

const dir = path.join(__dirname, '..', 'data', 'i18n');
const dicts = Object.fromEntries(fs.readdirSync(dir).map((f) => [f.replace('.json', ''), JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))]));

function files(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
}

test('all four languages have every key', () => {
  const m = missingKeys(dicts);
  for (const [l, keys] of Object.entries(m)) assert.deepStrictEqual(keys, [], `${l} is missing keys`);
});

test('every t("key") used in the renderer exists in en.json', () => {
  const used = new Set();
  for (const f of files(path.join(__dirname, '..', 'src', 'renderer'))) {
    const s = fs.readFileSync(f, 'utf8');
    for (const m of s.matchAll(/\bt\('([a-zA-Z0-9_.]+)'/g)) if (!m[1].endsWith('.')) used.add(m[1]);
    for (const m of s.matchAll(/'(collection\.show)\.' \+/g)) ['all', 'missing', 'found'].forEach((x) => used.add(`${m[1]}.${x}`));
  }
  const missing = [...used].filter((k) => !(k in dicts.en));
  assert.deepStrictEqual(missing, []);
});
