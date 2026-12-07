'use strict';
HBUI.views.piano = async function piano(el, ctx) {
  const { t, hb } = ctx;
  const layouts = ctx.data.pianoLayouts;
  let layoutId = await ctx.get('pianoLayout', layouts[0].id);
  if (!layouts.some((l) => l.id === layoutId)) layoutId = layouts[0].id;
  const overrides = await ctx.get('pianoKeys', {});
  let song = null, trackIdx = -1, transpose = await ctx.get('pianoTranspose', 0), speed = 1, guideOnly = false;
  let playing = false, raf = 0, countdownTimer = 0, off = null;

  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const noteName = (m) => NAMES[m % 12] + (Math.floor(m / 12) - 1);
  const layout = () => {
    const base = layouts.find((l) => l.id === layoutId);
    const o = overrides[layoutId] || {};
    return { ...base, keys: base.keys.map((k) => ({ ...k, key: o[k.midi] || k.key })) };
  };

  const status = h('div', { class: 'muted' }), bar = h('div', { style: 'width:0%' });
  const kb = h('div', { class: 'keyboard' }), keyEls = new Map();
  const trackSel = h('select', { class: 'grow', onchange: (e) => { trackIdx = +e.target.value; } });
  const fileIn = h('input', { type: 'file', accept: '.mid,.midi', style: 'display:none', onchange: (e) => e.target.files[0] && load(e.target.files[0]) });
  const drop = h('div', { class: 'drop', onclick: () => fileIn.click() }, t('piano.drop'));
  const playBtn = h('button', { class: 'btn primary', onclick: () => (playing ? stop() : start()) }, t('piano.play'));
  const editor = h('div', { class: 'row' });
  let songs = await ctx.get('songs', []), current = null;
  const libBox = h('div');
  const toB64 = (bytes) => { let s2 = ''; for (let i = 0; i < bytes.length; i += 0x8000) s2 += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s2); };
  const fromB64 = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
  function drawLibrary() {
    clear(libBox);
    if (!songs.length) { libBox.append(h('div', { class: 'muted' }, t('common.empty'))); return; }
    for (const sg of songs) {
      libBox.append(h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', null, sg.name)),
        h('button', { class: 'btn small mint', onclick: () => openBytes(fromB64(sg.b64), sg.name) }, t('piano.open')),
        h('button', { class: 'btn small', onclick: () => { songs = songs.filter((x) => x.id !== sg.id); ctx.set('songs', songs); drawLibrary(); } }, '×')));
    }
  }
  function saveCurrent() {
    if (!current) return;
    if (songs.some((x) => x.name === current.name)) { ctx.toast(t('piano.saved')); return; }
    if (songs.length >= 30) songs.shift();
    songs.push({ id: 's-' + Date.now(), name: current.name, b64: toB64(current.bytes) });
    ctx.set('songs', songs); drawLibrary(); ctx.toast(t('piano.saved'));
  }

  ['dragover', 'dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => {
    e.preventDefault(); drop.classList.toggle('over', ev === 'dragover');
    if (ev === 'drop' && e.dataTransfer.files[0]) load(e.dataTransfer.files[0]);
  }));

  async function load(file) { openBytes(new Uint8Array(await file.arrayBuffer()), file.name); }
  function openBytes(bytes, name) {
    const file = { name };
    try {
      song = HB.parseMidi(bytes); current = { name, bytes };
      clear(trackSel).append(h('option', { value: -1 }, t('piano.allTracks')),
        ...song.tracks.map((tr, i) => tr.notes.length ? h('option', { value: i }, `${tr.name || t('piano.track') + ' ' + (i + 1)} (${tr.notes.length})`) : null));
      trackIdx = -1; drop.textContent = name; status.textContent = '';
    } catch { song = null; status.textContent = t('piano.error'); }
  }

  function drawKeyboard() {
    const keys = [...layout().keys].sort((a, b) => b.midi - a.midi);
    const per = keys.length % 7 === 0 ? 7 : 12;
    clear(kb); keyEls.clear();
    for (let i = 0; i < keys.length; i += per) {
      kb.append(h('div', { class: 'keyrow' }, keys.slice(i, i + per).sort((a, b) => a.midi - b.midi).map((k) => {
        const e = h('div', { class: 'key', title: noteName(k.midi) }, String(k.key).toUpperCase()); keyEls.set(k.key, e); return e;
      })));
    }
    clear(editor).append(...layout().keys.map((k) => h('label', { class: 'row', style: 'width:84px' }, h('span', { class: 'muted', style: 'width:34px' }, noteName(k.midi)),
      h('input', { type: 'text', maxlength: 5, value: k.key, style: 'width:42px;padding:3px 6px', onchange: (e) => {
        const v = e.target.value.trim().toLowerCase(); if (!v) return;
        (overrides[layoutId] ||= {})[k.midi] = v; ctx.set('pianoKeys', overrides); drawKeyboard();
      } }))));
  }

  function buildEvents() {
    const notes = song.tracks.flatMap((tr, i) => (trackIdx < 0 || trackIdx === i ? tr.notes : []));
    return HB.mapToLayout(notes, layout(), { transpose });
  }

  function start() {
    if (!song) { fileIn.click(); return; }
    const r = buildEvents();
    if (!r.events.length) { status.textContent = t('common.empty'); return; }
    playing = true; playBtn.textContent = t('piano.stop');
    let n = 3; status.textContent = t('piano.countdown', { n });
    countdownTimer = setInterval(() => {
      n--;
      if (n > 0) { status.textContent = t('piano.countdown', { n }); return; }
      clearInterval(countdownTimer); countdownTimer = 0; run(r);
    }, 1000);
  }

  function run(r) {
    status.textContent = r.folded ? t('piano.folded', { n: r.folded }) : '';
    const events = r.events, t0 = performance.now(); let idx = 0;
    const lastAt = events[events.length - 1].atMs / speed;
    const lit = new Set();
    const frame = () => {
      const el2 = performance.now() - t0;
      while (idx < events.length && events[idx].atMs / speed <= el2) {
        const e = events[idx++]; const node = keyEls.get(e.key);
        if (node) node.classList.toggle('on', e.type === 'down');
        if (e.type === 'down') lit.add(e.key); else lit.delete(e.key);
      }
      // guide: highlight keys about to be pressed
      keyEls.forEach((n) => n.classList.remove('next'));
      if (guideOnly) for (let j = idx; j < events.length && events[j].atMs / speed < el2 + 700; j++) if (events[j].type === 'down') keyEls.get(events[j].key)?.classList.add('next');
      bar.style.width = Math.min(100, (el2 / lastAt) * 100) + '%';
      if (el2 < lastAt + 50 && playing) raf = requestAnimationFrame(frame); else finish();
    };
    raf = requestAnimationFrame(frame);
    if (!guideOnly) hb.runSequence(events.map((e) => ({ atMs: e.atMs, op: 'key', type: e.type, key: e.key })), { speed });
  }

  function finish() {
    playing = false; cancelAnimationFrame(raf); clearInterval(countdownTimer); playBtn.textContent = t('piano.play');
    keyEls.forEach((n) => n.classList.remove('on', 'next')); bar.style.width = '0%';
  }
  function stop() { hb.stopSequence(); finish(); status.textContent = ''; }

  const tv = h('b', null, String(transpose)), sv = h('b', null, '1.00×');
  el.append(
    h('div', { class: 'card' }, h('h3', null, t('piano.title')), drop, fileIn,
      h('div', { class: 'row', style: 'margin-top:8px' }, h('span', { class: 'muted' }, t('piano.track')), trackSel),
      h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn small sky', onclick: saveCurrent }, t('piano.save')))),
    h('div', { class: 'card' }, h('h3', null, t('piano.library')), libBox),
    h('div', { class: 'card' },
      h('div', { class: 'row' }, h('span', { class: 'muted' }, t('piano.layout')),
        h('select', { class: 'grow', onchange: (e) => { layoutId = e.target.value; ctx.set('pianoLayout', layoutId); drawKeyboard(); } },
          layouts.map((l) => h('option', { value: l.id, selected: l.id === layoutId }, l.name + (l.verified === false ? ' ⚠' : ''))))),
      layouts.find((l) => l.id === layoutId).verified === false && h('div', { class: 'hint', style: 'margin-top:8px' }, t('common.verify') + ' — ' + t('piano.keysHint')),
      h('div', { style: 'margin-top:10px' }, kb),
      h('details', { style: 'margin-top:8px' }, h('summary', { class: 'muted' }, t('piano.keys')), editor)),
    h('div', { class: 'card' },
      h('div', { class: 'row' }, h('span', { class: 'muted', style: 'width:78px' }, t('piano.transpose')),
        h('input', { type: 'range', min: -12, max: 12, step: 1, value: transpose, class: 'grow', oninput: (e) => { transpose = +e.target.value; tv.textContent = transpose; ctx.set('pianoTranspose', transpose); } }),
        tv),
      h('div', { class: 'row' }, h('span', { class: 'muted', style: 'width:78px' }, t('piano.speed')),
        h('input', { type: 'range', min: 0.5, max: 1.5, step: 0.05, value: 1, class: 'grow', oninput: (e) => { speed = +e.target.value; sv.textContent = speed.toFixed(2) + '×'; } }),
        sv),
      h('label', { class: 'row', style: 'margin:6px 0' }, h('input', { type: 'checkbox', onchange: (e) => { guideOnly = e.target.checked; } }), h('span', null, t('piano.guideMode'))),
      h('div', { class: 'progress' }, bar),
      h('div', { class: 'row between', style: 'margin-top:10px' }, status, playBtn),
      h('div', { class: 'hint', style: 'margin-top:8px' }, t('piano.hint'))));
  drawKeyboard(); drawLibrary();
  return () => { if (playing) stop(); };
};
