'use strict';
const MIN_HOLD_MS = 20;

// Fold midi into [min,max] by octave, then snap to the nearest layout key.
function mapToLayout(notes, layout, opts = {}) {
  const keys = (layout && layout.keys) || [];
  const transpose = opts.transpose || 0;
  if (!keys.length || !notes.length) return { events: [], folded: 0, dropped: notes.length };
  const lo = Math.min(...keys.map((k) => k.midi));
  const hi = Math.max(...keys.map((k) => k.midi));
  let folded = 0;
  const perKey = new Map();

  for (const n of notes) {
    let m = n.midi + transpose;
    const orig = m;
    while (m < lo) m += 12;
    while (m > hi) m -= 12;
    if (m < lo) m = lo; // range narrower than an octave
    if (m !== orig) folded++;
    let best = keys[0];
    for (const k of keys) if (Math.abs(k.midi - m) < Math.abs(best.midi - m)) best = k;
    if (!perKey.has(best.key)) perKey.set(best.key, []);
    perKey.get(best.key).push({ start: n.startMs, end: n.startMs + Math.max(n.durMs, MIN_HOLD_MS) });
  }

  const events = [];
  for (const [key, list] of perKey) {
    list.sort((a, b) => a.start - b.start);
    list.forEach((n, i) => {
      let end = n.end;
      const next = list[i + 1];
      if (next && next.start <= end) end = Math.max(n.start + 1, next.start - 1);
      events.push({ atMs: n.start, type: 'down', key });
      events.push({ atMs: end, type: 'up', key });
    });
  }
  events.sort((a, b) => a.atMs - b.atMs || (a.type === 'up' ? -1 : 1));
  return { events, folded, dropped: 0 };
}

Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { mapToLayout, MIN_HOLD_MS });