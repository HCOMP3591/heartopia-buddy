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
// Window shape: 'classic' (one big panel), 'bar' / 'panel' (top tab bar, closed / open) or 'pill' (hidden to an icon).
let shape = 'classic', drag = null;

const DEFAULT_KEYS = { toggle: 'F8', stop: 'F9', click: 'F10' };

function emit(name, payload) {
  if (win && !win.isDestroyed()) win.webContents.send('hb:event', name, payload);
}

const PILL = 76; // room around the icon for its shadow, so nothing is cut off
function workAreaAt(x, y) { return screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) }).workArea; }
function clampToArea(r) {
  const a = workAreaAt(r.x + r.width / 2, r.y + Math.min(r.height, 40) / 2);
  const width = Math.min(r.width, a.width), height = Math.min(r.height, a.height);
  return { width, height, x: Math.round(Math.min(Math.max(r.x, a.x), a.x + a.width - width)), y: Math.round(Math.min(Math.max(r.y, a.y), a.y + a.height - height)) };
}
// The tab bar is anchored by its top-centre point, so it stays put while the panel opens and closes.
function dockAnchor() {
  const a = screen.getPrimaryDisplay().workArea;
  return store.get('dockAnchor', { cx: a.x + a.width / 2, top: a.y + 6 });
}

function setShape(next, size = {}) {
  if (!win) return;
  const cur = win.getBounds();
  const curCentre = { cx: cur.x + cur.width / 2, top: cur.y };
  let r;
  if (next === 'pill') {
    if (shape === 'classic') collapsedPrev = cur;
    r = shape === 'classic' ? { x: cur.x, y: cur.y, width: PILL, height: PILL } : { x: curCentre.cx - PILL / 2, y: cur.y, width: PILL, height: PILL };
    win.setResizable(false);
  } else if (next === 'classic') {
    const b = collapsedPrev || store.get('bounds', { width: 440, height: 660 });
    r = shape === 'pill' ? { ...b, x: cur.x, y: cur.y } : { ...b, x: b.x ?? cur.x, y: b.y ?? cur.y };
    collapsedPrev = null;
    win.setResizable(true);
  } else {
    const an = shape === 'bar' || shape === 'panel' || shape === 'pill' ? curCentre : dockAnchor();
    const width = Math.round(size.width || cur.width), height = Math.round(size.height || cur.height);
    r = { x: an.cx - width / 2, y: an.top, width, height };
    win.setResizable(next === 'panel');
  }
  const prev = shape;
  shape = next;
  win.setMinimumSize(1, 1);
  win.setMaximumSize(10000, 10000);
  r = clampToArea(r);
  win.setBounds(r);
  if (next === 'classic') win.setMinimumSize(360, 420);
  if (next === 'panel') { win.setMinimumSize(r.width, 220); win.setMaximumSize(r.width, 10000); }
  if (next === 'bar' || next === 'panel') store.set('dockAnchor', { cx: r.x + r.width / 2, top: r.y });
  return { prev, bounds: r };
}

function createWindow() {
  let b = store.get('bounds', { width: 440, height: 660 });
  if (store.get('overlayStyle', 'classic') === 'dock') { // start as the slim bar, no flash of the big panel
    const an = dockAnchor();
    b = { width: 500, height: 72, x: Math.round(an.cx - 250), y: Math.round(an.top) };
    shape = 'bar';
  }
  win = new BrowserWindow({
    width: b.width, height: b.height, x: b.x, y: b.y,
    minWidth: shape === 'bar' ? 1 : 360, minHeight: shape === 'bar' ? 1 : 420,
    frame: false, transparent: true, hasShadow: false,
    alwaysOnTop: true, skipTaskbar: false, show: false, resizable: true,
    backgroundColor: '#00000000',
    icon: path.join(__dirname, '..', '..', 'build', 'icon-256.png'),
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
  const saveBounds = () => {
    if (win.isDestroyed() || drag) return;
    const r = win.getBounds();
    if (shape === 'classic') store.set('bounds', r);
    else if (shape === 'bar' || shape === 'panel') store.set('dockAnchor', { cx: r.x + r.width / 2, top: r.y });
    if (shape === 'panel') emit('panelResized', r.height);
  };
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

// Physical-pixel bounds of a display (Windows scales DIPs per monitor).
function physBounds(d) {
  try { const r = screen.dipToScreenRect(null, d.bounds); if (r && r.width) return r; } catch { /* not Windows */ }
  const s = d.scaleFactor || 1;
  return { x: d.bounds.x * s, y: d.bounds.y * s, width: d.bounds.width * s, height: d.bounds.height * s };
}

// Screenshot of one display at full physical resolution, or null.
async function grabDisplay(d) {
  const { desktopCapturer } = require('electron');
  const pb = physBounds(d);
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: pb.width, height: pb.height } });
  const src = sources.find((s) => String(s.display_id) === String(d.id)) || (sources.length === 1 ? sources[0] : null);
  if (!src || src.thumbnail.isEmpty()) return null;
  return { img: src.thumbnail, pb };
}

