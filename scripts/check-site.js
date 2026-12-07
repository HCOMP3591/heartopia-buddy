'use strict';
// Loads the download page in headless Chromium and checks language switching + layout. Needs `playwright` installed.
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..', 'site');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
const srv = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', types[path.extname(p)] || 'application/octet-stream');
  res.end(fs.readFileSync(p));
});

(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  const expectH1 = { en: /cozy little helper/i, ko: /포근한 작은 친구/, zh: /温暖小助手/, ja: /ほっこり小さな相棒/ };
  for (const [name, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 800 }]]) {
    const page = await browser.newPage({ viewport: vp });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/api\.github|ERR_/.test(m.text()) && errors.push(m.text()));
    const bad = [];
    page.on('response', (r) => { if (r.status() >= 400) bad.push(r.url()); });
    await page.goto(url);
    assert.strictEqual(await page.evaluate(() => document.documentElement.lang), 'en', 'English by default');
    for (const lang of ['ko', 'zh', 'ja', 'en']) {
      await page.click(`.langs button[data-lang="${lang}"]`);
      assert.match(await page.textContent('h1'), expectH1[lang], `${name} h1 in ${lang}`);
      assert.ok((await page.getAttribute('#shot-hero', 'src')).includes(`img/${lang}-`), 'screenshot follows language');
      const missing = await page.evaluate(() => [...document.querySelectorAll('[data-i18n]')].filter((e) => !e.textContent.trim()).map((e) => e.dataset.i18n));
      assert.deepStrictEqual(missing, [], `no empty strings in ${lang}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `${name}/${lang} has horizontal overflow ${overflow}px`);
    }
    await page.click('.langs button[data-lang="ko"]');
    await page.reload();
    assert.strictEqual(await page.evaluate(() => document.documentElement.lang), 'ko', 'choice is remembered');
    const broken = await page.evaluate(() => [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src));
    assert.deepStrictEqual(broken, [], 'all images load');
    assert.deepStrictEqual(bad, [], 'no failed requests');
    assert.deepStrictEqual(errors, [], 'no page errors');
    console.log(`  ✓ ${name}: 4 languages, remembered choice, no overflow, images load`);
    await page.close();
  }
  await browser.close(); srv.close();
  console.log('SITE OK');
})().catch((e) => { console.error(e); process.exit(1); });
