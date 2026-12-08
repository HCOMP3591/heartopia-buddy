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
  let dither = await ctx.get('pixelDither', false), stepMs = await ctx.get('pixelStep', 80);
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
    drawPreview(); drawNow(); refreshGuide();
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
  async function pickCanvas() {
    const a = await hb.pickPoint(t('pixel.calibTL')); if (!a) return false;
    const b = await hb.pickPoint(t('pixel.calibBR')); if (!b) return false;
    calib.rect = { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
    saveCalib(); return true;
  }
  async function calibrate() {
    const paused = () => { ctx.toast(t('pixel.calibPaused')); return false; };
    if (!calib.rect && !(await pickCanvas())) return paused();
    if (!calib.next) { const p = await hb.pickPoint(t('pixel.calibNext')); if (!p) return paused(); calib.next = p; saveCalib(); }
    if (!calib.prev) { const p = await hb.pickPoint(t('pixel.calibPrev')); if (!p) return paused(); calib.prev = p; saveCalib(); }
    for (let s = 1; s <= SLOTS; s++) {
      if (calib.slots[s]) continue;
      const row = Math.ceil(s / 2), side = t(s % 2 ? 'pixel.left' : 'pixel.right');
      const p = await hb.pickPoint(t('pixel.calibSlot', { s, row, side })); if (!p) return paused();
      calib.slots[s] = p; saveCalib();
    }
    ctx.toast(t('pixel.calibDone'));
    return true;
  }
  async function redoCanvas() { if (await pickCanvas()) ctx.toast('✓'); }
  function resetCalib() { calib = { rect: null, next: null, prev: null, slots: {} }; saveCalib(); ctx.toast('✓'); }

  function autoDraw() {
    if (drawing) { hb.stopSequence(); return; }
    if (!result) { ctx.toast(t('pixel.needImage')); return; }
    if (!calibReady()) { ctx.toast(t('pixel.needCalib')); return; }
    const pos = {}, groupOf = {};
    order.forEach((i) => { const c = pal().colors[i]; pos[i] = calib.slots[c.shade]; groupOf[i] = c.group; });
    const groupsOrder = HB.drawOrder(result.indices, cols, rows).sort((a, b) => order.indexOf(a.color) - order.indexOf(b.color));
    const items = HB.buildDrawSequence(groupsOrder, { ...calib.rect, cols, rows }, pos,
      { stepMs, drag: dragMode, nav: { next: calib.next, prev: calib.prev, start: palGroup, groupOf } });
    const endGroup = items.endGroup;
    drawing = true; drawBtn.textContent = t('common.stop');
    let n = 3; status.textContent = t('piano.countdown', { n });
    timer = setInterval(() => {
      n--; if (n > 0) { status.textContent = t('piano.countdown', { n }); return; }
      clearInterval(timer); timer = 0; status.textContent = t('pixel.stopHint', { key: 'F9' });
      hb.runSequence(items, {}).then((res) => {
        drawing = false; drawBtn.textContent = t('pixel.autodraw'); status.textContent = '';
        // The game's palette now sits on the last group used; remember it so the next run pages from there.
        if (res && res.stopped) ctx.toast(t('pixel.checkGroup'));
        else { palGroup = endGroup; ctx.set('pixelPalGroup', palGroup); groupSel.value = String(palGroup); }
      });
    }, 1000);
  }

  function exportPng() {
    if (!result) return;
    const c = document.createElement('canvas'); paint(c, Math.max(8, Math.floor(2400 / Math.max(cols, rows))), null, true);
    const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = (src ? src.name.replace(/\.[^.]+$/, '') : 'pixel') + `-${cols}x${rows}.png`; a.click();
  }

  const guideBtn = h('button', { class: 'btn sky', onclick: toggleGuide }, t('pixel.guide'));
  const calibBtn = h('button', { class: 'btn mint', onclick: calibrate }, t('pixel.calibrate'));
  const nGroups = Math.max(...pal().colors.map((c) => c.group));
  const groupSel = h('select', { onchange: (e) => { palGroup = +e.target.value; ctx.set('pixelPalGroup', palGroup); } },
    Array.from({ length: nGroups }, (_, k) => h('option', { value: k + 1, selected: k + 1 === palGroup }, String(k + 1))));
  const drawBtn = h('button', { class: 'btn primary', onclick: autoDraw }, t('pixel.autodraw'));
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
      h('div', { class: 'row', style: 'margin-top:8px' }, h('span', { class: 'muted grow' }, t('pixel.startGroup')), groupSel),
      h('label', { class: 'row', style: 'margin-top:8px' }, h('input', { type: 'checkbox', checked: dragMode, onchange: (e) => { dragMode = e.target.checked; ctx.set('pixelDrag', dragMode); } }), t('pixel.drag')),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { class: 'muted' }, t('pixel.speed')),
        h('span', { class: 'muted' }, t('pixel.slow')),
        h('input', { type: 'range', min: 30, max: 400, step: 10, value: 430 - stepMs, class: 'grow', oninput: (e) => { stepMs = 430 - +e.target.value; ctx.set('pixelStep', stepMs); } }),
        h('span', { class: 'muted' }, t('pixel.fast'))),
      h('div', { class: 'row between', style: 'margin-top:10px' }, status, drawBtn),
      h('div', { class: 'hint', style: 'margin-top:8px' }, t('pixel.calibHint'))));
  setCanvas(canvasId); calibInfo();
  return () => { if (guideOn) hb.hideGuide(); if (drawing) hb.stopSequence(); clearInterval(timer); };
};
