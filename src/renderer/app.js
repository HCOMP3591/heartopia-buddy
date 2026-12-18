'use strict';
(async function main() {
  const hb = window.hb;
  const root = document.getElementById('root');
  const { detectLang, createI18n } = HB;

  const loaded = await hb.getData();
  const data = loaded.bundle;
  const savedLang = await hb.storeGet('lang', null);
  const i18n = createI18n(data.i18n, savedLang || detectLang(navigator.language));

  const ctx = {
    hb, data, i18n, info: loaded,
    t: (k, v) => i18n.t(k, v),
    name: (n) => i18n.name(n),
    get: (k, d) => hb.storeGet(k, d),
    set: (k, v) => hb.storeSet(k, v),
    toast(msg, ms = 2600) {
      const el = h('div', { class: 'toast' }, msg);
      document.body.append(el);
      setTimeout(() => el.remove(), ms);
    },
    rerender: () => render(),
    beep() {
      try {
        const ac = new (window.AudioContext || window.webkitAudioContext)();
        [660, 880, 1100].forEach((f, i) => {
          const o = ac.createOscillator(), g = ac.createGain();
          o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ac.destination);
          const t = ac.currentTime + i * 0.14;
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
          o.start(t); o.stop(t + 0.2);
        });
      } catch { /* audio is optional */ }
    },
  };
  ctx.tzCfg = async () => ({ hour: data.dailyTasks.resetHour ?? 6, tzOffsetMin: Math.round((await ctx.get('tzHours', 0)) * 60) });

  const TABS = [
    ['tasks', 'today', 'tab.tasks'], ['collection', 'book', 'tab.collection'],
    ['piano', 'piano', 'tab.piano'], ['pixel', 'brush', 'tab.pixel'], ['build', 'house', 'tab.build'], ['settings', 'gear', 'tab.settings'],
  ];
  let current = (await ctx.get('tab', 'tasks'));
  let style = await ctx.get('overlayStyle', 'classic');
  let panelOpen = false, hidden = false, panelH = await ctx.get('dockPanelH', 520);
  let cleanup = null, barArea = 0, animateIn = false;

  // Drag the window by an element; a click without movement runs onClick.
  function dragHandle(el, onClick) {
    el.addEventListener('dragstart', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      hb.dragStart();
      const end = async () => {
        el.removeEventListener('pointerup', end); el.removeEventListener('lostpointercapture', end);
        const moved = await hb.dragEnd();
        if (!moved && onClick) onClick();
      };
      el.addEventListener('pointerup', end); el.addEventListener('lostpointercapture', end);
    });
    return el;
  }

  const pill = () => dragHandle(h('div', { class: 'pill', title: ctx.t('common.open') },
    h('img', { src: '../../build/icon-256.png', alt: '', draggable: 'false' })), () => setHidden(false));

  async function mountView(content) {
    const view = HBUI.views[current];
    const res = await view(content, ctx);
    if (typeof res === 'function') cleanup = res;
  }

  async function render() {
    if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
    document.documentElement.lang = i18n.lang === 'zh' ? 'zh-CN' : i18n.lang;
    document.body.classList.toggle('dock', style === 'dock');
    document.body.classList.toggle('collapsed', hidden);
    return style === 'dock' ? renderDock() : renderClassic();
  }

  async function renderClassic() {
    const content = h('div', { class: 'content' });
    const app = h('div', { id: 'app' },
      h('div', { class: 'titlebar' },
        h('img', { class: 'logo', src: '../../build/icon-256.png', alt: '', draggable: 'false' }),
        h('div', null, h('div', { class: 'name' }, ctx.t('app.title')), h('div', { class: 'tag' }, ctx.t('app.tagline'))),
        h('div', { class: 'spacer' }),
        h('button', { class: 'icon-btn', title: ctx.t('common.collapse'), html: ICON.min, onclick: () => setHidden(true) }),
        h('button', { class: 'icon-btn', html: ICON.close, onclick: () => window.close() })),
      h('div', { class: 'tabs' }, TABS.map(([id, icon, label]) =>
        h('button', { class: 'tab' + (id === current ? ' active' : ''), onclick: () => { current = id; ctx.set('tab', id); render(); } },
          h('span', { html: ICON[icon] }), ctx.t(label)))),
      content);
    clear(root).append(app, pill());
    await mountView(content);
  }

  // New overlay: a slim tab bar at the top edge; a tab opens its panel right below it.
  async function renderDock() {
    const content = h('div', { class: 'content' });
    const bar = h('div', { class: 'dockbar' },
      dragHandle(h('div', { class: 'grip', title: ctx.t('common.move') }, h('img', { src: '../../build/icon-256.png', alt: '', draggable: 'false' }))),
      TABS.map(([id, icon, label]) =>
        h('button', { class: 'dtab' + (panelOpen && id === current ? ' active' : ''), onclick: () => openTab(id) },
          h('span', { html: ICON[icon] }), h('small', null, ctx.t(label)))),
      h('div', { class: 'dsep' }),
      h('button', { class: 'icon-btn', title: ctx.t('common.collapse'), html: ICON.min, onclick: () => setHidden(true) }),
      h('button', { class: 'icon-btn', title: ctx.t('common.quit'), html: ICON.close, onclick: () => window.close() }));
    const panel = panelOpen && h('div', { class: 'dockpanel' + (animateIn ? ' drop' : '') }, content);
    animateIn = false; // clicking the active tab again closes it
    const dock = h('div', { id: 'dock' }, bar, panel);
    clear(root).append(dock, pill());
    if (!hidden) await fitDock(bar);
    if (panelOpen) await mountView(content);
  }

  async function fitDock(bar) {
    const M = 8; // room for the soft shadow
    const width = Math.ceil(Math.max(bar.offsetWidth, 420)) + M * 2;
    barArea = bar.offsetHeight + M + 6;
    const height = panelOpen ? barArea + panelH + M : bar.offsetHeight + M * 2;
    await hb.setShape(panelOpen ? 'panel' : 'bar', { width, height });
  }

  async function openTab(id) {
    if (panelOpen && id === current) {
      const p = document.querySelector('.dockpanel');
      if (p && !matchMedia('(prefers-reduced-motion: reduce)').matches) { p.classList.add('lift'); await new Promise((r) => setTimeout(r, 170)); }
      panelOpen = false;
    } else { animateIn = !panelOpen; current = id; panelOpen = true; ctx.set('tab', id); }
    render();
  }

  async function setHidden(on) {
    hidden = on;
    if (on) { await hb.setShape('pill'); document.body.classList.add('collapsed'); return; }
    document.body.classList.remove('collapsed');
    if (style === 'classic') await hb.setShape('classic');
    animateIn = panelOpen;
    render();
  }

  ctx.overlayStyle = () => style;
  ctx.setOverlayStyle = async (next) => {
    style = next; ctx.set('overlayStyle', next);
    if (next === 'classic') await hb.setShape('classic');
    else { panelOpen = true; current = 'settings'; }
    render();
  };

  hb.onEvent((name, payload) => {
    if (name === 'clickThrough') document.body.classList.toggle('clickthrough', !!payload);
    if (name === 'panelResized' && style === 'dock' && panelOpen && barArea) {
      panelH = Math.max(200, payload - barArea - 8); ctx.set('dockPanelH', panelH);
    }
  });

  // update banner (non-blocking)
  hb.checkUpdate().then((u) => { if (u) ctx.toast(ctx.t('settings.updateAvailable', { v: u.version }), 6000); }).catch(() => {});

  await render();
})();
