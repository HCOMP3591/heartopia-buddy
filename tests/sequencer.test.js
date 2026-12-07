const test = require('node:test');
const assert = require('node:assert');
const { createSequencer } = require('../src/core/sequencer');
const { scanCode } = require('../src/core/keymap');

function fakeClock() {
  let t = 0;
  return { now: () => t, sleep: async (ms) => { t += ms; }, advance: (ms) => { t += ms; } };
}

test('executes items in order at their offsets', async () => {
  const c = fakeClock();
  const log = [];
  const seq = createSequencer({ now: c.now, sleep: c.sleep, exec: (it) => log.push([c.now(), it.key]) });
  await seq.run([{ atMs: 0, key: 'a' }, { atMs: 100, key: 'b' }, { atMs: 250, key: 'c' }]);
  assert.deepStrictEqual(log, [[0, 'a'], [100, 'b'], [250, 'c']]);
});

test('stop() halts remaining items and reports stopped', async () => {
  const c = fakeClock();
  const log = [];
  let seq;
  seq = createSequencer({ now: c.now, sleep: c.sleep, exec: (it) => { log.push(it.key); if (it.key === 'b') seq.stop(); } });
  const res = await seq.run([{ atMs: 0, key: 'a' }, { atMs: 10, key: 'b' }, { atMs: 20, key: 'c' }]);
  assert.deepStrictEqual(log, ['a', 'b']);
  assert.strictEqual(res.stopped, true);
});

test('onStop cleanup runs so no key stays held', async () => {
  const c = fakeClock();
  const down = new Set();
  let seq;
  seq = createSequencer({
    now: c.now, sleep: c.sleep,
    exec: (it) => { if (it.type === 'down') down.add(it.key); else down.delete(it.key); if (it.key === 'x') seq.stop(); },
    cleanup: () => down.clear(),
  });
  await seq.run([{ atMs: 0, type: 'down', key: 'x' }, { atMs: 50, type: 'up', key: 'x' }]);
  assert.strictEqual(down.size, 0);
});

test('exec errors stop the run and are reported, not thrown', async () => {
  const c = fakeClock();
  const seq = createSequencer({ now: c.now, sleep: c.sleep, exec: () => { throw new Error('boom'); } });
  const res = await seq.run([{ atMs: 0 }]);
  assert.match(res.error, /boom/);
});

test('speed factor scales offsets', async () => {
  const c = fakeClock();
  const log = [];
  const seq = createSequencer({ now: c.now, sleep: c.sleep, exec: () => log.push(c.now()) });
  await seq.run([{ atMs: 0 }, { atMs: 200 }], { speed: 2 });
  assert.deepStrictEqual(log, [0, 100]);
});

test('scanCode maps letters, digits, and rejects unknown', () => {
  assert.strictEqual(scanCode('q'), 0x10);
  assert.strictEqual(scanCode('Z'), 0x2c);
  assert.strictEqual(scanCode('1'), 0x02);
  assert.strictEqual(scanCode('space'), 0x39);
  assert.strictEqual(scanCode('???'), null);
});

test('stop() during a long wait ends the run quickly and still cleans up', async () => {
  const { preciseSleep } = require('../src/core/sleep');
  let cleaned = false;
  const seq = createSequencer({ now: () => performance.now(), sleep: preciseSleep, exec: () => {}, cleanup: () => { cleaned = true; } });
  const t0 = performance.now();
  const p = seq.run([{ atMs: 0 }, { atMs: 5000 }]);
  setTimeout(() => seq.stop(), 100);
  const res = await p;
  assert.strictEqual(res.stopped, true);
  assert.ok(performance.now() - t0 < 400, 'returned within 400ms');
  assert.ok(cleaned);
});