// Hide our own windows for a moment so a capture shows only the game.
async function withOverlaysHidden(fn) {
  const wins = [win, guideWin].filter((w) => w && !w.isDestroyed() && w.isVisible());
  const prev = wins.map((w) => w.getOpacity());
  wins.forEach((w) => w.setOpacity(0));
  await new Promise((r) => setTimeout(r, 180));
  try { return await fn(); } finally { wins.forEach((w, i) => { if (!w.isDestroyed()) w.setOpacity(prev[i]); }); }
}

// Pixels of a screen rect (physical px) as BGRA, for checking the drawing against the pattern.
async function captureRect(rect) {
  if (process.env.HB_E2E_SCRIPT && globalThis.__hbFakeCapture) return globalThis.__hbFakeCapture(rect);
  if (OFFSCREEN) return null;
  const c = toDip({ x: (rect.x0 + rect.x1) / 2, y: (rect.y0 + rect.y1) / 2 });
  const d = screen.getDisplayNearestPoint(c);
  return withOverlaysHidden(async () => {
    const g = await grabDisplay(d);
    if (!g) return null;
    const size = g.img.getSize(), k = size.width / g.pb.width;
    const x = Math.round((rect.x0 - g.pb.x) * k), y = Math.round((rect.y0 - g.pb.y) * k);
    const w = Math.round((rect.x1 - rect.x0) * k), h = Math.round((rect.y1 - rect.y0) * k);
    if (w < 2 || h < 2 || x < 0 || y < 0 || x + w > size.width || y + h > size.height) return null;
    const part = g.img.crop({ x, y, width: w, height: h });
    const s = part.getSize();
    return { w: s.width, h: s.height, data: part.toBitmap(), bgra: true };
  });
}

