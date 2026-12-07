const test = require('node:test');
const assert = require('node:assert');
const { mapToLayout } = require('../src/core/piano');

const layout = { id: 't', name: 't', verified: false, keys: [
  { midi: 60, key: 'a' }, { midi: 62, key: 's' }, { midi: 64, key: 'd' }, { midi: 72, key: 'f' },
] };

test('in-range notes become down/up pairs in time order', () => {
  const r = mapToLayout([{ midi: 60, startMs: 0, durMs: 400 }, { midi: 62, startMs: 500, durMs: 100 }], layout);
  assert.deepStrictEqual(r.events, [
    { atMs: 0, type: 'down', key: 'a' }, { atMs: 400, type: 'up', key: 'a' },
    { atMs: 500, type: 'down', key: 's' }, { atMs: 600, type: 'up', key: 's' },
  ]);
  assert.strictEqual(r.folded, 0);
});

test('out-of-range notes fold by octave and are counted', () => {
  const r = mapToLayout([{ midi: 36, startMs: 0, durMs: 100 }], layout); // C2 -> C4 or C5
  assert.strictEqual(r.folded, 1);
  assert.ok(['a', 'f'].includes(r.events[0].key));
});

test('transpose shifts before mapping', () => {
  const r = mapToLayout([{ midi: 58, startMs: 0, durMs: 100 }], layout, { transpose: 2 });
  assert.strictEqual(r.events[0].key, 'a');
});

test('same key retriggered early releases first', () => {
  const r = mapToLayout([{ midi: 60, startMs: 0, durMs: 1000 }, { midi: 60, startMs: 200, durMs: 100 }], layout);
  const ups = r.events.filter((e) => e.type === 'up' && e.key === 'a');
  assert.ok(ups[0].atMs < 200);
});

test('empty notes or empty layout produce no events and do not throw', () => {
  assert.deepStrictEqual(mapToLayout([], layout).events, []);
  assert.deepStrictEqual(mapToLayout([{ midi: 60, startMs: 0, durMs: 10 }], { keys: [] }).events, []);
});
