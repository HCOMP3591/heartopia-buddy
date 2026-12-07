'use strict';
const dueTimers = (timers, nowMs) => timers.filter((t) => t.endsAtMs <= nowMs);
const startTimer = (id, label, durationMs, nowMs) => ({ id, label, endsAtMs: nowMs + durationMs });
module.exports = { dueTimers, startTimer };
