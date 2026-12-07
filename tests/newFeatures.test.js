const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { writeMidi } = require('../src/core/midiWrite');
const { parseMidi } = require('../src/core/midi');
const { planRecipes } = require('../src/core/recipes');
const { buildDrawSequence } = require('../src/core/draw');
const { enframe, deframe, binarizeRegression, postprocess, TRANSCRIBE } = require('../src/core/transcribePost');
const { readBundleFromDir } = require('../src/main/bundle');

const bundle = readBundleFromDir(path.join(__dirname, '..', 'data'));

test('writeMidi output reads back with the same notes', () => {
  const notes = [{ midi: 60, startMs: 0, durMs: 500, vel: 90 }, { midi: 64, startMs: 250, durMs: 250, vel: 70 }, { midi: 67, startMs: 1000, durMs: 1000 }];
  const back = parseMidi(writeMidi(notes, { name: '테스트' })).tracks.flatMap((t) => t.notes);
  assert.strictEqual(back.length, 3);
  for (const n of notes) {
    const b = back.find((x) => x.midi === n.midi);
    assert.ok(Math.abs(b.startMs - n.startMs) < 2 && Math.abs(b.durMs - n.durMs) < 2);
  }
});

test('planRecipes expands dishes made from other dishes', () => {
  const recipes = [
    { id: 'recipe-a', ingredients: [{ item: 'recipe-b', qty: 2 }, { item: 'item-egg', qty: 1 }] },
    { id: 'recipe-b', ingredients: [{ item: 'item-milk', qty: 1 }] },
  ];
  const p = planRecipes(recipes, [{ id: 'recipe-a', qty: 3 }]);
  assert.deepStrictEqual(p.cook, [{ recipeId: 'recipe-b', qty: 6 }]);
  const raw = Object.fromEntries(p.raw.map((r) => [r.itemId, r.qty]));
  assert.deepStrictEqual(raw, { 'item-egg': 3, 'item-milk': 6 });
});

test('every recipe ingredient resolves to a known item or recipe', () => {
  const ids = new Set([...bundle.items, ...bundle.recipes, ...bundle.plants, ...Object.values(bundle.collections).flat()].map((x) => x.id));
  const missing = bundle.recipes.flatMap((r) => r.ingredients.map((i) => i.item)).filter((id) => !ids.has(id));
  assert.deepStrictEqual([...new Set(missing)], []);
});

test('every collection entry has a Korean name and Korean how-to', () => {
  for (const [cat, list] of Object.entries(bundle.collections)) {
    for (const it of list) {
      assert.ok(it.names.ko && /[가-힣]/.test(it.names.ko), `${cat} ${it.id} ko name`);
      assert.ok(it.how && it.how.ko, `${cat} ${it.id} ko how`);
    }
  }
});

test('piano layouts map unique keys and the 37-key piano spans C3..C6 chromatically', () => {
  for (const l of bundle.pianoLayouts) {
    const keys = l.keys.map((k) => k.key);
    assert.strictEqual(new Set(keys).size, keys.length, l.id);
    assert.deepStrictEqual(l.rows.flat().sort(), [...keys].sort(), l.id + ' rows cover keys');
  }
  const p37 = bundle.pianoLayouts.find((l) => l.id === 'heartopia-37');
  const midis = p37.keys.map((k) => k.midi).sort((a, b) => a - b);
  assert.deepStrictEqual(midis, Array.from({ length: 37 }, (_, i) => 48 + i));
});

test('palette has 125 colours and canvases have sizes', () => {
  const pal = bundle.palettes[0];
  assert.strictEqual(pal.groups.flatMap((g) => g.shades).length, 125);
  const items = bundle.canvases.groups.flatMap((g) => g.items);
  assert.ok(items.length >= 60);
  assert.ok(items.every((c) => c.w > 0 && c.h > 0 && c.names.en));
});

test('draw sequence clicks every point of a multi-step colour before painting', () => {
  const rect = { x0: 0, y0: 0, x1: 100, y1: 100, cols: 10, rows: 10 };
  const items = buildDrawSequence([{ color: 'c', cells: [{ col: 0, row: 0 }] }], rect, { c: [{ x: 500, y: 10 }, { x: 520, y: 60 }] });
  const moves = items.filter((i) => i.action === 'move');
  assert.deepStrictEqual(moves.slice(0, 2).map((m) => [m.x, m.y]), [[500, 10], [520, 60]]);
  assert.strictEqual(moves.length, 3);
});

test('transcription windows overlap by half and deframe restores the length', () => {
  const audio = new Float32Array(TRANSCRIBE.SEGMENT * 2.3);
  const segs = enframe(audio);
  assert.strictEqual(segs.length, 5); // padded to 3 segments -> 5 half-overlapping windows
  const F = 1001, C = 2;
  const outs = segs.map(() => new Float32Array(F * C));
  const d = deframe(outs, F, C);
  assert.strictEqual(d.frames, 3 * (F - 1));
});

test('regression peaks give sub-frame onset times', () => {
  const col = new Float32Array(20);
  col.set([0.1, 0.5, 0.9, 0.7, 0.2], 8); // peak at frame 10, leaning right
  const r = binarizeRegression(col, 0.3, 2);
  assert.strictEqual(r.bin[10], 1);
  assert.strictEqual(r.bin.reduce((a, b) => a + b, 0), 1);
  assert.ok(r.shift[10] > -0.5 && r.shift[10] < 0.5);
});

test('postprocess turns onset + frame activity into a note', () => {
  const frames = 200, C = TRANSCRIBE.CLASSES, k = 39; // midi 60
  const z = () => new Float32Array(frames * C);
  const maps = { frame: z(), regOnset: z(), regOffset: z(), velocity: z() };
  const on = [0.1, 0.6, 1, 0.6, 0.1];
  on.forEach((v, i) => { maps.regOnset[(48 + i) * C + k] = v; });
  for (let f = 50; f < 120; f++) { maps.frame[f * C + k] = 0.9; maps.velocity[f * C + k] = 0.6; }
  const notes = postprocess(maps, frames);
  assert.strictEqual(notes.length, 1);
  assert.strictEqual(notes[0].midi, 60);
  assert.ok(Math.abs(notes[0].startMs - 500) < 15, String(notes[0].startMs));
  assert.ok(Math.abs(notes[0].startMs + notes[0].durMs - 1200) < 20, String(notes[0].durMs));
});
