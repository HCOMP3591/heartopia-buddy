'use strict';
HBUI.views.pixel = async function pixel(el, ctx) {
  const { t, hb } = ctx;
  // Palettes come grouped like the game (group -> shades); flatten to colours with a readable code "group-shade".
  const palettes = ctx.data.palettes.map((p) => ({
    ...p,
    colors: p.colors || p.groups.flatMap((g) => g.shades.map((hex, k) => ({ id: `${g.n}-${k + 1}`, hex, group: g.n, shade: k + 1 }))),
  }));
  const canv = ctx.data.canvases || { groups: [] };
  let palId = await ctx.get('pixelPalette2', palettes[0].id);
  if (!palettes.some((p) => p.id === palId)) palId = palettes[0].id;
  let canvasId = await ctx.get('pixelCanvas', 'b-1x1-m');
  let cols = await ctx.get('pixelCols', 50), rows = await ctx.get('pixelRows', 50);
  let fit = await ctx.get('pixelFit', 'contain');
  let dither = await ctx.get('pixelDither', false);
  // Speed: ms per cell. 40 is the fastest the game reliably keeps up with; the mark sits at 4/5.
  const SLOW = 300, FAST = 40, REC = Math.round(SLOW - (SLOW - FAST) * 0.8);
  let stepMs = Math.min(SLOW, Math.max(FAST, await ctx.get('pixelStep', REC)));
  let autoFix = await ctx.get('pixelAutoFix', true);
  // Palette setup: canvas corners, the < > group arrows, and the 10 colour slots (row by row, left to right).
  const SLOTS = 10;
  let calib = await ctx.get('calib3', null);
  if (!calib) { const old = await ctx.get('calib2', null); calib = { rect: old && old.rect, next: null, prev: null, slots: {} }; }
  let palGroup = await ctx.get('pixelPalGroup', 1);
  let src = null, result = null, guideOn = false, drawing = false, timer = 0;
  let order = [], cur = 0, done = await ctx.get('pixelDone', {});
  let dragMode = await ctx.get('pixelDrag', false);

  const pal = () => palettes.find((p) => p.id === palId);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const allCanvases = canv.groups.flatMap((g) => g.items.map((it) => ({ ...it, group: g })));
  const preview = h('canvas', { class: 'preview' });
  const status = h('div', { class: 'muted grow' });
  const fileIn = h('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: (e) => e.target.files[0] && load(e.target.files[0]) });
  const drop = h('div', { class: 'drop', onclick: () => fileIn.click() }, t('pixel.drop'));
  const sizeLabel = h('b');
  const nowBox = h('div'), colorList = h('div', { class: 'swatches', style: 'margin-top:8px' });
  ['dragover', 'dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => {
    e.preventDefault(); drop.classList.toggle('over', ev === 'dragover');
    if (ev === 'drop' && e.dataTransfer.files[0]) load(e.dataTransfer.files[0]);
  }));

  function load(file) {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1024 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, c.width, c.height);
      src = { data: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, name: file.name };
      drop.textContent = file.name; URL.revokeObjectURL(img.src);
      done = {}; ctx.set('pixelDone', done); compute();
    };
    img.src = URL.createObjectURL(file);
  }

  function setCanvas(id) {
    const c = allCanvases.find((x) => x.id === id);
    if (c) { canvasId = id; cols = c.w; rows = c.h; ctx.set('pixelCanvas', id); ctx.set('pixelCols', cols); ctx.set('pixelRows', rows); }
    sizeLabel.textContent = `${cols} × ${rows}`;
    compute();
  }

  function compute() {
    sizeLabel.textContent = `${cols} × ${rows}`;
    if (!src) { drawPreview(); return; }
    const k = fit === 'cover' ? Math.max(cols / src.w, rows / src.h) : Math.min(cols / src.w, rows / src.h);
    const tw = Math.max(1, Math.round(src.w * k)), th = Math.max(1, Math.round(src.h * k));
    const small = HB.resizeBox(src.data, src.w, src.h, tw, th);
    const full = new Uint8ClampedArray(cols * rows * 4);
    const ox = Math.floor((cols - tw) / 2), oy = Math.floor((rows - th) / 2);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const sx = x - ox, sy = y - oy;
      if (sx < 0 || sy < 0 || sx >= tw || sy >= th) continue;
      const si = (sy * tw + sx) * 4, di = (y * cols + x) * 4;
      for (let c = 0; c < 4; c++) full[di + c] = small[si + c];
    }
    result = HB.quantize(full, cols, rows, pal().colors.map((c) => rgb(c.hex)), { dither, bg: 'skip' });
    // Follow order: by palette group, then shade, so the in-game palette tab changes as little as possible.
    order = result.counts.map((n, i) => [i, n]).filter(([, n]) => n > 0).map(([i]) => i)
      .sort((a, b) => (pal().colors[a].group - pal().colors[b].group) || (pal().colors[a].shade - pal().colors[b].shade));
    cur = Math.min(cur, Math.max(0, order.length - 1));
    baseline = null;
    drawPreview(); drawNow(); refreshGuide(); showEstimate();
  }

  function paint(canvas, cell, only, labels) {
    const pad = labels ? 18 : 0;
    canvas.width = cols * cell + pad; canvas.height = rows * cell + pad;
    const g = canvas.getContext('2d'); g.clearRect(0, 0, canvas.width, canvas.height);
    if (!result) return;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = result.indices[y * cols + x]; if (i < 0) continue;
      const dim = only != null && only !== i;
      g.globalAlpha = dim ? (done[pal().colors[i].id] ? 0.55 : 0.13) : 1;
      g.fillStyle = pal().colors[i].hex; g.fillRect(pad + x * cell, pad + y * cell, cell, cell);
    }
    g.globalAlpha = 1;
    if (cell >= 3) {
      g.lineWidth = 1;
      for (const [step, style] of [[1, 'rgba(80,50,40,.14)'], [5, 'rgba(80,50,40,.45)'], [10, 'rgba(242,103,127,.85)']]) {
        if (step === 1 && cell < 6) continue;
        g.strokeStyle = style; g.beginPath();
        for (let x = 0; x <= cols; x += step) { g.moveTo(pad + x * cell + .5, pad); g.lineTo(pad + x * cell + .5, pad + rows * cell); }
        for (let y = 0; y <= rows; y += step) { g.moveTo(pad, pad + y * cell + .5); g.lineTo(pad + cols * cell, pad + y * cell + .5); }
        g.stroke();
      }
    }
    if (labels) {
      g.fillStyle = '#a78672'; g.font = 'bold 10px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let x = 0; x < cols; x += 10) g.fillText(String(x + 1), pad + x * cell + Math.min(5, cols - x) * cell / 2, pad / 2);
      for (let y = 0; y < rows; y += 10) g.fillText(String(y + 1), pad / 2, pad + y * cell + Math.min(5, rows - y) * cell / 2);
    }
  }
  const focusColor = () => (guideFocus && order.length ? order[cur] : null);
  function drawPreview() { paint(preview, Math.max(2, Math.floor(390 / Math.max(cols, rows))), focusColor(), true); }

  function colorText(c) { return t('pixel.colorCode', { g: c.group, s: c.shade }); }
  function drawNow() {
    clear(nowBox); clear(colorList);
    if (!result || !order.length) { status.textContent = ''; return; }
    const ci = order[cur], c = pal().colors[ci], n = result.counts[ci];
    const doneN = order.filter((i) => done[pal().colors[i].id]).length;
    status.textContent = t('pixel.colorsUsed', { n: order.length });
    nowBox.append(h('div', { class: 'now' },
      h('div', { class: 'big', style: `background:${c.hex}` }),
      h('div', { class: 'grow' },
        h('div', { class: 'code' }, `${cur + 1} / ${order.length} · ${c.id}`),
        h('div', { class: 'muted' }, colorText(c) + ' · ' + t('pixel.cells', { n })),
        h('div', { class: 'bar2' }, h('i', { style: `width:${(doneN / order.length) * 100}%` }))),
      h('div', { class: 'stepper' },
        h('button', { class: 'btn small', onclick: () => { cur = (cur - 1 + order.length) % order.length; drawPreview(); drawNow(); refreshGuide(); } }, '◀'),
        h('button', { class: 'btn small mint', onclick: () => { done[c.id] = 1; ctx.set('pixelDone', done); cur = Math.min(order.length - 1, cur + 1); drawPreview(); drawNow(); refreshGuide(); } }, t('pixel.doneNext')))));
    for (const [k, i] of order.entries()) {
      const cc = pal().colors[i];
      colorList.append(h('div', { class: 'swatch' + (done[cc.id] ? ' set' : '') + (k === cur ? ' cur' : ''), title: colorText(cc),
        onclick: () => { cur = k; drawPreview(); drawNow(); refreshGuide(); } },
        h('i', { style: `background:${cc.hex}` }), `${cc.id} · ${result.counts[i]}`));
    }
  }

  // ----- on-screen guide over the game canvas -----
  let guideFocus = true;
  function refreshGuide() { if (guideOn) showGuide(); drawPreview(); }
  function showGuide() {
    const c = document.createElement('canvas'); paint(c, Math.max(4, Math.min(16, Math.floor(1600 / Math.max(cols, rows)))), focusColor(), false);
    hb.showGuide({ rect: calib.rect, dataUrl: c.toDataURL('image/png'), opacity: 0.6 });
  }
  async function toggleGuide() {
    if (guideOn) { hb.hideGuide(); guideOn = false; guideBtn.textContent = t('pixel.guide'); return; }
    if (!result) { ctx.toast(t('pixel.needImage')); return; }
    if (!calib.rect && !(await pickCanvas())) return;
    showGuide(); guideOn = true; guideBtn.textContent = t('pixel.hideGuide');
  }

  // ----- small in-app dialog -----
  function dialog(title, body, okText, { needAll } = {}) {
    return new Promise((resolve) => {
      const ok = h('button', { class: 'btn primary', onclick: () => close(true) }, okText);
      const checks = [...body.querySelectorAll('input[type=checkbox]')];
      const sync = () => { if (needAll) ok.disabled = !checks.every((c) => c.checked); };
      checks.forEach((c) => c.addEventListener('change', sync)); sync();
      const box = h('div', { class: 'modal' }, h('div', { class: 'card sheet' }, h('h3', null, title), body,
        h('div', { class: 'row between', style: 'margin-top:12px' },
          h('button', { class: 'btn small', onclick: () => close(false) }, t('common.cancel')), ok)));
      const close = (v) => { box.remove(); resolve(v); };
      document.body.append(box);
    });
  }
  const numbered = (keys) => h('ol', { class: 'guide-list' }, keys.map((k) => h('li', null, t(k))));

  // ----- calibration: every click is saved at once, so Esc keeps progress and the next run resumes -----
  const saveCalib = () => { ctx.set('calib3', calib); calibInfo(); };
  const calibTotal = 2 + 2 + SLOTS;
  const calibDoneN = () => (calib.rect ? 2 : 0) + (calib.next ? 1 : 0) + (calib.prev ? 1 : 0) + Object.keys(calib.slots).length;
  const calibReady = () => calibDoneN() === calibTotal;
  const calibStatus = h('div', { class: 'muted', style: 'margin-top:6px' });
  function calibInfo() {
    calibStatus.textContent = calibReady() ? t('pixel.calibReady') : t('pixel.calibProgress', { n: calibDoneN(), total: calibTotal });
    if (calibBtn) calibBtn.textContent = calibDoneN() > 0 && !calibReady() ? t('pixel.calibResume') : t('pixel.calibrate');
  }
  const labels = () => ({ white: t('pixel.dgWhite'), prev: t('pixel.dgPrev'), cur: t('pixel.dgCur'), next: t('pixel.dgNext'),
    colors: (pal().groups || []).slice(0, 4).map((g) => g.main || g.shades[0]) });
  const pick = (key, vars, step, kind, extra) => hb.pickPoint(t(key, vars), { step, total: calibTotal, kind, labels: labels(), ...extra });
  async function pickCanvas() {
    const a = await pick('pixel.calibTL', {}, 1, 'corner1'); if (!a) return false;
    const b = await pick('pixel.calibBR', {}, 2, 'corner2', { from: a }); if (!b) return false;
    calib.rect = { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
    baseline = null;
    saveCalib(); return true;
  }
  async function calibrate() {
    if (calibDoneN() === 0 || calibReady()) {
      const go = await dialog(t('pixel.prepTitle'), numbered(['pixel.prep1', 'pixel.prep2', 'pixel.prep3', 'pixel.prep4']), t('pixel.prepGo'));
      if (!go) return false;
      if (calibReady()) calib = { rect: null, next: null, prev: null, slots: {} };
    }
    const paused = () => { ctx.toast(t('pixel.calibPaused')); return false; };
    if (!calib.rect && !(await pickCanvas())) return paused();
    if (!calib.next) { const p = await pick('pixel.calibNext', {}, 3, 'next'); if (!p) return paused(); calib.next = p; saveCalib(); }
    if (!calib.prev) { const p = await pick('pixel.calibPrev', {}, 4, 'prev'); if (!p) return paused(); calib.prev = p; saveCalib(); }
    for (let s = 1; s <= SLOTS; s++) {
      if (calib.slots[s]) continue;
      const row = Math.ceil(s / 2), side = t(s % 2 ? 'pixel.left' : 'pixel.right');
      const p = await pick('pixel.calibSlot', { s, row, side }, 4 + s, 'slot', { slot: s }); if (!p) return paused();
      calib.slots[s] = p; saveCalib();
    }
    ctx.toast(t('pixel.calibDone'));
    return true;
  }
  async function redoCanvas() { if (await pickCanvas()) ctx.toast('✓'); }
  function resetCalib() { calib = { rect: null, next: null, prev: null, slots: {} }; saveCalib(); ctx.toast('✓'); }

  // ----- auto-draw -----
  let baseline = null, abort = false;
  const progBar = h('div'), progText = h('div', { class: 'muted' }), progBox = h('div', { class: 'drawprog', style: 'display:none' }, h('div', { class: 'progress' }, progBar), progText);
  const estText = h('div', { class: 'muted est' });
  const fmt = (ms) => { const s = Math.max(0, Math.round(ms / 1000)), hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0'); return hh ? `${hh}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`; };

  function plan(groups, start, home) {
    const pos = {}, groupOf = {};
    for (const g of groups) { const c = pal().colors[g.color]; pos[g.color] = calib.slots[c.shade] || { x: 0, y: 0 }; groupOf[g.color] = c.group; }
    const r = calib.rect || { x0: 0, y0: 0, x1: cols, y1: rows };
    const park = { x: Math.round(r.x0 - 24), y: Math.round(r.y0 - 24) };
    return HB.buildDrawSequence(groups, { ...r, cols, rows }, pos,
      { stepMs, drag: dragMode, park, nav: { next: calib.next || { x: 0, y: 0 }, prev: calib.prev || { x: 0, y: 0 }, start, groupOf, home: home ? nGroups - 1 : 0 } });
  }
  const fullGroups = () => HB.drawOrder(result.indices, cols, rows).sort((a, b) => order.indexOf(a.color) - order.indexOf(b.color));
  let estRaf = 0;
  function showEstimate() {
    cancelAnimationFrame(estRaf);
    estRaf = requestAnimationFrame(() => {
      if (!result || !order.length) { estText.textContent = ''; return; }
      estText.textContent = t('pixel.estimate', { t: fmt(plan(fullGroups(), 1, true).durationMs) });
    });
  }

  async function snapshot() {
    const cap = await hb.captureRect(calib.rect);
    if (!cap || !cap.data) return null;
    return HB.sampleCells({ ...cap, data: new Uint8Array(cap.data) }, cols, rows);
  }

  // One run of the sequencer with a live progress line. Resolves to true when it finished.
  function runPass(groups, label, home) {
    const items = plan(groups, palGroup, home);
    const total = items.durationMs || 1, cellsN = items.cells;
    const t0 = performance.now();
    progBox.style.display = '';
    const tick = () => {
      const el = performance.now() - t0, k = Math.min(0.99, el / total);
      progBar.style.width = `${Math.round(k * 100)}%`;
      progText.textContent = `${label} · ${Math.round(k * 100)}% · ${t('pixel.cellsOf', { n: Math.round(cellsN * k), total: cellsN })} · ${t('pixel.elapsed', { t: fmt(el) })} · ${t('pixel.left2', { t: fmt(total - el) })}`;
    };
    tick();
    const iv = setInterval(tick, 500);
    return hb.runSequence(items, {}).then((res) => {
      clearInterval(iv);
      const okRun = !(res && res.stopped);
      // The game's palette now sits on the last group used; remember it so the next run pages from there.
      if (okRun) { palGroup = items.endGroup; ctx.set('pixelPalGroup', palGroup); progBar.style.width = '100%'; }
      return okRun;
    });
  }

  // Compare the screen with the pattern and redraw what's missing, until nothing is left.
  async function fixLoop(home) {
    // A cell that still looks wrong after 3 redraws is left alone, so the passes keep going to the
    // cells that are really empty instead of repainting the same spots over and over.
    const tries = new Map();
    for (let pass = 1; pass <= 10 && !abort; pass++) {
      progText.textContent = t('pixel.checking');
      await new Promise((r) => setTimeout(r, 700));
      const obs = await snapshot();
      if (!obs) { ctx.toast(t('pixel.fixNoCapture'), 4000); return; }
      const r = HB.findMistakes({ indices: result.indices, cols, rows, obs, palette: pal().colors.map((c) => rgb(c.hex)), baseline });
      if (r.suspect) { ctx.toast(t('pixel.fixSuspect'), 6000); return; }
      const key = (m) => m.row * cols + m.col;
      const todo = r.mistakes.filter((m) => (tries.get(key(m)) || 0) < 3);
      if (!r.mistakes.length) { progText.textContent = t('pixel.fixClean'); ctx.toast(t('pixel.fixClean')); return; }
      if (!todo.length) { progText.textContent = t('pixel.fixLeft', { n: r.mistakes.length }); ctx.toast(t('pixel.fixLeft', { n: r.mistakes.length }), 5000); return; }
      todo.forEach((m) => tries.set(key(m), (tries.get(key(m)) || 0) + 1));
      if (!(await runPass(HB.groupMistakes(todo, order), t('pixel.fixPass', { k: pass, n: todo.length }), home && pass === 1))) return;
    }
  }


  async function readyCheck() {
    const chk = (key) => h('label', { class: 'row check' }, h('input', { type: 'checkbox' }), h('span', { class: 'grow' }, t(key)));
    const body = h('div', { class: 'ready' }, h('div', { class: 'muted' }, t('pixel.readyHome')), chk('pixel.ready2'), chk('pixel.ready3'), chk('pixel.ready4'));
    return dialog(t('pixel.readyTitle'), body, t('pixel.readyGo'), { needAll: true });
  }

  async function countdown() {
    for (let n = 3; n > 0; n--) {
      if (abort) return false;
      status.textContent = t('piano.countdown', { n });
      await new Promise((r) => { timer = setTimeout(r, 1000); });
    }
    status.textContent = t('pixel.stopHint', { key: 'F9' });
    return !abort;
  }

  async function start(fixOnly) {
    if (drawing) { abort = true; hb.stopSequence(); return; }
    if (!result) { ctx.toast(t('pixel.needImage')); return; }
    if (!calibReady()) { ctx.toast(t('pixel.needCalib')); return; }
    if (!fixOnly && !(await readyCheck())) return;
    drawing = true; abort = false;
    drawBtn.textContent = t('common.stop'); fixBtn.disabled = true;
    try {
      if (!fixOnly) baseline = await snapshot().catch(() => null);
      if (!(await countdown())) return;
      if (fixOnly) { await fixLoop(true); return; }
      const done1 = await runPass(fullGroups(), t('pixel.drawing'), true);
      if (!done1) { ctx.toast(t('pixel.checkGroup')); return; }
      if (autoFix) await fixLoop();
      else progText.textContent = t('pixel.drawn');
    } finally {
      drawing = false; clearTimeout(timer); timer = 0;
      drawBtn.textContent = t('pixel.autodraw'); fixBtn.disabled = false; status.textContent = '';
    }
  }
  const autoDraw = () => start(false);

  function exportPng() {
    if (!result) return;
    const c = document.createElement('canvas'); paint(c, Math.max(8, Math.floor(2400 / Math.max(cols, rows))), null, true);
    const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = (src ? src.name.replace(/\.[^.]+$/, '') : 'pixel') + `-${cols}x${rows}.png`; a.click();
  }

  const guideBtn = h('button', { class: 'btn sky', onclick: toggleGuide }, t('pixel.guide'));
  const calibBtn = h('button', { class: 'btn mint', onclick: calibrate }, t('pixel.calibrate'));
  const nGroups = Math.max(...pal().colors.map((c) => c.group));
  const drawBtn = h('button', { class: 'btn primary', onclick: autoDraw }, t('pixel.autodraw'));
  const fixBtn = h('button', { class: 'btn small', title: t('pixel.fixTip'), onclick: () => start(true) }, t('pixel.fixNow'));
  const speed = h('input', { type: 'range', min: FAST, max: SLOW, step: 4, value: SLOW + FAST - stepMs, class: 'grow',
    oninput: (e) => { stepMs = SLOW + FAST - +e.target.value; ctx.set('pixelStep', stepMs); showEstimate(); } });
  const recPct = ((SLOW + FAST - REC - FAST) / (SLOW - FAST)) * 100;
  const recMark = h('button', { class: 'rec', style: `left:${recPct}%`, title: t('pixel.recommended'),
    onclick: () => { stepMs = REC; speed.value = SLOW + FAST - REC; ctx.set('pixelStep', stepMs); showEstimate(); } }, t('pixel.recommended'));
  const canvasSel = h('select', { class: 'grow', onchange: (e) => setCanvas(e.target.value) },
    canv.groups.map((g) => h('optgroup', { label: ctx.name(g.names) }, g.items.map((it) =>
      h('option', { value: it.id, selected: it.id === canvasId }, `${ctx.name(it.names)} — ${it.w}×${it.h}`)))));

  el.append(
    h('div', { class: 'card' }, h('h3', null, t('pixel.title')),
      h('div', { class: 'steps' }, h('span', { class: 'on' }, '① ' + t('pixel.step1')), h('span', { class: 'on' }, '② ' + t('pixel.step2')), h('span', { class: 'on' }, '③ ' + t('pixel.step3'))),
      drop, fileIn,
      h('div', { class: 'row', style: 'margin-top:8px' }, h('span', { class: 'muted' }, t('pixel.size')), canvasSel),
      h('div', { class: 'row', style: 'margin-top:6px' }, h('span', { class: 'muted' }, t('pixel.gridIs')), sizeLabel,
        h('select', { onchange: (e) => { fit = e.target.value; ctx.set('pixelFit', fit); compute(); } },
          h('option', { value: 'contain', selected: fit === 'contain' }, t('pixel.fitContain')),
          h('option', { value: 'cover', selected: fit === 'cover' }, t('pixel.fitCover'))),
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: dither, onchange: (e) => { dither = e.target.checked; ctx.set('pixelDither', dither); compute(); } }), t('pixel.dither')))),
    h('div', { class: 'card' },
      h('h3', null, t('pixel.followTitle')),
      h('div', { class: 'muted', style: 'margin-bottom:8px' }, t('pixel.followHint')),
      nowBox,
      h('div', { style: 'text-align:center;margin-top:8px' }, preview),
      h('label', { class: 'row', style: 'margin-top:6px' }, h('input', { type: 'checkbox', checked: guideFocus, onchange: (e) => { guideFocus = e.target.checked; refreshGuide(); } }), t('pixel.focusOnly')),
      colorList,
      h('div', { class: 'row', style: 'margin-top:8px' }, guideBtn,
        h('button', { class: 'btn small', onclick: exportPng }, t('pixel.exportPng')),
        h('button', { class: 'btn small', onclick: () => { done = {}; ctx.set('pixelDone', done); cur = 0; drawNow(); drawPreview(); } }, t('common.reset')))),
    h('div', { class: 'card' }, h('h3', null, t('pixel.autoTitle')),
      h('div', { class: 'row' }, calibBtn,
        h('button', { class: 'btn small', onclick: redoCanvas }, t('pixel.calibCanvas')),
        h('button', { class: 'btn small', onclick: resetCalib }, t('pixel.calibReset'))),
      calibStatus,
      h('label', { class: 'row', style: 'margin-top:8px' }, h('input', { type: 'checkbox', checked: dragMode, onchange: (e) => { dragMode = e.target.checked; ctx.set('pixelDrag', dragMode); } }), t('pixel.drag')),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { class: 'muted' }, t('pixel.speed')),
        h('span', { class: 'muted' }, t('pixel.slow')),
        h('div', { class: 'speedwrap grow' }, speed, recMark),
        h('span', { class: 'muted' }, t('pixel.fast'))),
      estText,
      h('label', { class: 'row', style: 'margin-top:8px' }, h('input', { type: 'checkbox', checked: autoFix, onchange: (e) => { autoFix = e.target.checked; ctx.set('pixelAutoFix', autoFix); } }), t('pixel.autoFix')),
      h('div', { class: 'row between', style: 'margin-top:10px' }, status, h('div', { class: 'row' }, fixBtn, drawBtn)),
      progBox,
      h('div', { class: 'hint', style: 'margin-top:8px' }, t('pixel.calibHint'))));
  setCanvas(canvasId); calibInfo();
  return () => { if (guideOn) hb.hideGuide(); if (drawing) { abort = true; hb.stopSequence(); } clearTimeout(timer); document.querySelectorAll('.modal').forEach((m) => m.remove()); };
};
