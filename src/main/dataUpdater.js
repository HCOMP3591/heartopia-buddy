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

// Newer app builds may ship UI strings that remote data doesn't have yet: keep the bundled ones as a fallback.
function withBundledStrings(bundle, bundled) {
  const i18n = {};
  for (const l of new Set([...Object.keys(bundled.i18n || {}), ...Object.keys(bundle.i18n || {})])) {
    i18n[l] = { ...(bundled.i18n || {})[l], ...(bundle.i18n || {})[l] };
  }
  return { ...bundle, i18n };
}

// Never rejects. Returns { bundle, source: 'bundled'|'cache'|'remote', needsAppUpdate? }.
async function loadData({ bundledDir, cacheDir, baseUrl, fetchImpl, timeoutMs = 4000 }) {
  const bundled = readBundleFromDir(bundledDir);
  let best = { bundle: bundled, source: 'bundled' };
  const cached = cacheDir && readCache(cacheDir);
  if (cached && cached.manifest.dataVersion > best.bundle.manifest.dataVersion) {
    best = { bundle: withBundledStrings(cached, bundled), source: 'cache' };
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
    return { bundle: withBundledStrings(remote, bundled), source: 'remote' };
  } catch {
    return best;
  }
}

module.exports = { loadData };
