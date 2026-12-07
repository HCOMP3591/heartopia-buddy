'use strict';
// Runs inside the Electron main process (see scripts/run-e2e.sh). Drives the real UI and asserts on results.
const assert = require('node:assert');

module.exports = async function e2e({ win, store, inputLog, reload, setClickThrough }) {
  const wc = win.webContents;
  const errors = [];
  wc.on('console-message', (e, level, msg) => { const lv = e.level ?? level; if (lv === 'error' || lv === 3) errors.push(e.message || msg); });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => wc.executeJavaScript(`(async()=>{${code}})()`);
  const waitFor = async (code, ms = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await js(`return !!(${code})`)) return; await wait(100); }
    throw new Error('timeout waiting for: ' + code);
  };
  const clickTab = async (i) => { await js(`document.querySelectorAll('.tab')[${i}].click()`); await wait(300); };
  const step = (n) => console.log('  ✓', n);

  // 1. boot
  await waitFor("document.querySelector('.tabs')");
  assert.strictEqual(await js("return document.querySelectorAll('.tab').length"), 5);
  assert.match(await js("return document.querySelector('.name').textContent"), /Heartopia Buddy/);
  step('boots with 5 tabs in English');

  // 2. tasks
  await js("document.querySelector('.todo input').click()");
  await wait(500);
  assert.ok(Object.keys(store.get('taskChecks', {})).length === 1);
  await js("const i=document.querySelector('input[placeholder=\"Add your own to-do\"]');i.value='Water the garden';[...document.querySelectorAll('.btn')].find(b=>b.textContent==='Add').click()");
  await wait(300);
  assert.ok(await js("return document.body.textContent.includes('Water the garden')"));
  await js("document.querySelector('input[type=number]').value=5;[...document.querySelectorAll('.btn')].find(b=>b.textContent==='Start').click()");
  await wait(300);
  assert.strictEqual(store.get('timers', []).length, 1);
  step('tasks: check, custom to-do, timer');
  await reload();
  assert.ok(await js("return document.querySelector('.todo.done')"), 'checked state survives restart');
  step('tasks persist across reload');

  // 3. collection
  await clickTab(1);
  await waitFor("document.querySelector('.item')");
  const fishCount = await js("[...document.querySelectorAll('.chip')].find(c=>c.textContent==='Fish').click(); await new Promise(r=>setTimeout(r,200)); return document.querySelectorAll('.item').length");
  assert.ok(fishCount > 100, 'fish list shows ' + fishCount);
  await js("document.querySelector('.item input').click()");
  await wait(300);
  assert.strictEqual(Object.keys(store.get('found', {})).length, 1);
  await js("const s=document.querySelector('input[type=text]');s.value='tuna';s.dispatchEvent(new Event('input'))");
  await wait(300);
  const filtered = await js("return document.querySelectorAll('.item').length");
  assert.ok(filtered > 0 && filtered < 10, 'search narrows list: ' + filtered);
  await js("[...document.querySelectorAll('.chip')].find(c=>c.textContent==='Recipes').click(); await new Promise(r=>setTimeout(r,200));const s=document.querySelector('input[type=text]');s.value='pie';s.dispatchEvent(new Event('input'))");
  await wait(300);
  await js("document.querySelector('.btn.mint').click()");
  await wait(300);
  assert.ok(await js("return document.body.textContent.includes('You need')"), 'shopping list appears');
  step('collection: filter, found, search, recipe shopping list');

  // 4. piano (auto mode with logging input backend)
  const midi = `const vlq=n=>{const o=[n&127];while((n>>=7))o.unshift((n&127)|128);return o};
    const ev=[];[60,64,67,72].forEach(n=>{ev.push(0,0x90,n,90,...vlq(120),0x80,n,0)});const trk=[...ev,0,0xff,0x2f,0];
    const u32=n=>[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];
    const bytes=Uint8Array.from([0x4d,0x54,0x68,0x64,0,0,0,6,0,0,0,1,1,0xe0,0x4d,0x54,0x72,0x6b,...u32(trk.length),...trk]);
    const dt=new DataTransfer();dt.items.add(new File([bytes],'test.mid'));
    const inp=document.querySelector('input[type=file]');inp.files=dt.files;inp.dispatchEvent(new Event('change'));`;
  await clickTab(2);
  await js(midi);
  await waitFor("document.querySelector('.drop').textContent==='test.mid'");
  await js("[...document.querySelectorAll('.btn')].find(b=>b.textContent==='Save to my songs').click()");
  await wait(300);
  assert.strictEqual(store.get('songs', []).length, 1);
  await js("[...document.querySelectorAll('.btn.primary')].find(b=>b.textContent==='Play').click()");
  await waitFor("document.body.textContent.includes('Starting in')", 3000);
  const t0 = Date.now();
  await waitFor("!document.body.textContent.includes('Starting in')", 6000);
  await wait(1500);
  const keys = inputLog().filter((e) => e.t === 'key');
  assert.strictEqual(keys.filter((e) => !e.up).length, 4, 'four key presses');
  assert.strictEqual(keys.filter((e) => e.up).length, 4, 'four key releases');
  assert.ok(Date.now() - t0 > 1500);
  step('piano: load MIDI, save to library, countdown, 4 notes pressed & released');

  // 5. pixel art with auto-draw
  inputLog().length = 0;
  store.set('pixelCols', 6); store.set('pixelRows', 6); store.set('pixelStep', 30); store.set('pixelDither', false);
  await reload();
  await clickTab(3);
  const img = `const c=document.createElement('canvas');c.width=c.height=60;const g=c.getContext('2d');
    g.fillStyle='#ff6b6b';g.fillRect(0,0,30,60);g.fillStyle='#4361ee';g.fillRect(30,0,30,60);
    const blob=await new Promise(r=>c.toBlob(r));const dt=new DataTransfer();dt.items.add(new File([blob],'flag.png',{type:'image/png'}));
    const inp=document.querySelector('input[type=file]');inp.files=dt.files;inp.dispatchEvent(new Event('change'));`;
  await js(img);
  await waitFor("document.querySelectorAll('.swatch').length>=2");
  const nSwatch = await js("return document.querySelectorAll('.swatch').length");
  // calibration data normally comes from clicking on screen; seed it
  const palId = 'placeholder-cozy-24';
  const colors = await js("return [...document.querySelectorAll('.swatch i')].map(i=>i.title||i.style.background)");
  const pal = (await js("return window.hb.getData().then(d=>d.bundle.palettes[0].colors)"));
  const usedHex = await js("return [...document.querySelectorAll('.swatch')].map(s=>s.title)");
  const pos = {}; usedHex.forEach((hex, k) => { const c = pal.find((x) => x.hex === hex); pos[c.id] = { x: 900 + k * 20, y: 800 }; });
  store.set('calib', { rect: { x0: 100, y0: 100, x1: 400, y1: 400 }, colors: { [palId]: pos } });
  await reload(); await clickTab(3);
  await js(img); await waitFor("document.querySelectorAll('.swatch').length>=2");
  await js("[...document.querySelectorAll('.btn.primary')].find(b=>b.textContent==='Auto-draw').click()");
  await waitFor("document.body.textContent.includes('Starting in')", 3000);
  await waitFor("!document.body.textContent.includes('Starting in')", 6000);
  await wait(5000);
  const log = inputLog();
  const downs = log.filter((e) => e.t === 'btn' && !e.up).length;
  const ups = log.filter((e) => e.t === 'btn' && e.up).length;
  assert.strictEqual(downs, ups, 'every press released');
  assert.ok(downs >= 36 + nSwatch, `pixels drawn: ${downs} presses (expected >= ${36 + nSwatch})`);
  const moves = log.filter((e) => e.t === 'move');
  assert.ok(moves.every((m) => (m.x >= 100 && m.x <= 400 && m.y >= 100 && m.y <= 400) || m.y === 800), 'moves stay inside canvas or swatches');
  step(`pixel: image → ${nSwatch} colours → auto-draw sent ${downs} balanced clicks inside the canvas`);

  // 5b. on-screen picking and guide window plumbing
  const { BrowserWindow } = require('electron');
  const png = await js("const c=document.createElement('canvas');c.width=c.height=4;return c.toDataURL('image/png')");
  const picked = wc.executeJavaScript("window.hb.pickPoint('test')");
  await wait(800);
  const picker = BrowserWindow.getAllWindows().find((w) => w !== win);
  assert.ok(picker, 'picker window opened');
  picker.webContents.executeJavaScript("document.title='PICK:120,130'").catch(() => {}); // window closes itself
  const pt = await picked;
  assert.deepStrictEqual({ x: pt.x, y: pt.y }, { x: 120, y: 130 });
  assert.strictEqual(BrowserWindow.getAllWindows().length, 1, 'picker closed after pick');
  const cancelled = wc.executeJavaScript("window.hb.pickPoint('test')");
  await wait(800);
  BrowserWindow.getAllWindows().find((w) => w !== win).webContents.executeJavaScript("document.title='CANCEL'").catch(() => {});
  assert.strictEqual(await cancelled, null);
  await js(`await window.hb.showGuide({ rect: { x0: 50, y0: 50, x1: 250, y1: 250 }, dataUrl: ${JSON.stringify(png)} })`);
  await wait(600);
  assert.strictEqual(BrowserWindow.getAllWindows().length, 2, 'guide window opened');
  await js('await window.hb.hideGuide()');
  await wait(300);
  assert.strictEqual(BrowserWindow.getAllWindows().length, 1, 'guide window closed');
  step('pixel: point picker (pick + cancel) and guide window open/close');

  // 5c. stop button releases everything
  inputLog().length = 0;
  await js("window.hb.runSequence([{atMs:0,op:'key',type:'down',key:'a'},{atMs:0,op:'mouse',action:'down'},{atMs:5000,op:'key',type:'up',key:'a'}],{})");
  await wait(400);
  await js('await window.hb.stopSequence()');
  await wait(400);
  const l2 = inputLog();
  assert.ok(l2.some((e) => e.t === 'key' && e.up), 'held key released on stop');
  assert.ok(l2.some((e) => e.t === 'btn' && e.up), 'held mouse button released on stop');
  step('stop releases held key and mouse button');

  // 6. settings: language + click-through + collapse
  await clickTab(4);
  await js("[...document.querySelectorAll('.chip')].find(c=>c.textContent==='한국어').click()");
  await wait(600);
  assert.match(await js("return document.querySelector('.name').textContent"), /두근두근타운 버디/);
  assert.strictEqual(store.get('lang'), 'ko');
  step('settings: switch to Korean');
  await js("[...document.querySelectorAll('.chip')].find(c=>c.textContent==='日本語').click()");
  await wait(600);
  assert.match(await js("return document.querySelector('.name').textContent"), /ハートピア/);
  await js("[...document.querySelectorAll('.chip')].find(c=>c.textContent==='English').click()");
  await wait(600);

  setClickThrough(true);
  await wait(300);
  assert.ok(await js("return document.body.classList.contains('clickthrough')"));
  setClickThrough(false);
  const before = win.getBounds();
  await js("window.hb.collapse(true); document.body.classList.add('collapsed')");
  await wait(400);
  assert.ok(win.getBounds().width < 120, 'collapsed to a small pill');
  await js("window.hb.collapse(false); document.body.classList.remove('collapsed')");
  await wait(400);
  assert.strictEqual(win.getBounds().width, before.width);
  step('click-through toggles, collapse/expand restores size');

  assert.deepStrictEqual(errors, [], 'no renderer console errors');
  step('no renderer errors');

  // 7. remote data update + new-version notice (local fake servers)
  const http = require('http');
  const { readBundleFromDir } = require('../../src/main/bundle');
  const b = readBundleFromDir(require('path').join(__dirname, '..', '..', 'data'));
  b.manifest.dataVersion += 1;
  b.collections.fish.push({ id: 'fish-e2e-test-fish', names: { en: 'E2E Test Fish', ko: '테스트 물고기' } });
  const srv = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url.endsWith('/manifest.json')) res.end(JSON.stringify(b.manifest));
    else if (req.url.endsWith('/bundle.json')) res.end(JSON.stringify(b));
    else if (req.url.endsWith('/release')) res.end(JSON.stringify({ tag_name: 'v9.9.9', html_url: 'https://example.com/r' }));
    else { res.statusCode = 404; res.end('{}'); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.HB_DATA_URL = `http://127.0.0.1:${srv.address().port}`;
  process.env.HB_RELEASE_API = `http://127.0.0.1:${srv.address().port}/release`;
  store.set('tab', 'collection'); store.set('collCat', 'fish'); store.set('lang', 'en');
  await reload();
  await waitFor("document.body.textContent.includes('9.9.9')", 5000);
  await js("const s=document.querySelector('input[type=text]');s.value='E2E Test';s.dispatchEvent(new Event('input'))");
  await wait(300);
  assert.ok(await js("return document.body.textContent.includes('E2E Test Fish')"), 'remote data shows the new fish');
  await clickTab(4);
  assert.ok(await js("return document.body.textContent.includes('(remote)')"), 'settings says data came from remote');
  // offline next start still has it from the cache
  srv.close(); process.env.HB_DATA_URL = 'http://127.0.0.1:9';
  store.set('tab', 'collection'); await reload();
  await js("const s=document.querySelector('input[type=text]');s.value='E2E Test';s.dispatchEvent(new Event('input'))");
  await wait(300);
  assert.ok(await js("return document.body.textContent.includes('E2E Test Fish')"), 'cached data used when offline');
  step('remote data update, update-available notice, offline cache');
  console.log('E2E PASSED');
};
