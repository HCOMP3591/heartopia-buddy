'use strict';
// Turns colour groups (from drawOrder) into timed mouse items for the sequencer.
// colorPos: { [paletteIndex]: {x,y} } screen px of each colour swatch.
function buildDrawSequence(groups, rect, colorPos, opts = {}) {
  const stepMs = opts.stepMs || 80;
  const drag = !!opts.drag;
  const items = [];
  let T = 0;
  const at = (extra, o) => items.push({ atMs: T + extra, op: 'mouse', ...o });
  const hold = Math.max(10, stepMs * 0.3);

  const center = (cell) => HB_cellCenter(rect, cell.col, cell.row);

  const click = (q, gap) => {
    at(0, { action: 'move', x: q.x, y: q.y });
    at(1, { action: 'down' }); at(41, { action: 'up' });
    T += gap;
  };
  // Palette paging: the game shows one colour group at a time and pages with < > arrows.
  // opts.nav = { next, prev, start, groupOf: {color: group}, pageMs }
  const nav = opts.nav;
  let curGroup = nav ? (nav.start || 1) : 0;

  for (const grp of groups) {
    const p = colorPos[grp.color];
    if (!p) throw new Error(`No position set for colour ${grp.color}`);
    if (nav) {
      const target = nav.groupOf[grp.color];
      if (!target) throw new Error(`No group for colour ${grp.color}`);
      const arrow = target > curGroup ? nav.next : nav.prev;
      for (let k = Math.abs(target - curGroup); k > 0; k--) click(arrow, nav.pageMs || 300);
      if (target !== curGroup) T += 150; // let the page settle before picking the slot
      curGroup = target;
    }
    // A colour can need several clicks (e.g. palette group tab, then shade slot).
    for (const q of Array.isArray(p) ? p : [p]) {
      if (!q) throw new Error(`No position set for colour ${grp.color}`);
      click(q, 200);
    }
    if (!drag) {
      for (const cell of grp.cells) {
        const c = center(cell);
        at(0, { action: 'move', x: c.x, y: c.y });
        at(1, { action: 'down' }); at(1 + hold, { action: 'up' });
        T += stepMs;
      }
    } else {
      let i = 0;
      while (i < grp.cells.length) {
        let j = i;
        while (j + 1 < grp.cells.length && grp.cells[j + 1].row === grp.cells[j].row && grp.cells[j + 1].col === grp.cells[j].col + 1) j++;
        const first = center(grp.cells[i]);
        at(0, { action: 'move', x: first.x, y: first.y });
        at(1, { action: 'down' });
        for (let k = i + 1; k <= j; k++) { T += stepMs; const c = center(grp.cells[k]); at(0, { action: 'move', x: c.x, y: c.y }); }
        at(Math.max(10, stepMs * 0.3), { action: 'up' });
        T += stepMs;
        i = j + 1;
      }
    }
  }
  if (nav) items.endGroup = curGroup;
  return items;
}

// cellCenter lives in calibration.js; resolve lazily so this file works in node and in the browser.
function HB_cellCenter(rect, col, row) {
  const f = (typeof module !== 'undefined' && typeof require === 'function') ? require('./calibration').cellCenter : globalThis.HB.cellCenter;
  return f(rect, col, row);
}

Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { buildDrawSequence });
