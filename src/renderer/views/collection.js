'use strict';
HBUI.views.collection = async function collection(el, ctx) {
  const { t, data } = ctx;
  const found = await ctx.get('found', {});
  let sel = await ctx.get('recipeSel', []);
  const cats = [['plants', data.plants], ...Object.entries(data.collections), ['recipes', data.recipes]];
  let cat = await ctx.get('collCat', cats[0][0]);
  if (!cats.some(([k]) => k === cat)) cat = cats[0][0];
  let filter = 'all', query = '', recipeGroup = 'all';

  // Every id -> entry, so ingredients can show names and where to get them.
  const all = new Map();
  for (const x of [...data.plants, ...(data.items || []), ...Object.values(data.collections).flat(), ...data.recipes]) all.set(x.id, x);
  const nm = (id) => { const f = all.get(id); return f ? ctx.name(f.names) : id; };
  const howOf = (x) => (x && x.how ? (typeof x.how === 'object' ? ctx.name(x.how) : x.how) : '');
  const matches = (x) => !query || Object.values(x.names || {}).some((s) => String(s).toLowerCase().includes(query));

  const catLabel = (k) => t('cat.' + k) || k;
  const chipsBox = h('div', { class: 'chips' }), list = h('div', { class: 'list' }), head = h('div'), cart = h('div');
  const search = h('input', { type: 'search', placeholder: t('common.search'), class: 'grow', oninput: (e) => { query = e.target.value.toLowerCase().trim(); draw(); } });

  function draw() {
    clear(chipsBox).append(...cats.map(([k]) => h('button', { class: 'chip' + (k === cat ? ' active' : ''), onclick: () => { cat = k; ctx.set('collCat', k); draw(); } }, catLabel(k))));
    const items = (cats.find(([k]) => k === cat) || [0, []])[1];
    clear(head); clear(list); clear(cart);
    if (cat === 'recipes') return drawRecipes();
    const doneN = items.filter((i) => found[i.id]).length;
    head.append(
      h('div', { class: 'row between' }, h('b', null, t('collection.progress', { done: doneN, total: items.length })),
        h('div', { class: 'chips' }, ['all', 'missing', 'found'].map((f) =>
          h('button', { class: 'chip small' + (f === filter ? ' active' : ''), onclick: () => { filter = f; draw(); } }, t('collection.show.' + f))))),
      h('div', { class: 'progress', style: 'margin-top:6px' }, h('div', { style: `width:${items.length ? (doneN / items.length) * 100 : 0}%` })));
    const vis = items.filter((i) => matches(i) && (filter === 'all' || (filter === 'found') === !!found[i.id]));
    if (!vis.length) list.append(h('div', { class: 'hint' }, items.length ? t('common.empty') : t('collection.emptyHint')));
    for (const i of vis) {
      list.append(h('label', { class: 'item' + (found[i.id] ? ' got' : '') },
        h('input', { type: 'checkbox', checked: !!found[i.id], onchange: (e) => { if (e.target.checked) found[i.id] = 1; else delete found[i.id]; ctx.set('found', found); draw(); } }),
        h('div', { class: 'grow' }, h('b', null, ctx.name(i.names)), i.verified === false && h('span', { class: 'badge', style: 'margin-left:6px' }, t('common.verify')),
          howOf(i) && h('div', { class: 'how' }, howOf(i)))));
    }
  }

  // ----- recipes + shopping list -----
  const qtyOf = (id) => (sel.find((s) => s.id === id) || {}).qty || 0;
  const setQty = (id, q) => { sel = sel.filter((s) => s.id !== id); if (q > 0) sel.push({ id, qty: q }); ctx.set('recipeSel', sel); draw(); };
  const groupKey = (r) => (r.collection && r.collection.en) || 'Base Game';

  function drawCart() {
    if (!sel.length) { cart.append(h('div', { class: 'hint' }, t('recipes.pick'))); return; }
    const plan = HB.planRecipes(data.recipes, sel);
    const box = h('div', { class: 'cart' },
      h('div', { class: 'row between' }, h('b', null, '🧺 ' + t('recipes.needed')),
        h('button', { class: 'btn small', onclick: () => { sel = []; ctx.set('recipeSel', sel); draw(); } }, t('recipes.clear'))),
      h('div', { class: 'muted', style: 'margin:2px 0 6px' }, sel.map((s) => `${nm(s.id)} ×${s.qty}`).join(' · ')));
    if (plan.cook.length) {
      box.append(h('div', { class: 'sub' }, t('recipes.cookFirst')),
        ...plan.cook.map((c) => h('div', { class: 'need' }, h('b', null, `${nm(c.recipeId)} ×${c.qty}`))));
    }
    box.append(h('div', { class: 'sub' }, t('recipes.gather')));
    const rows = plan.raw.map((n) => ({ ...n, item: all.get(n.itemId) }));
    rows.sort((a, b) => howOf(a.item).localeCompare(howOf(b.item)));
    for (const r of rows) {
      box.append(h('div', { class: 'need' }, h('b', null, `${nm(r.itemId)} ×${r.qty}`), h('div', { class: 'how' }, howOf(r.item) || t('recipes.unknownSource'))));
    }
    cart.append(box);
  }

  function drawRecipes() {
    const groups = ['all', ...new Set(data.recipes.map(groupKey))];
    const groupName = (g) => {
      if (g === 'all') return t('collection.show.all');
      const r = data.recipes.find((x) => groupKey(x) === g);
      return (r && r.collection && ctx.name(r.collection)) || g;
    };
    head.append(h('div', { class: 'row' }, h('span', { class: 'muted' }, t('recipes.group')),
      h('select', { class: 'grow', onchange: (e) => { recipeGroup = e.target.value; draw(); } },
        groups.map((g) => h('option', { value: g, selected: g === recipeGroup }, groupName(g))))));
    drawCart();
    const shown = data.recipes.filter((r) => matches(r) && (recipeGroup === 'all' || groupKey(r) === recipeGroup));
    for (const r of shown) {
      const q = qtyOf(r.id);
      list.append(h('div', { class: 'item recipe' + (q ? ' picked' : '') },
        h('div', { class: 'grow' },
          h('div', { class: 'row', style: 'gap:6px' }, h('b', null, ctx.name(r.names)),
            r.collection && groupKey(r) !== 'Base Game' && h('span', { class: 'badge' }, ctx.name(r.collection))),
          h('div', { class: 'how' }, [`Lv.${r.level || 1}`, r.price ? `★1 ${r.price}G` : null].filter(Boolean).join(' · ')),
          h('div', { class: 'ings' }, (r.ingredients || []).map((g) => h('span', { class: 'ing', title: howOf(all.get(g.item)) }, `${nm(g.item)} ×${g.qty}`)))),
        h('div', { class: 'stepper' },
          h('button', { class: 'btn small', onclick: () => setQty(r.id, Math.max(0, q - 1)) }, '−'),
          h('b', null, String(q)),
          h('button', { class: 'btn small mint', onclick: () => setQty(r.id, q + 1) }, '+'))));
    }
    if (!shown.length) list.append(h('div', { class: 'muted' }, t('common.empty')));
  }

  el.append(h('div', { class: 'card' },
    data.manifest.communityData && h('div', { class: 'hint', style: 'margin-bottom:8px' }, t('collection.communityNote')),
    chipsBox, h('div', { class: 'row', style: 'margin-top:8px' }, search), h('div', { style: 'margin-top:8px' }, head),
    h('div', { style: 'margin-top:8px' }, cart), list));
  draw();
};
