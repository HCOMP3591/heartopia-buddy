'use strict';
// Sleeps close to `ms`: coarse timer for the bulk, busy-wait for the last ~18ms.
// (Windows timers can overshoot by ~15ms, which is audible in a song.)
const SPIN_MS = 18;
function preciseSleep(ms) {
  return new Promise((resolve) => {
    const target = performance.now() + ms;
    const finish = () => { while (performance.now() < target) { /* spin */ } resolve(); };
    if (ms > SPIN_MS + 2) setTimeout(finish, ms - SPIN_MS); else finish();
  });
}
Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { preciseSleep });
