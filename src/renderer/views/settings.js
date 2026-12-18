'use strict';
HBUI.views.settings = async function settings(el, ctx) {
  const { t, hb } = ctx;
  const keys = await ctx.get('shortcuts', { toggle: 'F8', stop: 'F9', click: 'F10' });
  const opacity = await ctx.get('opacity', 0.96);
  const tz = await ctx.get('tzHours', 0);
  const langNames = { en: 'English', ko: '한국어', zh: '简体中文', ja: '日本語' };

  const keyIn = (id, label) => h('label', { class: 'row between' }, h('span', null, label),
    h('input', { type: 'text', value: keys[id], style: 'width:90px', onchange: (e) => {
      keys[id] = e.target.value.trim() || keys[id]; ctx.set('shortcuts', keys); hb.setShortcuts(keys);
    } }));

  el.append(
    h('div', { class: 'card' }, h('h3', null, t('settings.language')),
      h('div', { class: 'chips' }, Object.entries(langNames).map(([code, name]) =>
        h('button', { class: 'chip' + (ctx.i18n.lang === code ? ' active' : ''), onclick: () => { ctx.i18n.setLang(code); ctx.set('lang', code); ctx.rerender(); } }, name)))),
    h('div', { class: 'card' },
      h('div', { class: 'row', style: 'margin-bottom:10px' }, h('span', { class: 'grow' }, t('settings.style')),
        h('div', { class: 'chips' }, [['classic', 'settings.styleClassic'], ['dock', 'settings.styleDock']].map(([id, k]) =>
          h('button', { class: 'chip' + (ctx.overlayStyle() === id ? ' active' : ''), onclick: () => ctx.setOverlayStyle(id) }, t(k))))),
      h('div', { class: 'row' }, h('span', { class: 'grow' }, t('settings.opacity')),
        h('input', { type: 'range', min: 0.4, max: 1, step: 0.02, value: opacity, oninput: (e) => hb.setOpacity(+e.target.value) })),
      h('div', { style: 'margin-top:10px' }, keyIn('toggle', t('settings.hotkey')), keyIn('stop', t('settings.stopKey')), keyIn('click', t('settings.clickThrough'))),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn sky', onclick: () => hb.setClickThrough(true) }, t('settings.clickThrough')),
        h('span', { class: 'muted grow' }, t('settings.clickThroughHint'))),
      h('label', { class: 'row between', style: 'margin-top:10px' }, h('span', null, t('settings.serverTz')),
        h('input', { type: 'number', min: -12, max: 14, step: 0.5, value: tz, style: 'width:70px', onchange: (e) => ctx.set('tzHours', +e.target.value || 0) }))),
    h('div', { class: 'card' }, h('h3', null, t('settings.data')),
      h('div', { class: 'muted' }, t('settings.dataVersion', { v: `${ctx.data.manifest.dataVersion} (${ctx.info.source})` }) + ' · v' + ctx.info.appVersion),
      ctx.info.needsAppUpdate && h('div', { class: 'hint pink', style: 'margin-top:8px' }, t('settings.updateAvailable', { v: '' }))),
    h('div', { class: 'hint' }, t('settings.windowed')),
    h('div', { class: 'hint mint' }, t('settings.admin')),
    h('div', { class: 'hint pink' }, t('settings.autoNotice')),
    h('div', { class: 'muted', style: 'text-align:center;padding:4px 8px' }, t('settings.unofficial')));
};
