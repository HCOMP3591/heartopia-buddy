'use strict';
const fs = require('fs');
const path = require('path');
const { readBundleFromDir } = require('./bundle');
const { validateData, SCHEMA_VERSION } = require('../core/dataSchema');

const withTimeout = (p, ms) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

function readCache(cacheDir) {
  try {
    const b = JSON.parse(fs.readFileSync(path.join(cacheDir, 'bundle.json'), 'utf8'));
    return validateData(b).ok ? b : null;
  } catch { return null; }
}

// Never rejects. Returns { bundle, source: 'bundled'|'cache'|'remote', needsAppUpdate? }.
async function loadData({ bundledDir, cacheDir, baseUrl, fetchImpl, timeoutMs = 4000 }) {
  let best = { bundle: readBundleFromDir(bundledDir), source: 'bundled' };
  const cached = cacheDir && readCache(cacheDir);
  if (cached && cached.manifest.dataVersion > best.bundle.manifest.dataVersion) {
    best = { bundle: cached, source: 'cache' };
  }
  if (!fetchImpl || !baseUrl) return best;
  try {
    const mres = await withTimeout(fetchImpl(`${baseUrl}/manifest.json`), timeoutMs);
    if (!mres.ok) return best;
    const manifest = await mres.json();
    if (manifest.schema > SCHEMA_VERSION) return { ...best, needsAppUpdate: true };
    if (!(manifest.dataVersion > best.bundle.manifest.dataVersion)) return best;
    const bres = await withTimeout(fetchImpl(`${baseUrl}/bundle.json`), timeoutMs);
    if (!bres.ok) return best;
    const remote = await bres.json();
    if (!validateData(remote).ok) return best;
    if (cacheDir) {
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(path.join(cacheDir, 'bundle.json'), JSON.stringify(remote));
    }
    return { bundle: remote, source: 'remote' };
  } catch {
    return best;
  }
}

module.exports = { loadData };
