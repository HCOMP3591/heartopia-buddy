'use strict';
// Turns colour groups (from drawOrder) into timed mouse items for the sequencer.
// colorPos: { [paletteIndex]: {x,y} } screen px of each colour swatch.
// Games read input once per frame, so the cursor rests a moment before each press and every press
// is held across at least one frame. Otherwise presses get dropped or land on the previous cell.
function pressTiming(stepMs) {
  const settle = Math.max(16, Math.round(stepMs * 0.25));
  const hold = Math.max(24, Math.round(stepMs * 0.35));
  return { settle, hold, step: Math.max(stepMs, settle + hold + 12) };
}

function buildDrawSequence(groups, rect, colorPos, opts = {}) {
  const stepMs = opts.stepMs || 80;
  const drag = !!opts.drag;
  const { settle, hold, step } = pressTiming(stepMs);
  const items = [];
  let T = 0;
  const at = (extra, o) => items.push({ atMs: T + extra, op: 'mouse', ...o });

  const center = (cell) => HB_cellCenter(rect, cell.col, cell.row);

  // Palette clicks get more time: the game animates the page and the slot highlight.
  const click = (q, gap) => {
    at(0, { action: 'move', x: q.x, y: q.y });
    at(40, { action: 'down' }); at(100, { action: 'up' });
    T += Math.max(gap, 140);
  };
  // Palette paging: the game shows one colour group at a time and pages left/right.
  // opts.nav = { next, prev, start, groupOf: {color: group}, pageMs }
  const nav = opts.nav;
  let curGroup = nav ? (nav.start || 1) : 0;
  let cells = 0;
  // nav.home = N: press "previous" N times first. Group 1 is the far left, so the palette ends up there
  // whatever group it was on, and drawing starts from a known group.
  if (nav && nav.home > 0) {
    for (let k = 0; k < nav.home; k++) click(nav.prev, nav.pageMs || 350);
    T += 200;
    curGroup = 1;
  }

  for (const grp of groups) {
    const p = colorPos[grp.color];
    if (!p) throw new Error(`No position set for colour ${grp.color}`);
    if (nav) {
      const target = nav.groupOf[grp.color];
      if (!target) throw new Error(`No group for colour ${grp.color}`);
      const arrow = target > curGroup ? nav.next : nav.prev;
      for (let k = Math.abs(target - curGroup); k > 0; k--) click(arrow, nav.pageMs || 350);
      if (target !== curGroup) T += 200; // let the page settle before picking the slot
      curGroup = target;
    }
    // A colour can need several clicks (e.g. palette group tab, then shade slot).
    for (const q of Array.isArray(p) ? p : [p]) {
      if (!q) throw new Error(`No position set for colour ${grp.color}`);
      click(q, 250);
    }
    if (!drag) {
      for (const cell of grp.cells) {
        const c = center(cell);
        at(0, { action: 'move', x: c.x, y: c.y, cell: ++cells });
        at(settle, { action: 'down' }); at(settle + hold, { action: 'up' });
        T += step;
      }
    } else {
      let i = 0;
      while (i < grp.cells.length) {
        let j = i;
        while (j + 1 < grp.cells.length && grp.cells[j + 1].row === grp.cells[j].row && grp.cells[j + 1].col === grp.cells[j].col + 1) j++;
        const first = center(grp.cells[i]);
        at(0, { action: 'move', x: first.x, y: first.y, cell: ++cells });
        at(settle, { action: 'down' });
        T += settle;
        for (let k = i + 1; k <= j; k++) { T += step; const c = center(grp.cells[k]); at(0, { action: 'move', x: c.x, y: c.y, cell: ++cells }); }
        at(hold, { action: 'up' });
        T += hold + 12;
        i = j + 1;
      }
    }
  }
  // Park the cursor off the canvas so its hover highlight doesn't hide the last cell.
  if (opts.park && items.length) { at(0, { action: 'move', x: opts.park.x, y: opts.park.y }); T += 50; }
  if (nav) items.endGroup = curGroup;
  items.cells = cells;
  items.durationMs = T;
  return items;
}

// cellCenter lives in calibration.js; resolve lazily so this file works in node and in the browser.
function HB_cellCenter(rect, col, row) {
  const f = (typeof module !== 'undefined' && typeof require === 'function') ? require('./calibration').cellCenter : globalThis.HB.cellCenter;
  return f(rect, col, row);
}

Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { buildDrawSequence, pressTiming });
