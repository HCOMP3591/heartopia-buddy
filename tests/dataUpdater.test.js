const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadData } = require('../src/main/dataUpdater');
const { readBundleFromDir } = require('../src/main/bundle');

const bundledDir = path.join(__dirname, '..', 'data');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hb-'));
const base = readBundleFromDir(bundledDir);
const newer = () => {
  const b = JSON.parse(JSON.stringify(base));
  b.manifest.dataVersion = base.manifest.dataVersion + 1;
  b.plants = [{ id: 'p-new', names: { en: 'New Plant' } }];
  b.recipes = []; b.items = []; b.collections = {};
  return b;
};
const respond = (map) => async (url) => {
  const key = Object.keys(map).find((k) => url.endsWith(k));
  if (!key) throw new Error('offline');
  const v = map[key];
  if (v instanceof Error) throw v;
  return { ok: true, json: async () => JSON.parse(JSON.stringify(v)) };
};

test('offline falls back to bundled and never rejects', async () => {
  const r = await loadData({ bundledDir, cacheDir: tmp(), baseUrl: 'https://x', fetchImpl: respond({}) });
  assert.strictEqual(r.source, 'bundled');
  assert.strictEqual(r.bundle.manifest.dataVersion, base.manifest.dataVersion);
});

test('newer valid remote data replaces bundled and is cached', async () => {
  const cacheDir = tmp();
  const nb = newer();
  const f = respond({ '/manifest.json': nb.manifest, '/bundle.json': nb });
  const r = await loadData({ bundledDir, cacheDir, baseUrl: 'https://x', fetchImpl: f });
  assert.strictEqual(r.source, 'remote');
  assert.strictEqual(r.bundle.plants[0].id, 'p-new');
  const r2 = await loadData({ bundledDir, cacheDir, baseUrl: 'https://x', fetchImpl: respond({}) });
  assert.strictEqual(r2.source, 'cache');
  assert.strictEqual(r2.bundle.plants[0].id, 'p-new');
});

test('corrupt remote bundle is rejected', async () => {
  const nb = newer();
  nb.plants = [{ id: 'dup', names: { en: 'a' } }, { id: 'dup', names: { en: 'b' } }];
  const f = respond({ '/manifest.json': nb.manifest, '/bundle.json': nb });
  const r = await loadData({ bundledDir, cacheDir: tmp(), baseUrl: 'https://x', fetchImpl: f });
  assert.strictEqual(r.source, 'bundled');
});

test('schema-newer remote data is ignored and flagged', async () => {
  const nb = newer();
  nb.manifest.schema = 99;
  const f = respond({ '/manifest.json': nb.manifest, '/bundle.json': nb });
  const r = await loadData({ bundledDir, cacheDir: tmp(), baseUrl: 'https://x', fetchImpl: f });
  assert.strictEqual(r.source, 'bundled');
  assert.strictEqual(r.needsAppUpdate, true);
});

test('corrupt cache file falls back to bundled', async () => {
  const cacheDir = tmp();
  fs.writeFileSync(path.join(cacheDir, 'bundle.json'), '{not json');
  const r = await loadData({ bundledDir, cacheDir, baseUrl: 'https://x', fetchImpl: respond({}) });
  assert.strictEqual(r.source, 'bundled');
});

test('hung fetch times out instead of blocking startup', async () => {
  const f = () => new Promise(() => {});
  const t0 = Date.now();
  const r = await loadData({ bundledDir, cacheDir: tmp(), baseUrl: 'https://x', fetchImpl: f, timeoutMs: 50 });
  assert.strictEqual(r.source, 'bundled');
  assert.ok(Date.now() - t0 < 2000);
});
