const test = require('node:test');
const assert = require('node:assert');
const { parseMidi } = require('../src/core/midi');

const vlq = (n) => {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
};
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n) => [(n >> 8) & 255, n & 255];
const track = (bytes) => [0x4d, 0x54, 0x72, 0x6b, ...u32(bytes.length), ...bytes];
const file = (fmt, div, tracks) =>
  Uint8Array.from([0x4d, 0x54, 0x68, 0x64, ...u32(6), ...u16(fmt), ...u16(tracks.length), ...u16(div), ...tracks.flat()]);
const tempo = (dt, us) => [...vlq(dt), 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255];
const on = (dt, n, v = 90) => [...vlq(dt), 0x90, n, v];
const off = (dt, n) => [...vlq(dt), 0x80, n, 0];
const end = [0, 0xff, 0x2f, 0];

test('single note at 120bpm lasts 500ms per quarter', () => {
  const m = parseMidi(file(0, 480, [track([...on(0, 60), ...off(480, 60), ...end])]));
  assert.deepStrictEqual(m.tracks[0].notes, [{ midi: 60, startMs: 0, durMs: 500, ch: 0, prog: 0 }]);
  assert.strictEqual(m.durationMs, 500);
});

test('tempo change halves duration after it', () => {
  const m = parseMidi(file(0, 480, [track([
    ...tempo(0, 500000), ...on(0, 60), ...off(480, 60),
    ...tempo(0, 250000), ...on(0, 62), ...off(480, 62), ...end])]));
  assert.deepStrictEqual(m.tracks[0].notes[1], { midi: 62, startMs: 500, durMs: 250, ch: 0, prog: 0 });
});

test('running status and velocity-0 note-off', () => {
  const bytes = [...vlq(0), 0x90, 60, 90, ...vlq(480), 62, 90, ...vlq(480), 60, 0, ...vlq(0), 62, 0, ...end];
  const m = parseMidi(file(0, 480, [track(bytes)]));
  const n = m.tracks[0].notes.sort((a, b) => a.midi - b.midi);
  assert.strictEqual(n.length, 2);
  assert.deepStrictEqual(n[0], { midi: 60, startMs: 0, durMs: 1000, ch: 0, prog: 0 });
  assert.deepStrictEqual(n[1], { midi: 62, startMs: 500, durMs: 500, ch: 0, prog: 0 });
});

test('multiple tracks keep names; empty track has no notes', () => {
  const name = (s) => [0, 0xff, 3, s.length, ...Buffer.from(s)];
  const m = parseMidi(file(1, 480, [
    track([...name('Melody'), ...on(0, 64), ...off(480, 64), ...end]),
    track([...name('Empty'), ...end]),
  ]));
  assert.strictEqual(m.tracks[0].name, 'Melody');
  assert.strictEqual(m.tracks[1].notes.length, 0);
});

test('garbage input throws a readable error', () => {
  assert.throws(() => parseMidi(Uint8Array.from([1, 2, 3])), /MIDI/);
});

test('notes remember their channel and instrument program', () => {
  const prog = (dt, ch, p) => [...vlq(dt), 0xc0 | ch, p];
  const bytes = [...prog(0, 1, 24), ...vlq(0), 0x91, 52, 80, ...vlq(480), 0x81, 52, 0, ...vlq(0), 0x90, 72, 80, ...vlq(480), 0x80, 72, 0, ...end];
  const n = parseMidi(file(0, 480, [track(bytes)])).tracks[0].notes;
  assert.deepStrictEqual(n.map((x) => [x.midi, x.ch, x.prog]), [[52, 1, 24], [72, 0, 0]]);
});
