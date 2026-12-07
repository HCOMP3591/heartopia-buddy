'use strict';
// Runs timed items. Clock is injectable so it can be tested without real time.
function createSequencer({ now, sleep, exec, cleanup }) {
  let stopped = false;
  return {
    stop() { stopped = true; },
    async run(items, { speed = 1, onProgress } = {}) {
      stopped = false;
      const t0 = now();
      let error;
      try {
        for (let i = 0; i < items.length; i++) {
          if (stopped) break;
          const due = items[i].atMs / speed;
          const wait = due - (now() - t0);
          if (wait > 0) await sleep(wait);
          if (stopped) break;
          exec(items[i]);
          if (onProgress && (i % 8 === 0 || i === items.length - 1)) onProgress(i + 1, items.length);
        }
      } catch (e) {
        error = e && e.message ? e.message : String(e);
        stopped = true;
      }
      if (stopped && cleanup) { try { cleanup(); } catch { /* ignore */ } }
      return { stopped, error };
    },
  };
}
Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { createSequencer });