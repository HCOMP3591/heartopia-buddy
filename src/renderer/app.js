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
  let cleanup = null;

  async function render() {
    if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
    document.documentElement.lang = i18n.lang === 'zh' ? 'zh-CN' : i18n.lang;
    const content = h('div', { class: 'content' });
    const app = h('div', { id: 'app' },
      h('div', { class: 'titlebar' },
        h('img', { class: 'logo', src: '../../build/icon.png', alt: '' }),
        h('div', null, h('div', { class: 'name' }, ctx.t('app.title')), h('div', { class: 'tag' }, ctx.t('app.tagline'))),
        h('div', { class: 'spacer' }),
        h('button', { class: 'icon-btn', title: ctx.t('common.collapse'), html: ICON.min, onclick: () => collapse(true) }),
        h('button', { class: 'icon-btn', html: ICON.close, onclick: () => window.close() })),
      h('div', { class: 'tabs' }, TABS.map(([id, icon, label]) =>
        h('button', { class: 'tab' + (id === current ? ' active' : ''), onclick: () => { current = id; ctx.set('tab', id); render(); } },
          h('span', { html: ICON[icon] }), ctx.t(label)))),
      content);
    const pill = h('div', { class: 'pill' }, h('img', { src: '../../build/icon.png', alt: 'open', onclick: () => collapse(false) }));
    clear(root).append(app, pill);
    const view = HBUI.views[current];
    const res = await view(content, ctx);
    if (typeof res === 'function') cleanup = res;
  }

  function collapse(on) {
    document.body.classList.toggle('collapsed', on);
    hb.collapse(on);
  }

  hb.onEvent((name, payload) => {
    if (name === 'clickThrough') document.body.classList.toggle('clickthrough', !!payload);
  });

  // update banner (non-blocking)
  hb.checkUpdate().then((u) => { if (u) ctx.toast(ctx.t('settings.updateAvailable', { v: u.version }), 6000); }).catch(() => {});

  await render();
})();
