const test = require('node:test');
const assert = require('node:assert');
const { createI18n, detectLang, missingKeys } = require('../src/core/i18n');

const dicts = {
  en: { hello: 'Hello {name}', only_en: 'English only' },
  ko: { hello: '안녕 {name}' },
  zh: {}, ja: {},
};

test('t translates and interpolates', () => {
  const i = createI18n(dicts, 'ko');
  assert.strictEqual(i.t('hello', { name: 'A' }), '안녕 A');
});
test('t falls back to en, then to key never raw-empty', () => {
  const i = createI18n(dicts, 'ko');
  assert.strictEqual(i.t('only_en'), 'English only');
  assert.strictEqual(i.t('nope'), 'nope');
});
test('setLang switches', () => {
  const i = createI18n(dicts, 'en');
  i.setLang('ko');
  assert.strictEqual(i.lang, 'ko');
  i.setLang('xx');
  assert.strictEqual(i.lang, 'en');
});
test('detectLang', () => {
  assert.strictEqual(detectLang('ko-KR'), 'ko');
  assert.strictEqual(detectLang('zh-TW'), 'zh');
  assert.strictEqual(detectLang('ja_JP'), 'ja');
  assert.strictEqual(detectLang('fr'), 'en');
  assert.strictEqual(detectLang(undefined), 'en');
});
test('missingKeys lists keys absent per language', () => {
  const m = missingKeys(dicts);
  assert.deepStrictEqual(m.ko, ['only_en']);
  assert.deepStrictEqual(m.zh.sort(), ['hello', 'only_en']);
});
