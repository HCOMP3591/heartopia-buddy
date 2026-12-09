'use strict';
// Build planner: what the house needs, what you have, and a step-by-step guide that skips what you leave out.
HBUI.views.build = async function build(el, ctx) {
  const { t } = ctx;
  const st = await ctx.get('build', { plans: [], cur: null, seg: 'items' });
  st.plans = st.plans || [];
  let plan = st.plans.find((p) => p.id === st.cur) || st.plans[0] || null;
  let pickIds = [];          // items tagged on the step being written
  let pendingImg = null;     // data URL for the step being written
  let sharing = false;
  const save = () => { st.cur = plan && plan.id; ctx.set('build', st); };

  const head = h('div', { class: 'card' }), body = h('div', { class: 'card' });
  el.append(head, body);

  // ---------- header: plan picker, progress, share ----------
  function drawHead() {
    clear(head);
    const nameIn = h('input', { type: 'text', class: 'grow', placeholder: t('build.namePh') });
    const create = () => {
      plan = HB.newPlan(nameIn.value || t('build.newPlan'));
      st.plans.push(plan); st.seg = 'items'; save(); drawAll();
    };
    if (!plan) {
      head.append(h('h3', null, t('build.title')),
        h('div', { class: 'row' }, nameIn, h('button', { class: 'btn small primary', onclick: create }, t('build.newPlan')),
          st.plans.length > 0 && h('button', { class: 'btn small', onclick: () => { plan = st.plans.find((p) => p.id === st.cur) || st.plans[0]; drawAll(); } }, t('common.cancel'))),
        importRow());
      return;
    }
    const sum = HB.planSummary(plan);
    head.append(
      h('div', { class: 'row' },
        h('select', { class: 'grow', onchange: (e) => { plan = st.plans.find((p) => p.id === e.target.value); save(); drawAll(); } },
          st.plans.map((p) => h('option', { value: p.id, selected: p.id === plan.id }, p.name))),
        h('button', { class: 'btn small', title: t('build.newPlan'), onclick: () => { plan = null; drawAll(); } }, '+'),
        h('button', { class: 'btn small sky', onclick: () => { sharing = !sharing; drawHead(); } }, t('build.share'))),
      h('div', { class: 'progress', style: 'margin-top:10px' }, h('div', { style: `width:${Math.round(sum.pct * 100)}%` })),
      h('div', { class: 'muted', style: 'margin-top:4px' }, t('build.progress', sum)),
      h('div', { class: 'chips', style: 'margin-top:10px' }, ['items', 'steps', 'guide'].map((s) =>
        h('button', { class: 'chip' + (st.seg === s ? ' active' : ''), onclick: () => { st.seg = s; save(); drawAll(); } }, t('build.seg.' + s)))));
    if (sharing) head.append(sharePanel());
  }

  function importRow() {
    const codeIn = h('input', { type: 'text', class: 'grow', placeholder: t('build.importPh') });
    return h('div', { class: 'row', style: 'margin-top:8px' }, codeIn,
      h('button', { class: 'btn small mint', onclick: async () => {
        const p = await HB.decodePlan(codeIn.value);
        if (!p) { ctx.toast(t('build.badCode')); return; }
        st.plans.push(p); plan = p; sharing = false; st.seg = 'items'; save(); drawAll();
      } }, t('build.import')));
  }

  function sharePanel() {
    const out = h('input', { type: 'text', class: 'grow', readonly: true });
    HB.encodePlan(plan).then((c) => { out.value = c; });
    const renameIn = h('input', { type: 'text', class: 'grow', value: plan.name });
    return h('div', { class: 'hint mint', style: 'margin-top:10px; display:grid; gap:8px' },
      h('div', { class: 'row' }, out,
        h('button', { class: 'btn small sky', onclick: () => { if (out.value) { navigator.clipboard.writeText(out.value).catch(() => {}); ctx.toast(t('build.copied')); } } }, t('build.copy'))),
      h('div', { class: 'muted' }, t('build.noImages')),
      importRow(),
      h('div', { class: 'row' }, renameIn,
        h('button', { class: 'btn small', onclick: () => { const v = renameIn.value.trim(); if (v) { plan.name = v.slice(0, 60); save(); drawHead(); } } }, t('build.rename')),
        h('button', { class: 'btn small', onclick: () => {
          if (!confirm(t('build.confirmDelete', { name: plan.name }))) return;
          st.plans = st.plans.filter((p) => p !== plan); plan = st.plans[0] || null; sharing = false; save(); drawAll();
        } }, t('build.delete'))));
  }

  // ---------- materials ----------
  function itemRow(it) {
    const s = HB.itemState(it);
    const setHave = (v) => { it.have = HB.clampInt(v, 0, 999); save(); drawAll(); };
    return h('div', { class: 'item' + (s === 'ready' ? ' got' : '') + (s === 'skip' ? ' skipped' : '') },
      h('div', { class: 'grow' }, h('b', null, it.name)),
      s !== 'skip' && h('div', { class: 'stepper' },
        h('button', { class: 'btn small', onclick: () => setHave((it.have || 0) - 1) }, '−'),
        h('b', null, `${it.have || 0}/${it.qty}`),
        h('button', { class: 'btn small', onclick: () => setHave((it.have || 0) + 1) }, '+')),
      h('button', { class: 'chip small' + (it.skip ? ' active' : ''), onclick: () => { it.skip = !it.skip; save(); drawAll(); } }, t(it.skip ? 'build.use' : 'build.skip')),
      h('button', { class: 'btn small', onclick: () => {
        plan.items = plan.items.filter((x) => x !== it);
        plan.steps.forEach((s2) => { s2.items = (s2.items || []).filter((x) => x !== it.id); });
        save(); drawAll();
      } }, '×'));
  }

  function drawItems() {
    const names = [...new Set(st.plans.flatMap((p) => p.items.map((i) => i.name)))];
    const list = h('datalist', { id: 'build-names' }, names.map((n) => h('option', { value: n })));
    const nameIn = h('input', { type: 'text', class: 'grow', placeholder: t('build.itemPh'), list: 'build-names' });
    const qtyIn = h('input', { type: 'number', min: 1, max: 999, value: 1, style: 'width:64px' });
    const add = () => {
      const name = nameIn.value.trim(); if (!name) return;
      const same = plan.items.find((i) => i.name.toLowerCase() === name.toLowerCase());
      if (same) same.qty = HB.clampInt(same.qty + (+qtyIn.value || 1), 1, 999);
      else plan.items.push({ id: 'i' + Date.now().toString(36), name: name.slice(0, 80), qty: HB.clampInt(qtyIn.value, 1, 999), have: 0, skip: false });
      save(); drawAll();
      const again = body.querySelector('input[list=build-names]'); if (again) again.focus();
    };
    nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    body.append(h('h3', null, t('build.seg.items')), list,
      h('div', { class: 'row' }, nameIn, qtyIn, h('button', { class: 'btn small primary', onclick: add }, t('common.add'))));
    if (!plan.items.length) { body.append(h('div', { class: 'muted', style: 'margin-top:8px' }, t('build.emptyItems'))); return; }
    for (const grp of ['need', 'ready', 'skip']) {
      const rows = plan.items.filter((i) => HB.itemState(i) === grp);
      if (!rows.length) continue;
      body.append(h('div', { class: 'sub-h' }, t('build.grp.' + grp), h('span', { class: 'muted' }, ' ' + rows.length)), ...rows.map(itemRow));
    }
  }

  // ---------- steps ----------
  async function toImage(file) {
    if (!file || !/^image\//.test(file.type)) return null;
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const k = Math.min(1, 720 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.82);
    } catch { return null; } finally { URL.revokeObjectURL(url); }
  }

  function stepRow(s, i) {
    const auto = !s.skip && HB.stepSkipped(plan, s);
    const move = (d) => { const j = i + d; if (j < 0 || j >= plan.steps.length) return; [plan.steps[i], plan.steps[j]] = [plan.steps[j], plan.steps[i]]; save(); drawAll(); };
    return h('div', { class: 'item step' + (HB.stepSkipped(plan, s) ? ' skipped' : '') + (s.done ? ' got' : '') },
      h('span', { class: 'num' }, String(i + 1)),
      h('div', { class: 'grow' },
        h('div', null, s.text),
        (s.items || []).length > 0 && h('div', { class: 'ings' }, plan.items.filter((it) => s.items.includes(it.id)).map((it) => h('span', { class: 'ing' + (it.skip ? ' off' : '') }, it.name))),
        auto && h('div', { class: 'muted' }, t('build.autoSkip')),
        s.img && h('img', { class: 'thumb', src: s.img, alt: '' })),
      h('div', { class: 'col' },
        h('div', { class: 'row', style: 'gap:4px' },
          h('button', { class: 'btn small', onclick: () => move(-1), disabled: i === 0 }, '↑'),
          h('button', { class: 'btn small', onclick: () => move(1), disabled: i === plan.steps.length - 1 }, '↓'),
          h('button', { class: 'btn small', onclick: () => { plan.steps.splice(i, 1); save(); drawAll(); } }, '×')),
        h('button', { class: 'chip small' + (s.skip ? ' active' : ''), onclick: () => { s.skip = !s.skip; save(); drawAll(); } }, t(s.skip ? 'build.use' : 'build.skip'))));
  }

  function drawSteps() {
    const textIn = h('input', { type: 'text', class: 'grow', placeholder: t('build.stepPh') });
    const fileIn = h('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: async (e) => { pendingImg = await toImage(e.target.files[0]); drawAll(); } });
    const add = () => {
      const text = textIn.value.trim(); if (!text) return;
      plan.steps.push({ id: 's' + Date.now().toString(36), text: text.slice(0, 400), items: pickIds.slice(), img: pendingImg || undefined, done: false, skip: false });
      pickIds = []; pendingImg = null; save(); drawAll();
      const again = body.querySelector('input.step-in'); if (again) again.focus();
    };
    textIn.classList.add('step-in');
    textIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    textIn.addEventListener('paste', async (e) => {
      const f = [...(e.clipboardData?.files || [])].find((x) => /^image\//.test(x.type));
      if (f) { e.preventDefault(); const keep = textIn.value; pendingImg = await toImage(f); drawAll(); const again = body.querySelector('input.step-in'); if (again) { again.value = keep; again.focus(); } }
    });
    body.append(h('h3', null, t('build.seg.steps')),
      h('div', { class: 'row' }, textIn, fileIn,
        h('button', { class: 'btn small' + (pendingImg ? ' mint' : ''), onclick: () => fileIn.click() }, t('build.image')),
        h('button', { class: 'btn small primary', onclick: add }, t('common.add'))));
    if (pendingImg) body.append(h('div', { class: 'row', style: 'margin-top:6px' }, h('img', { class: 'thumb', src: pendingImg, alt: '' }),
      h('button', { class: 'btn small', onclick: () => { pendingImg = null; drawAll(); } }, '×')));
    if (plan.items.length) {
      body.append(h('div', { class: 'muted', style: 'margin-top:8px' }, t('build.uses')),
        h('div', { class: 'chips', style: 'margin-top:4px' }, plan.items.map((it) =>
          h('button', { class: 'chip small' + (pickIds.includes(it.id) ? ' active' : ''), onclick: () => {
            pickIds = pickIds.includes(it.id) ? pickIds.filter((x) => x !== it.id) : [...pickIds, it.id];
            const keep = body.querySelector('input.step-in')?.value || ''; drawAll();
            const again = body.querySelector('input.step-in'); if (again) again.value = keep;
          } }, it.name))));
    }
    if (!plan.steps.length) { body.append(h('div', { class: 'muted', style: 'margin-top:8px' }, t('build.emptySteps'))); return; }
    body.append(h('div', { style: 'margin-top:8px' }, plan.steps.map(stepRow)));
  }

  // ---------- guide ----------
  function drawGuide() {
    const gs = HB.guideSteps(plan);
    if (!gs.length) { body.append(h('h3', null, t('build.seg.guide')), h('div', { class: 'muted' }, t('build.emptyGuide'))); return; }
    const pos = gs.findIndex((g) => !g.step.done);
    const doneN = gs.filter((g) => g.step.done).length;
    body.append(h('div', { class: 'row between' }, h('h3', null, t('build.seg.guide')), h('span', { class: 'muted' }, `${doneN}/${gs.length}`)),
      h('div', { class: 'bar2' }, h('i', { style: `width:${(doneN / gs.length) * 100}%` })));
    if (pos < 0) {
      body.append(h('div', { class: 'hint mint', style: 'margin-top:10px' }, t('build.allDone')),
        h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn small', onclick: () => { plan.steps.forEach((s) => { s.done = false; }); save(); drawAll(); } }, t('build.restart'))));
      return;
    }
    const g = gs[pos];
    const prev = gs[pos - 1];
    body.append(h('div', { class: 'guide' },
      h('div', { class: 'muted' }, t('build.stepOf', { n: pos + 1, m: gs.length })),
      h('div', { class: 'gtext' }, g.step.text),
      g.uses.length > 0 && h('div', { class: 'ings' }, g.uses.map((it) => h('span', { class: 'ing' + (HB.itemState(it) === 'need' ? ' low' : '') }, `${it.name} ${it.have || 0}/${it.qty}`))),
      g.blocked && h('div', { class: 'hint pink' }, t('build.notEnough')),
      g.step.img && h('img', { class: 'shot', src: g.step.img, alt: '' })),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn small', disabled: !prev, onclick: () => { prev.step.done = false; save(); drawAll(); } }, t('build.prev')),
        h('div', { class: 'grow' }),
        h('button', { class: 'btn small', onclick: () => { g.step.skip = true; save(); drawAll(); } }, t('build.skipStep')),
        h('button', { class: 'btn small primary', onclick: () => { g.step.done = true; save(); drawAll(); } }, t('build.next'))));
  }

  function drawAll() {
    drawHead();
    clear(body);
    body.hidden = !plan;
    if (!plan) return;
    if (st.seg === 'steps') drawSteps(); else if (st.seg === 'guide') drawGuide(); else drawItems();
  }
  drawAll();
};
