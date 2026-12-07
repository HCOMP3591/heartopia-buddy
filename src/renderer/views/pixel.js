'use strict';
HBUI.views.pixel = async function pixel(el, ctx) {
  const { t, hb } = ctx;
  const palettes = ctx.data.palettes;
  let palId = await ctx.get('pixelPalette', palettes[0].id);
  if (!palettes.some((p) => p.id === palId)) palId = palettes[0].id;
  let cols = await ctx.get('pixelCols', 32), rows = await ctx.get('pixelRows', 32);
  let dither = await ctx.get('pixelDither', true), stepMs = await ctx.get('pixelStep', 80);
  let calib = await ctx.get('calib', { rect: null, colors: {} });
  let src = null, result = null, guideOn = false, drawing = false, timer = 0, guideColor = null;
  let dragMode = await ctx.get('pixelDrag', false);

  const pal = () => palettes.find((p) => p.id === palId);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const preview = h('canvas', { class: 'preview' });
  const swatchBox = h('div', { class: 'swatches' });
  const status = h('div', { class: 'muted' });
  const fileIn = h('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: (e) => e.target.files[0] && load(e.target.files[0]) });
  const drop = h('div', { class: 'drop', onclick: () => fileIn.click() }, t('pixel.drop'));
  const colsIn = h('input', { type: 'number', min: 4, max: 128, value: cols, style: 'width:54px', onchange: (e) => { cols = clampN(e.target.value); ctx.set('pixelCols', cols); compute(); } });
  const rowsIn = h('input', { type: 'number', min: 4, max: 128, value: rows, style: 'width:54px', onchange: (e) => { rows = clampN(e.target.value); ctx.set('pixelRows', rows); compute(); } });
  const clampN = (v) => Math.max(4, Math.min(128, Math.round(+v) || 32));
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
      src = { data: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
      drop.textContent = file.name; URL.revokeObjectURL(img.src); compute();
    };
    img.src = URL.createObjectURL(file);
  }

  function compute() {
    if (!src) return;
    const k = Math.min(cols / src.w, rows / src.h);
    const tw = Math.max(1, Math.round(src.w * k)), th = Math.max(1, Math.round(src.h * k));
    const small = HB.resizeBox(src.data, src.w, src.h, tw, th);
    const full = new Uint8ClampedArray(cols * rows * 4);
    const ox = Math.floor((cols - tw) / 2), oy = Math.floor((rows - th) / 2);
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
      const si = (y * tw + x) * 4, di = ((y + oy) * cols + (x + ox)) * 4;
      for (let c = 0; c < 4; c++) full[di + c] = small[si + c];
    }
    result = HB.quantize(full, cols, rows, pal().colors.map((c) => rgb(c.hex)), { dither, bg: 'skip' });
    drawPreview(); drawSwatches();
  }

  function paint(canvas, cell, grid, only) {
    canvas.width = cols * cell; canvas.height = rows * cell;
    const g = canvas.getContext('2d'); g.clearRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = result.indices[y * cols + x]; if (i < 0) continue;
      g.globalAlpha = only == null || only === i ? 1 : 0.12;
      g.fillStyle = pal().colors[i].hex; g.fillRect(x * cell, y * cell, cell, cell);
      g.globalAlpha = 1;
    }
    if (grid) {
      g.strokeStyle = 'rgba(80,50,40,.35)'; g.lineWidth = 1; g.beginPath();
      for (let x = 0; x <= cols; x++) { g.moveTo(x * cell + .5, 0); g.lineTo(x * cell + .5, canvas.height); }
      for (let y = 0; y <= rows; y++) { g.moveTo(0, y * cell + .5); g.lineTo(canvas.width, y * cell + .5); }
      g.stroke();
    }
  }
  function drawPreview() { paint(preview, Math.max(4, Math.floor(380 / Math.max(cols, rows))), true); }

  const colorPos = () => (calib.colors[palId] ||= {});
  function drawSwatches() {
    clear(swatchBox);
    if (!result) return;
    const used = result.counts.map((n, i) => [i, n]).filter(([, n]) => n > 0);
    status.textContent = t('pixel.colorsUsed', { n: used.length });
    if (guideSel) {
      clear(guideSel).append(h('option', { value: '' }, t('pixel.guideAll')), ...used.map(([i]) => h('option', { value: i, selected: guideColor === i }, pal().colors[i].hex)));
    }
    for (const [i, n] of used) {
      const c = pal().colors[i];
      swatchBox.append(h('div', { class: 'swatch' + (colorPos()[c.id] ? ' set' : ''), title: c.hex, onclick: () => setColor(c) },
        h('i', { style: `background:${c.hex}` }), `${n}`));
    }
  }

  async function setColor(c) {
    const p = await hb.pickPoint(t('pixel.calibColors', { color: c.hex }));
    if (p) { colorPos()[c.id] = p; ctx.set('calib', calib); drawSwatches(); }
  }

  async function calibrate() {
    const a = await hb.pickPoint(t('pixel.calibTL')); if (!a) return;
    const b = await hb.pickPoint(t('pixel.calibBR')); if (!b) return;
    calib.rect = { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
    ctx.set('calib', calib); ctx.toast('✓');
  }

  async function calibrateAll() {
    if (!result) { ctx.toast(t('pixel.needCalib')); return; }
    const used = result.counts.map((n, i) => [i, n]).filter(([, n]) => n > 0).map(([i]) => pal().colors[i]);
    for (const c of used) {
      if (colorPos()[c.id]) continue;
      const p = await hb.pickPoint(t('pixel.calibColors', { color: c.hex }));
      if (!p) break;
      colorPos()[c.id] = p; ctx.set('calib', calib); drawSwatches();
    }
  }

  function refreshGuide() { if (guideOn) { toggleGuide(); toggleGuide(); } }

  function toggleGuide() {
    if (guideOn) { hb.hideGuide(); guideOn = false; guideBtn.textContent = t('pixel.guide'); return; }
    if (!result || !calib.rect) { ctx.toast(t('pixel.needCalib')); return; }
    const c = document.createElement('canvas'); paint(c, 12, true, guideColor);
    hb.showGuide({ rect: calib.rect, dataUrl: c.toDataURL('image/png') });
    guideOn = true; guideBtn.textContent = t('pixel.hideGuide');
  }

  function buildItems() {
    const rect = { ...calib.rect, cols, rows };
    const pos = {};
    pal().colors.forEach((c, i) => { if (colorPos()[c.id]) pos[i] = colorPos()[c.id]; });
    return HB.buildDrawSequence(HB.drawOrder(result.indices, cols, rows), rect, pos, { stepMs, drag: dragMode });
  }

  function autoDraw() {
    if (drawing) { hb.stopSequence(); return; }
    if (!result || !calib.rect) { ctx.toast(t('pixel.needCalib')); return; }
    const missing = result.counts.map((n, i) => [i, n]).filter(([i, n]) => n > 0 && !colorPos()[pal().colors[i].id]);
    if (missing.length) { ctx.toast(t('pixel.needCalib')); return; }
    drawing = true; drawBtn.textContent = t('common.stop');
    let n = 3; status.textContent = t('piano.countdown', { n });
    timer = setInterval(() => {
      n--; if (n > 0) { status.textContent = t('piano.countdown', { n }); return; }
      clearInterval(timer); timer = 0; status.textContent = t('pixel.stopHint', { key: 'F9' });
      hb.runSequence(buildItems(), {}).then(() => { drawing = false; drawBtn.textContent = t('pixel.autodraw'); status.textContent = ''; });
    }, 1000);
  }

  let guideSel = null;
  const guideBtn = h('button', { class: 'btn sky', onclick: toggleGuide }, t('pixel.guide'));
  const drawBtn = h('button', { class: 'btn primary', onclick: autoDraw }, t('pixel.autodraw'));

  el.append(
    h('div', { class: 'card' }, h('h3', null, t('pixel.title')), drop, fileIn,
      h('div', { class: 'row', style: 'margin-top:8px' }, h('span', { class: 'muted' }, t('pixel.size'))),
      h('div', { class: 'row', style: 'margin-top:6px' },
        [16, 32, 48, 64].map((n) => h('button', { class: 'chip', onclick: () => { cols = rows = n; colsIn.value = rowsIn.value = n; ctx.set('pixelCols', n); ctx.set('pixelRows', n); compute(); } }, `${n}²`)),
        colsIn, '×', rowsIn),
      h('div', { class: 'row', style: 'margin-top:6px' },
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: dither, onchange: (e) => { dither = e.target.checked; ctx.set('pixelDither', dither); compute(); } }), t('pixel.dither'))),
      h('div', { class: 'row', style: 'margin-top:6px' }, h('span', { class: 'muted' }, t('pixel.palette')),
        h('select', { class: 'grow', onchange: (e) => { palId = e.target.value; ctx.set('pixelPalette', palId); compute(); } },
          palettes.map((p) => h('option', { value: p.id, selected: p.id === palId }, p.name + (p.verified === false ? ' ⚠' : '')))))),
    h('div', { class: 'card' }, h('div', { style: 'text-align:center' }, preview), h('div', { style: 'margin-top:8px' }, swatchBox)),
    h('div', { class: 'card' },
      h('div', { class: 'row' }, h('button', { class: 'btn mint', onclick: calibrate }, t('pixel.calibrate')),
        h('button', { class: 'btn mint', onclick: calibrateAll }, t('pixel.calibAll')), guideBtn),
      h('div', { class: 'row', style: 'margin-top:8px' }, h('span', { class: 'muted' }, t('pixel.guideColor')),
        (guideSel = h('select', { class: 'grow', onchange: (e) => { guideColor = e.target.value === '' ? null : +e.target.value; refreshGuide(); } }, h('option', { value: '' }, t('pixel.guideAll'))))),
      h('label', { class: 'row', style: 'margin-top:8px' }, h('input', { type: 'checkbox', checked: dragMode, onchange: (e) => { dragMode = e.target.checked; ctx.set('pixelDrag', dragMode); } }), t('pixel.drag')),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { class: 'muted' }, t('pixel.speed')),
        h('input', { type: 'range', min: 30, max: 400, step: 10, value: stepMs, class: 'grow', oninput: (e) => { stepMs = +e.target.value; ctx.set('pixelStep', stepMs); } })),
      h('div', { class: 'row between', style: 'margin-top:10px' }, status, drawBtn),
      h('div', { class: 'hint', style: 'margin-top:8px' }, t('pixel.calibHint'))));
  return () => { if (guideOn) hb.hideGuide(); if (drawing) hb.stopSequence(); clearInterval(timer); };
};