// Small schematic pictures for each setup step (no game art).
function stepDiagram(kind, slot, L = {}) {
  const esc = (s) => String(s || '').replace(/[<>&"]/g, '');
  const pulse = '<animate attributeName="stroke-opacity" values="1;.25;1" dur="1.1s" repeatCount="indefinite"/>';
  if (kind === 'corner1' || kind === 'corner2') {
    const tl = kind === 'corner1';
    const cx = tl ? 40 : 220, cy = tl ? 22 : 118;
    return `<svg width="260" height="140" viewBox="0 0 260 140"><rect x="22" y="6" width="216" height="128" rx="10" fill="#b98b6e"/>
      <rect x="40" y="22" width="180" height="96" fill="#fff" stroke="#e7d5d4"/>
      <text x="130" y="76" text-anchor="middle" font-size="13" fill="#a78672">${esc(L.white)}</text>
      <circle cx="${cx}" cy="${cy}" r="9" fill="none" stroke="#ff3d77" stroke-width="3">${pulse}</circle>
      <circle cx="${cx}" cy="${cy}" r="2.5" fill="#ff3d77"/></svg>`;
  }
  if (kind === 'next' || kind === 'prev') {
    // The game's group strip: one wide block per colour group, current group in the middle.
    const cols = (L.colors && L.colors.length >= 4 ? L.colors : ['#051616', '#EF6E72', '#F98358', '#FEAE3B']).map(esc);
    const target = kind === 'next' ? 2 : 0;
    const names = [L.prev, L.cur, L.next];
    let out = '';
    for (let i = 0; i < 4; i++) {
      const x = 14 + i * 78;
      out += `<rect x="${x}" y="46" width="78" height="64" fill="${cols[i]}"/>`;
      if (i < 3) {
        const on = i === target, c = on ? '#ff3d77' : '#6b4a3a', cx = x + 39;
        out += `<text x="${cx}" y="16" text-anchor="middle" font-size="13" font-weight="${on ? 800 : 600}" fill="${c}">${esc(names[i])}</text>
          <path d="M${cx},22 L${cx},38 M${cx - 5},33 L${cx},39 L${cx + 5},33" fill="none" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/>`;
      }
    }
    const tx = 14 + target * 78;
    out += `<rect x="${tx + 2}" y="48" width="74" height="60" fill="none" stroke="#ff3d77" stroke-width="4" stroke-dasharray="8 5">${pulse}</rect>`;
    return `<svg width="340" height="120" viewBox="0 0 340 120">${out}</svg>`;
  }
  if (kind === 'slot') {
    let cells = '';
    for (let s = 1; s <= 10; s++) {
      const x = 20 + ((s - 1) % 2) * 44, y = 10 + Math.floor((s - 1) / 2) * 30;
      const on = s === slot;
      cells += `<rect x="${x}" y="${y}" width="36" height="24" rx="7" fill="${on ? '#ffd6e2' : '#fff'}" stroke="${on ? '#ff3d77' : '#d9c3b3'}" stroke-width="${on ? 3 : 1.5}">${on ? pulse : ''}</rect>
        <text x="${x + 18}" y="${y + 16}" text-anchor="middle" font-size="12" font-weight="800" fill="${on ? '#d0144d' : '#b9a193'}">${s}</text>`;
    }
    return `<svg width="128" height="164" viewBox="0 0 128 164">${cells}</svg>`;
  }
  return '';
}

// opts: { step, total, kind, slot, from: {x,y} physical, labels }
async function pickPoint(hint, opts = {}) {
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  // A still of the screen feeds the magnifier, so corners can be hit to the pixel.
  let shot = null;
  if (!OFFSCREEN) {
    try {
      const g = await withOverlaysHidden(() => grabDisplay(d));
      if (g) shot = 'data:image/jpeg;base64,' + g.img.toJPEG(88).toString('base64');
    } catch { /* magnifier is optional */ }
  }
  return new Promise((resolve) => {
    const w = new BrowserWindow({
      x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
      frame: false, transparent: true, alwaysOnTop: !OFFSCREEN, skipTaskbar: true, hasShadow: false, resizable: false, show: !OFFSCREEN,
      webPreferences: { sandbox: true, contextIsolation: true },
    });
    if (!OFFSCREEN) w.setAlwaysOnTop(true, 'screen-saver');
    const html = `<html><head><style>
      body{margin:0;cursor:crosshair;background:rgba(255,240,230,.12);font-family:'Segoe UI',sans-serif;overflow:hidden;user-select:none}
      .ln{position:fixed;background:#ff3d77;box-shadow:0 0 0 1px rgba(255,255,255,.85);pointer-events:none}
      #vx{top:0;bottom:0;width:1px} #hy{left:0;right:0;height:1px}
      #box{position:fixed;border:2px dashed #ff3d77;background:rgba(255,61,119,.06);display:none;pointer-events:none}
      #lp{position:fixed;width:168px;height:168px;border-radius:50%;border:3px solid #fff;box-shadow:0 4px 16px rgba(0,0,0,.35);display:none;pointer-events:none;image-rendering:pixelated}
      #tip{position:fixed;left:50%;transform:translateX(-50%);top:22px;background:#fff7ef;color:#6b4a3a;padding:12px 20px 14px;border-radius:18px;box-shadow:0 4px 18px rgba(0,0,0,.22);text-align:center;max-width:560px;pointer-events:none}
      #tip.low{top:auto;bottom:22px} #st{font-size:12px;font-weight:800;color:#e0607e} #tx{font-size:18px;font-weight:700;margin:2px 0 6px}
      #es{font-size:11px;color:#a78672}
    </style></head><body><div id="vx" class="ln"></div><div id="hy" class="ln"></div><div id="box"></div><canvas id="lp" width="168" height="168"></canvas>
      <div id="tip"><div id="st"></div><div id="tx"></div><div id="dg"></div><div id="es">Esc</div></div>
      <script>
      let img=null,from=null;const $=(i)=>document.getElementById(i);
      window.init=(p)=>{$('tx').textContent=p.hint;$('st').textContent=p.step||'';$('dg').innerHTML=p.svg||'';from=p.from;
        if(p.shot){const im=new Image();im.onload=()=>{img=im};im.src=p.shot}};
      addEventListener('mousemove',e=>{const x=e.clientX,y=e.clientY;
        $('vx').style.left=x+'px';$('hy').style.top=y+'px';
        const tb=$('tip').getBoundingClientRect();if(!$('tip').classList.contains('low')&&y<tb.bottom+60)$('tip').classList.add('low');else if($('tip').classList.contains('low')&&y>innerHeight-tb.height-80)$('tip').classList.remove('low');
        if(from){const b=$('box');b.style.display='block';b.style.left=Math.min(x,from.x)+'px';b.style.top=Math.min(y,from.y)+'px';b.style.width=Math.abs(x-from.x)+'px';b.style.height=Math.abs(y-from.y)+'px'}
        if(img){const c=$('lp'),g=c.getContext('2d'),k=img.width/innerWidth,z=10,n=168/z;g.imageSmoothingEnabled=false;
          g.fillStyle='#000';g.fillRect(0,0,168,168);g.drawImage(img,x*k-n/2,y*k-n/2,n,n,0,0,168,168);
          g.strokeStyle='#ff3d77';g.lineWidth=1;g.beginPath();g.moveTo(84.5,0);g.lineTo(84.5,168);g.moveTo(0,84.5);g.lineTo(168,84.5);g.stroke();
          c.style.display='block';c.style.left=(x+190>innerWidth?x-198:x+30)+'px';c.style.top=(y+190>innerHeight?y-198:y+30)+'px'}});
      addEventListener('click',e=>{document.title='PICK:'+e.screenX+','+e.screenY});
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
    w.webContents.once('did-finish-load', () => {
      const f = opts.from ? toDip(opts.from) : null;
      const payload = {
        hint: String(hint || ''), step: opts.step ? `${opts.step} / ${opts.total}` : '',
        svg: stepDiagram(opts.kind, opts.slot, opts.labels), shot,
        from: f ? { x: f.x - d.bounds.x, y: f.y - d.bounds.y } : null,
      };
      w.webContents.executeJavaScript(`init(${JSON.stringify(payload)})`).catch(() => {});
    });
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
  ipcMain.handle('overlay:collapse', (_e, on) => setShape(on ? 'pill' : 'classic'));
  ipcMain.handle('overlay:shape', (_e, next, size) => setShape(next, size));
  ipcMain.handle('overlay:bounds', () => (win ? win.getBounds() : null));
  // Moving the window by dragging an element (the icon, the bar's grip). Done here, following the
  // cursor, so it keeps up when the mouse leaves the small window and an image is never dragged out as a file.
  ipcMain.handle('overlay:dragStart', () => {
    if (!win) return;
    const c = screen.getCursorScreenPoint(), b = win.getBounds();
    if (drag) clearInterval(drag.timer);
    drag = { dx: c.x - b.x, dy: c.y - b.y, start: c, moved: false, size: { width: b.width, height: b.height } };
    drag.timer = setInterval(() => {
      if (!win || win.isDestroyed()) return;
      const p = screen.getCursorScreenPoint();
      if (Math.abs(p.x - drag.start.x) + Math.abs(p.y - drag.start.y) > 4) drag.moved = true;
      if (!drag.moved) return;
      const a = workAreaAt(p.x, p.y);
      let y = p.y - drag.dy;
      if ((shape === 'bar' || shape === 'panel') && Math.abs(y - a.y) < 24) y = a.y; // snap to the top edge
      win.setBounds({ x: p.x - drag.dx, y, ...drag.size });
    }, 16);
  });
  ipcMain.handle('overlay:dragEnd', () => {
    if (!drag) return false;
    clearInterval(drag.timer);
    const moved = drag.moved;
    drag = null;
    if (moved && win) {
      const r = clampToArea(win.getBounds());
      win.setBounds(r);
      if (shape === 'bar' || shape === 'panel') store.set('dockAnchor', { cx: r.x + r.width / 2, top: r.y });
      if (shape === 'pill' && collapsedPrev) collapsedPrev = { ...collapsedPrev, x: r.x, y: r.y };
    }
    return moved;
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
  ipcMain.handle('screen:pickPoint', (_e, hint, opts) => pickPoint(hint, opts || {}));
  ipcMain.handle('screen:captureRect', (_e, rect) => captureRect(rect).catch(() => null));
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
    const icon = nativeImage.createFromPath(path.join(__dirname, '..', '..', 'build', 'icon-256.png')).resize({ width: 16, height: 16 });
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
