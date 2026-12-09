'use strict';
const test = require('node:test');
const assert = require('node:assert');
const B = require('../src/core/buildplan');

function sample() {
  const p = B.newPlan('Cottage', 1000);
  p.items = [
    { id: 'a', name: 'Wooden chair', qty: 2, have: 2, skip: false },
    { id: 'b', name: 'Rose lamp', qty: 1, have: 0, skip: false },
    { id: 'c', name: 'Fountain', qty: 1, have: 0, skip: true },
  ];
  p.steps = [
    { id: 's1', text: 'Put chairs by the window', items: ['a'], done: false, skip: false },
    { id: 's2', text: 'Fountain in the yard', items: ['c'], done: false, skip: false },
    { id: 's3', text: 'Lamp and chair corner', items: ['a', 'b', 'c'], done: false, skip: false },
    { id: 's4', text: 'Paint the walls', items: [], done: false, skip: false },
  ];
  return p;
}

test('summary ignores skipped items', () => {
  const s = B.planSummary(sample());
  assert.deepStrictEqual({ need: s.need, ready: s.ready, skipped: s.skipped, missing: s.missing }, { need: 3, ready: 2, skipped: 1, missing: 1 });
});

test('steps whose every item is skipped drop out of the guide', () => {
  const p = sample();
  const g = B.guideSteps(p);
  assert.deepStrictEqual(g.map((x) => x.step.id), ['s1', 's3', 's4']);
  assert.strictEqual(g[1].blocked, true, 'lamp still missing');
  assert.deepStrictEqual(g[1].uses.map((i) => i.id), ['a', 'b'], 'skipped fountain not listed');
  p.steps[3].skip = true;
  assert.strictEqual(B.guideSteps(p).length, 2);
});

test('share code round-trips without progress or images', async () => {
  const p = sample();
  p.steps[0].img = 'data:image/jpeg;base64,xxxx';
  const code = await B.encodePlan(p);
  assert.match(code, /^HBB1\.[A-Za-z0-9_-]+$/);
  const q = await B.decodePlan(code, 2000);
  assert.strictEqual(q.name, 'Cottage');
  assert.deepStrictEqual(q.items.map((i) => [i.name, i.qty, i.have, i.skip]), [['Wooden chair', 2, 0, false], ['Rose lamp', 1, 0, false], ['Fountain', 1, 0, false]]);
  assert.deepStrictEqual(q.steps.map((s) => [s.text, s.items]), p.steps.map((s) => [s.text, s.items]));
  assert.ok(!q.steps[0].img);
});

test('bad codes are rejected', async () => {
  assert.strictEqual(await B.decodePlan('nope'), null);
  assert.strictEqual(await B.decodePlan('HBB1.abc'), null);
  assert.strictEqual(await B.decodePlan('HB1.abcde.0.1234567890'), null);
});
