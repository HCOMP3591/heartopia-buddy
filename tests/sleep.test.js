const test = require('node:test');
const assert = require('node:assert');
const { preciseSleep } = require('../src/core/sleep');

test('preciseSleep lands within a few ms of the target', async () => {
  for (const ms of [5, 30, 120]) {
    const t0 = performance.now();
    await preciseSleep(ms);
    const d = performance.now() - t0;
    assert.ok(d >= ms - 0.5 && d < ms + 8, `${ms}ms slept ${d.toFixed(1)}ms`);
  }
});
test('zero or negative returns immediately', async () => {
  const t0 = performance.now();
  await preciseSleep(0); await preciseSleep(-5);
  assert.ok(performance.now() - t0 < 5);
});
