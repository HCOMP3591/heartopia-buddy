'use strict';
HBUI.views.tasks = async function tasks(el, ctx) {
  const { t, data } = ctx;
  const cfg = await ctx.tzCfg();
  const checks = await ctx.get('taskChecks', {});       // { id: checkedAtMs }
  const custom = await ctx.get('customTasks', []);      // [{id,text}]
  let timers = await ctx.get('timers', []);             // [{id,label,endsAtMs}]

  const isDone = (id, weekly) => {
    const at = checks[id];
    if (!at) return false;
    return at >= (weekly ? HB.lastWeeklyReset(Date.now(), cfg) : HB.lastReset(Date.now(), cfg));
  };
  const fmt = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000));
    const h2 = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h2 ? `${h2}h ${m}m` : `${m}:${String(sec).padStart(2, '0')}`;
  };

  const resetLabel = h('span', { class: 'muted' });
  const updateReset = () => {
    const next = HB.lastReset(Date.now(), cfg) + 86400000;
    resetLabel.textContent = t('tasks.resetIn', { time: fmt(next - Date.now()) });
  };

  function todoRow(id, text, weekly, removable) {
    const done = isDone(id, weekly);
    return h('label', { class: 'todo' + (done ? ' done' : '') },
      h('input', { type: 'checkbox', checked: done, onchange: (e) => {
        if (e.target.checked) checks[id] = Date.now(); else delete checks[id];
        ctx.set('taskChecks', checks); draw();
      } }),
      h('span', { class: 'grow' }, text),
      removable && h('button', { class: 'btn small', onclick: (e) => {
        e.preventDefault();
        const i = custom.findIndex((c) => c.id === id); if (i >= 0) custom.splice(i, 1);
        ctx.set('customTasks', custom); draw();
      } }, '×'));
  }

  const dailyBox = h('div'), weeklyBox = h('div'), timerBox = h('div');
  const nameIn = h('input', { type: 'text', placeholder: t('tasks.timerName'), class: 'grow' });
  const minIn = h('input', { type: 'number', min: 1, max: 999, value: 10, style: 'width:70px' });
  const customIn = h('input', { type: 'text', placeholder: t('tasks.addCustom'), class: 'grow' });

  function draw() {
    const dTasks = [...data.dailyTasks.daily.map((x) => [x.id, ctx.name(x.names), false]), ...custom.map((c) => [c.id, c.text, true])];
    const doneN = dTasks.filter(([id]) => isDone(id, false)).length;
    clear(dailyBox).append(
      h('div', { class: 'progress' }, h('div', { style: `width:${dTasks.length ? (doneN / dTasks.length) * 100 : 0}%` })),
      ...dTasks.map(([id, text, rem]) => todoRow(id, text, false, rem)));
    clear(weeklyBox).append(...data.dailyTasks.weekly.map((x) => todoRow(x.id, ctx.name(x.names), true, false)));
    drawTimers();
  }

  function drawTimers() {
    clear(timerBox);
    if (!timers.length) { timerBox.append(h('div', { class: 'muted' }, t('common.empty'))); return; }
    for (const tm of timers) {
      timerBox.append(h('div', { class: 'todo' },
        h('span', { class: 'grow' }, tm.label), h('b', { 'data-end': tm.endsAtMs }, fmt(tm.endsAtMs - Date.now())),
        h('button', { class: 'btn small', onclick: () => { timers = timers.filter((x) => x.id !== tm.id); ctx.set('timers', timers); drawTimers(); } }, '×')));
    }
  }

  el.append(
    h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('h3', null, t('tasks.daily')), resetLabel), dailyBox,
      h('div', { class: 'row', style: 'margin-top:8px' }, customIn,
        h('button', { class: 'btn small mint', onclick: () => {
          const v = customIn.value.trim(); if (!v) return;
          custom.push({ id: 'c-' + Date.now(), text: v }); ctx.set('customTasks', custom); customIn.value = ''; draw();
        } }, t('common.add')))),
    h('div', { class: 'card' }, h('h3', null, t('tasks.weekly')), weeklyBox),
    h('div', { class: 'card' }, h('h3', null, t('tasks.timers')), timerBox,
      h('div', { class: 'row', style: 'margin-top:8px' }, nameIn, minIn, h('span', { class: 'muted' }, t('tasks.minutes')),
        h('button', { class: 'btn small primary', onclick: () => {
          const mins = Math.max(1, Math.min(999, +minIn.value || 1));
          const tm = HB.startTimer('t-' + Date.now(), nameIn.value.trim() || `${mins} ${t('tasks.minutes')}`, mins * 60000, Date.now());
          timers.push(tm); ctx.set('timers', timers); nameIn.value = ''; drawTimers();
        } }, t('common.start')))));
  draw(); updateReset();

  const tick = setInterval(() => {
    updateReset();
    const now = Date.now();
    for (const tm of HB.dueTimers(timers, now)) {
      ctx.toast(t('tasks.timerDone', { label: tm.label }), 5000); ctx.beep();
      try { new Notification(t('app.title'), { body: t('tasks.timerDone', { label: tm.label }), silent: true }); } catch { /* optional */ }
      timers = timers.filter((x) => x.id !== tm.id); ctx.set('timers', timers); drawTimers();
    }
    timerBox.querySelectorAll('b[data-end]').forEach((b) => { b.textContent = fmt(+b.dataset.end - now); });
  }, 1000);
  return () => clearInterval(tick);
};
