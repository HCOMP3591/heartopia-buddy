'use strict';
HBUI.views.collection = async function collection(el, ctx) {
  const { t, data } = ctx;
  const found = await ctx.get('found', {});
  let sel = await ctx.get('recipeSel', []);
  const cats = [['plants', data.plants], ...Object.entries(data.collections).map(([k, v]) => [k, v])];
  cats.push(['recipes', data.recipes]);
  let cat = (await ctx.get('collCat', cats[0][0]));
  if (!cats.some(([k]) => k === cat)) cat = cats[0][0];
  let filter = 'all', query = '';

  const catLabel = (k) => (k === 'recipes' ? t('cat.recipes') : ({ plants: t('cat.plants'), fish: t('cat.fish'), bugs: t('cat.bugs'), birds: t('cat.birds') }[k] || k));
  const chipsBox = h('div', { class: 'chips' }), list = h('div'), head = h('div');
  const search = h('input', { type: 'text', placeholder: t('common.search'), class: 'grow', oninput: (e) => { query = e.target.value.toLowerCase(); draw(); } });

  function draw() {
    clear(chipsBox).append(...cats.map(([k]) => h('button', { class: 'chip' + (k === cat ? ' active' : ''), onclick: () => { cat = k; ctx.set('collCat', k); draw(); } }, catLabel(k))));
    const items = (cats.find(([k]) => k === cat) || [0, []])[1];
    clear(head); clear(list);
    const shown = items.filter((i) => (!query || (ctx.name(i.names) || '').toLowerCase().includes(query)));
    if (cat === 'recipes') return drawRecipes(shown);
    const doneN = items.filter((i) => found[i.id]).length;
    head.append(
      h('div', { class: 'row between' }, h('b', null, t('collection.progress', { done: doneN, total: items.length })),
        h('div', { class: 'chips' }, ['all', 'missing', 'found'].map((f) =>
          h('button', { class: 'chip' + (f === filter ? ' active' : ''), onclick: () => { filter = f; draw(); } }, t('collection.show.' + f))))),
      h('div', { class: 'progress', style: 'margin-top:6px' }, h('div', { style: `width:${items.length ? (doneN / items.length) * 100 : 0}%` })));
    const vis = shown.filter((i) => filter === 'all' || (filter === 'found') === !!found[i.id]);
    if (!vis.length) list.append(h('div', { class: 'hint' }, items.length ? t('common.empty') : t('collection.emptyHint')));
    for (const i of vis) {
      list.append(h('label', { class: 'item' },
        h('input', { type: 'checkbox', checked: !!found[i.id], onchange: (e) => { if (e.target.checked) found[i.id] = 1; else delete found[i.id]; ctx.set('found', found); draw(); } }),
        h('div', { class: 'grow' }, h('b', null, ctx.name(i.names)), i.verified === false && h('span', { class: 'badge', style: 'margin-left:6px' }, t('common.verify')),
          i.how && h('div', { class: 'how' }, t('collection.how') + ': ' + (typeof i.how === 'object' ? ctx.name(i.how) : i.how)))));
    }
  }

  function drawRecipes(shown) {
    const qtyOf = (id) => (sel.find((s) => s.id === id) || {}).qty || 0;
    const setQty = (id, q) => { sel = sel.filter((s) => s.id !== id); if (q > 0) sel.push({ id, qty: q }); ctx.set('recipeSel', sel); draw(); };
    head.append(h('b', null, t('recipes.pick')));
    for (const r of shown) {
      list.append(h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', null, ctx.name(r.names))),
        h('button', { class: 'btn small', onclick: () => setQty(r.id, Math.max(0, qtyOf(r.id) - 1)) }, '−'),
        h('b', null, String(qtyOf(r.id))),
        h('button', { class: 'btn small mint', onclick: () => setQty(r.id, qtyOf(r.id) + 1) }, '+')));
    }
    if (!shown.length) list.append(h('div', { class: 'muted' }, t('common.empty')));
    const need = HB.shoppingList(data.recipes, sel);
    if (need.length) {
      const nameOf = (id) => { const all = [...data.plants, ...(data.items || []), ...Object.values(data.collections).flat()]; const f = all.find((x) => x.id === id); return f ? ctx.name(f.names) : id; };
      list.append(h('div', { class: 'hint mint', style: 'margin-top:10px' }, h('b', null, t('recipes.needed')),
        h('div', null, need.map((n) => h('div', null, `${nameOf(n.itemId)} × ${n.qty}`))),
        h('button', { class: 'btn small', style: 'margin-top:6px', onclick: () => { sel = []; ctx.set('recipeSel', sel); draw(); } }, t('recipes.clear'))));
    }
  }

  el.append(h('div', { class: 'card' }, data.manifest.communityData && h('div', { class: 'hint', style: 'margin-bottom:8px' }, t('collection.communityNote')), chipsBox, h('div', { class: 'row', style: 'margin-top:8px' }, search), h('div', { style: 'margin-top:8px' }, head), list));
  draw();
};
