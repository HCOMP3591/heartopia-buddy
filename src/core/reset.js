'use strict';
const MIN = 60000, DAY = 86400000;

// "Server local time" = UTC + tzOffsetMin. Returns UTC ms of the most recent daily reset.
function lastReset(nowMs, { hour = 6, tzOffsetMin = 0 } = {}) {
  const local = nowMs + tzOffsetMin * MIN;
  let dayStart = Math.floor(local / DAY) * DAY + hour * 3600000;
  if (dayStart > local) dayStart -= DAY;
  return dayStart - tzOffsetMin * MIN;
}

// Most recent Saturday reset (weekday 6).
function lastWeeklyReset(nowMs, cfg = {}) {
  const { tzOffsetMin = 0 } = cfg;
  let r = lastReset(nowMs, cfg);
  for (let i = 0; i < 7; i++) {
    const wd = new Date(r + tzOffsetMin * MIN).getUTCDay();
    if (wd === 6) return r;
    r -= DAY;
  }
  return r;
}

const needsReset = (lastCheckedMs, nowMs, cfg) => lastCheckedMs < lastReset(nowMs, cfg);
const needsWeeklyReset = (lastCheckedMs, nowMs, cfg) => lastCheckedMs < lastWeeklyReset(nowMs, cfg);

Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { lastReset, lastWeeklyReset, needsReset, needsWeeklyReset });