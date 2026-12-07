'use strict';
const LANGS = ['en', 'ko', 'zh', 'ja'];

function detectLang(locale) {
  if (!locale) return 'en';
  const base = String(locale).toLowerCase().replace('_', '-').split('-')[0];
  return LANGS.includes(base) ? base : 'en';
}

function createI18n(dicts, lang = 'en') {
  const api = {
    lang: LANGS.includes(lang) ? lang : 'en',
    setLang(l) { api.lang = LANGS.includes(l) ? l : 'en'; },
    t(key, vars) {
      const raw = (dicts[api.lang] && dicts[api.lang][key]) ?? (dicts.en && dicts.en[key]) ?? key;
      if (!vars) return raw;
      return raw.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    },
    // Pick a localized name from {en,ko,zh,ja}, falling back to en.
    name(names) { return (names && (names[api.lang] || names.en)) || ''; },
  };
  return api;
}

function missingKeys(dicts) {
  const en = Object.keys(dicts.en || {});
  const out = {};
  for (const l of LANGS) {
    if (l === 'en') continue;
    out[l] = en.filter((k) => !(dicts[l] && k in dicts[l]));
  }
  return out;
}

Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { LANGS, detectLang, createI18n, missingKeys });