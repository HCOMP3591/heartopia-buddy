'use strict';
const path = require('path');
const { app, BrowserWindow, globalShortcut, ipcMain, screen, shell, Tray, Menu, nativeImage } = require('electron');
const pkg = require('../../package.json');
const { createStore } = require('./store');
const { createInput } = require('./input');
const { loadData } = require('./dataUpdater');
const { createSequencer } = require('../core/sequencer');
const { isNewer } = require('../core/version');
const { preciseSleep } = require('../core/sleep');

const CFG = pkg.heartopia || {};
const SMOKE = process.argv.includes('--smoke-test');
const isPlaceholder = (s) => !s || /OWNER/.test(s);

if (process.env.HB_USER_DATA) app.setPath('userData', process.env.HB_USER_DATA);
if (!process.env.HB_E2E_SCRIPT && !app.requestSingleInstanceLock()) app.quit();

let win = null, guideWin = null, tray = null, store = null, input = null;
let sequencer = null, collapsedPrev = null, clickThrough = false;

const DEFAULT_KEYS = { toggle: 'F8', stop: 'F9', click: 'F10' };

function emit(name, payload) {
  if (win && !win.isDestroyed()) win.webContents.send('hb:event', name, payload);
}

function createWindow() {
  const b = store.get('bounds', { width: 440, height: 660 });
  win = new BrowserWindow({
    width: b.width, height: b.height, x: b.x, y: b.y,
    minWidth: 360, minHeight: 420,
    frame: false, transparent: true, hasShadow: false,
    alwaysOnTop: true, skipTaskbar: false, show: false, resizable: true,
    backgroundColor: '#00000000',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  if (!process.env.HB_OFFSCREEN) win.setOpacity(store.get('opacity', 0.96));
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Dev/test runs: keep the window invisible and out of the way (screenshots still work).
  if (process.env.HB_OFFSCREEN) win.once('ready-to-show', () => { win.setSkipTaskbar(true); win.setAlwaysOnTop(false); win.setIgnoreMouseEvents(true); win.setOpacity(0); win.showInactive(); });
  else win.once('ready-to-show', () => { win.show(); });
  win.webContents.on('did-finish-load', () => {
    if (SMOKE) setTimeout(() => app.exit(0), 500);
  });
  const saveBounds = () => { if (!collapsedPrev && !win.isDestroyed()) store.set('bounds', win.getBounds()); };
  win.on('moved', saveBounds); win.on('resized', saveBounds);
  win.on('closed', () => { win = null; });
}

function setClickThrough(on) {
  clickThrough = !!on;
  if (win) win.setIgnoreMouseEvents(clickThrough, { forward: true });
  emit('clickThrough', clickThrough);
}

function registerShortcuts(keys) {
  globalShortcut.unregisterAll();
  const k = { ...DEFAULT_KEYS, ...keys };
  const tryReg = (acc, fn) => { try { globalShortcut.register(acc, fn); } catch { /* invalid accelerator */ } };
  tryReg(k.toggle, () => {
    if (!win) return;
    if (win.isVisible()) win.hide(); else { win.show(); setClickThrough(false); }
  });
  tryReg(k.stop, () => { if (sequencer) sequencer.stop(); emit('stopped'); });
  tryReg(k.click, () => setClickThrough(!clickThrough));
}

// dip<->physical conversion exists on Windows only; elsewhere (dev/test) treat as identity.
const toPhysical = (p) => { try { return screen.dipToScreenPoint(p) || p; } catch { return p; } };
const toDip = (p) => { try { return screen.screenToDipPoint(p) || p; } catch { return p; } };

// HB_OFFSCREEN (tests/screenshots): helper windows still load but never appear on screen.
const OFFSCREEN = !!process.env.HB_OFFSCREEN;

function pickPoint(hint) {
  return new Promise((resolve) => {
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const w = new BrowserWindow({
      x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
      frame: false, transparent: true, alwaysOnTop: !OFFSCREEN, skipTaskbar: true, hasShadow: false, resizable: false, show: !OFFSCREEN,
      webPreferences: { sandbox: true, contextIsolation: true },
    });
    if (!OFFSCREEN) w.setAlwaysOnTop(true, 'screen-saver');
    const safe = String(hint || '').replace(/[<>&]/g, '');
    const html = `<html><body style="margin:0;cursor:crosshair;background:rgba(255,240,230,.28);font-family:sans-serif">
      <div style="position:fixed;top:24px;left:50%;transform:translateX(-50%);background:#fff7ef;color:#6b4a3a;padding:12px 22px;border-radius:18px;font-size:18px;box-shadow:0 4px 18px rgba(0,0,0,.2)">${safe} (Esc)</div>
      <script>addEventListener('click',e=>{document.title='PICK:'+e.screenX+','+e.screenY});
      addEventListener('keydown',e=>{if(e.key==='Escape')document.title='CANCEL'})</script></body></html>`;
    let done = false;
    const finish = (v) => { if (done) return; done = true; if (!w.isDestroyed()) w.destroy(); resolve(v); };
    w.webContents.on('page-title-updated', (_e, title) => {
      if (title.startsWith('PICK:')) {
        const [x, y] = title.slice(5).split(',').map(Number);
        finish(toPhysical({ x, y }));
      } else if (title === 'CANCEL') finish(null);
    });
    w.on('closed', () => finish(null));
    w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    if (!OFFSCREEN) w.focus();
  });
}

function showGuide({ rect, dataUrl, opacity = 0.55 }) {
  hideGuide();
  const tl = toDip({ x: rect.x0, y: rect.y0 });
  const br = toDip({ x: rect.x1, y: rect.y1 });
  guideWin = new BrowserWindow({
    x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y,
    frame: false, transparent: true, alwaysOnTop: !OFFSCREEN, skipTaskbar: true, focusable: false, show: !OFFSCREEN,
    hasShadow: false, resizable: false, webPreferences: { sandbox: true },
  });
  if (!OFFSCREEN) guideWin.setAlwaysOnTop(true, 'screen-saver');
  guideWin.setIgnoreMouseEvents(true);
  const html = `<html><body style="margin:0;overflow:hidden;background:transparent">
    <img src="${dataUrl}" style="width:100vw;height:100vh;image-rendering:pixelated;opacity:${opacity}"></body></html>`;
  guideWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
}
function hideGuide() { if (guideWin && !guideWin.isDestroyed()) guideWin.destroy(); guideWin = null; }

function wireIpc() {
  ipcMain.handle('store:get', (_e, k, d) => store.get(k, d));
  ipcMain.handle('store:set', (_e, k, v) => { store.set(k, v); });
  ipcMain.handle('data:get', async () => {
    const baseUrl = process.env.HB_DATA_URL || (isPlaceholder(CFG.dataBaseUrl) ? null : CFG.dataBaseUrl);
    const r = await loadData({
      bundledDir: path.join(__dirname, '..', '..', 'data'),
      cacheDir: path.join(app.getPath('userData'), 'data-cache'),
      baseUrl, fetchImpl: baseUrl ? (u) => fetch(u, { cache: 'no-store' }) : null,
    });
    return { bundle: r.bundle, source: r.source, needsAppUpdate: !!r.needsAppUpdate, appVersion: app.getVersion() };
  });
  ipcMain.handle('app:checkUpdate', async () => {
    if (!process.env.HB_RELEASE_API && isPlaceholder(CFG.repo)) return null;
    try {
      const res = await fetch(process.env.HB_RELEASE_API || `https://api.github.com/repos/${CFG.repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
      if (!res.ok) return null;
      const j = await res.json();
      return isNewer(j.tag_name, app.getVersion()) ? { version: j.tag_name.replace(/^v/, ''), url: j.html_url } : null;
    } catch { return null; }
  });
  ipcMain.handle('app:openExternal', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('overlay:setClickThrough', (_e, on) => setClickThrough(on));
  ipcMain.handle('overlay:setOpacity', (_e, v) => { const o = Math.min(1, Math.max(0.3, +v || 1)); store.set('opacity', o); if (win && !process.env.HB_OFFSCREEN) win.setOpacity(o); });
  ipcMain.handle('overlay:setShortcuts', (_e, keys) => { store.set('shortcuts', keys); registerShortcuts(keys); });
  ipcMain.handle('overlay:collapse', (_e, on) => {
    if (!win) return;
    if (on && !collapsedPrev) { collapsedPrev = win.getBounds(); win.setMinimumSize(1, 1); win.setBounds({ ...collapsedPrev, width: 76, height: 76 }); }
    else if (!on && collapsedPrev) { win.setMinimumSize(360, 420); win.setBounds(collapsedPrev); collapsedPrev = null; }
  });
  let clockOffset = 0;
  ipcMain.handle('clock:sync', async () => {
    const r = await require('./ntp').syncClock();
    if (r) clockOffset = r.offsetMs;
    return r;
  });
  ipcMain.handle('clock:now', () => Date.now() + clockOffset);
  ipcMain.handle('input:run', async (_e, items, opts = {}) => {
    if (sequencer) sequencer.stop();
    // Ensemble: start at an agreed internet-time moment. Shift every item by the wait so stop() still works while waiting.
    if (opts.startAt) {
      const wait = Math.max(0, opts.startAt + (opts.offsetMs || 0) - (Date.now() + clockOffset));
      items = items.map((it) => ({ ...it, atMs: it.atMs + wait * (opts.speed || 1) }));
    }
    sequencer = createSequencer({
      now: () => performance.now(), sleep: preciseSleep, exec: (it) => input.exec(it), cleanup: () => input.releaseAll(),
    });
    const mine = sequencer;
    const res = await mine.run(items, { speed: opts.speed || 1, onProgress: (d, t) => emit('progress', { done: d, total: t }) });
    input.releaseAll();
    if (sequencer === mine) sequencer = null;
    emit('finished', res);
    return res;
  });
  ipcMain.handle('input:stop', () => { if (sequencer) sequencer.stop(); });
  ipcMain.handle('screen:pickPoint', (_e, hint) => pickPoint(hint));
  ipcMain.handle('guide:show', (_e, payload) => showGuide(payload));
  ipcMain.handle('guide:hide', () => hideGuide());
  let transcribing = false;
  ipcMain.handle('audio:transcribe', async (_e, samples) => {
    if (transcribing) throw new Error('busy');
    transcribing = true;
    try {
      const { transcribe } = require('./transcribe');
      let last = -1;
      return await transcribe(samples, (p) => {
        const pct = Math.floor(p * 100);
        if (pct !== last) { last = pct; emit('transcribeProgress', { done: pct, total: 100 }); }
      });
    } finally { transcribing = false; }
  });
}

app.whenReady().then(() => {
  store = createStore(path.join(app.getPath('userData'), 'userdata.json'));
  if (process.env.HB_E2E_SCRIPT) {
    globalThis.__hbInputLog = [];
    input = createInput({
      key: (sc, up) => globalThis.__hbInputLog.push({ t: 'key', sc, up }),
      mouseMove: (x, y) => globalThis.__hbInputLog.push({ t: 'move', x, y }),
      mouseButton: (up) => globalThis.__hbInputLog.push({ t: 'btn', up }),
    });
  } else {
    input = createInput();
  }
  wireIpc();
  createWindow();
  registerShortcuts(store.get('shortcuts', DEFAULT_KEYS));
  try {
    const icon = nativeImage.createFromPath(path.join(__dirname, '..', '..', 'build', 'icon.png')).resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setToolTip('Heartopia Buddy');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Show / Hide', click: () => { if (win) (win.isVisible() ? win.hide() : win.show()); } },
      { label: 'Quit', click: () => app.quit() },
    ]));
    tray.on('click', () => { if (win) (win.isVisible() ? win.hide() : win.show()); });
  } catch { /* tray is optional */ }
  if (SMOKE) setTimeout(() => app.exit(2), 20000);
  if (process.env.HB_SHOT_DIR) win.webContents.once('did-finish-load', () => runShots(process.env.HB_SHOT_DIR));
  if (process.env.HB_E2E_SCRIPT) {
    win.webContents.once('did-finish-load', async () => {
      let code = 0;
      try {
        await require(process.env.HB_E2E_SCRIPT)({
          win, store, app, setClickThrough,
          inputLog: () => globalThis.__hbInputLog,
          reload: () => new Promise((r) => { win.webContents.once('did-finish-load', () => setTimeout(r, 400)); win.webContents.reload(); }),
        });
      } catch (e) { console.log('E2E FAILED:', e && e.stack ? e.stack : e); code = 1; }
      store.flush(); app.exit(code);
    });
  }
});


// Developer-only: render every tab in every language to PNGs (used for visual checks).
// Sample house plan for the build-tab screenshot.
function shotPlan(lang) {
  const N = {
    en: ['Seaside cottage', 'Wooden chair', 'Rose lamp', 'Stone fountain', 'Blue wallpaper', 'Oak table'],
    ko: ['바닷가 오두막', '나무 의자', '장미 램프', '돌 분수', '파란 벽지', '참나무 테이블'],
    zh: ['海边小屋', '木椅', '玫瑰灯', '石喷泉', '蓝色壁纸', '橡木桌'],
    ja: ['海辺のコテージ', '木の椅子', 'バラのランプ', '石の噴水', '青い壁紙', 'オークのテーブル'],
  }[lang] || [];
  const it = (id, i, qty, have, skip) => ({ id, name: N[i], qty, have, skip });
  return { cur: 'p1', seg: 'items', plans: [{ id: 'p1', name: N[0], steps: [],
    items: [it('a', 1, 4, 4, false), it('b', 2, 2, 1, false), it('d', 4, 6, 2, false), it('e', 5, 1, 1, false), it('c', 3, 1, 0, true)] }] };
}

async function runShots(dir) {
  const fs = require('fs');
  fs.mkdirSync(dir, { recursive: true });
  const wc = win.webContents;
  wc.on('console-message', (e, level, msg) => { const m = e.message || msg; const lv = e.level ?? level; if (lv === 'error' || lv === 'warning' || lv >= 2) console.log('[renderer]', m); });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const reload = () => new Promise((r) => { wc.once('did-finish-load', () => setTimeout(r, 500)); wc.reload(); });
  const langs = (process.env.HB_SHOT_LANGS || 'en').split(',');
  const tabs = (process.env.HB_SHOT_TABS || 'tasks,collection,piano,pixel,build,settings').split(',');
  win.setSize(440, 700);
  for (const lang of langs) {
    for (const tab of tabs) {
      store.set('lang', lang); store.set('tab', tab);
      if (tab === 'build') store.set('build', shotPlan(lang));
      await reload();
      if (tab === 'pixel') {
        await wc.executeJavaScript(`(async () => {
          const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
          const grd = g.createLinearGradient(0,0,128,128); grd.addColorStop(0,'#ff8fa3'); grd.addColorStop(1,'#ffd166');
          g.fillStyle = grd; g.beginPath(); g.moveTo(64,112); g.bezierCurveTo(-20,60,30,0,64,40); g.bezierCurveTo(98,0,148,60,64,112); g.fill();
          const blob = await new Promise((r) => c.toBlob(r)); const dt = new DataTransfer(); dt.items.add(new File([blob], 'heart.png', { type: 'image/png' }));
          const inp = document.querySelector('input[type=file]'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
        })()`);
        await wait(600);
      }
      if (tab === 'piano') {
        await wc.executeJavaScript(`(async () => {
          const vlq = (n) => { const o = [n & 127]; while ((n >>= 7)) o.unshift((n & 127) | 128); return o; };
          const ev = []; [60,64,67,72,67,64].forEach((n, i) => { ev.push(...vlq(i ? 0 : 0), 0x90, n, 90, ...vlq(240), 0x80, n, 0); });
          const trk = [...ev, 0, 0xff, 0x2f, 0];
          const u32 = (n) => [(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];
          const bytes = Uint8Array.from([0x4d,0x54,0x68,0x64,0,0,0,6,0,0,0,1,1,0xe0,0x4d,0x54,0x72,0x6b,...u32(trk.length),...trk]);
          const dt = new DataTransfer(); dt.items.add(new File([bytes], 'twinkle.mid'));
          const inp = document.querySelector('input[type=file]'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
        })()`);
        await wait(400);
      }
      const img = await wc.capturePage();
      fs.writeFileSync(path.join(dir, `${lang}-${tab}.png`), img.toPNG());
    }
  }
  app.exit(0);
}

app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });
app.on('will-quit', () => { globalShortcut.unregisterAll(); if (store) store.flush(); });
app.on('window-all-closed', () => app.quit());
