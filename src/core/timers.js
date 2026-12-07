'use strict';
const dueTimers = (timers, nowMs) => timers.filter((t) => t.endsAtMs <= nowMs);
const startTimer = (id, label, durationMs, nowMs) => ({ id, label, endsAtMs: nowMs + durationMs });
Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { dueTimers, startTimer });