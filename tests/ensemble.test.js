const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const E = require('../src/core/ensemble');
const layouts = require('../data/piano-layouts.json');
const L = (id) => layouts.find((l) => l.id === id);
const n = (midi, startMs, ch = 0) => ({ midi, startMs, durMs: 200, ch, prog: 0 });

test('one part per track and channel', () => {
  const song = { tracks: [{ name: 'Band', notes: [n(60, 0, 0), n(40, 0, 1), n(62, 500, 0)] }, { name: 'Empty', notes: [] }] };
  const parts = E.partsFromSong(song);
  assert.deepStrictEqual(parts.map((p) => [p.id, p.notes.length, p.lo, p.hi]), [['t0c0', 2, 60, 62], ['t0c1', 1, 40, 40]]);
});

test('roles: top voice is melody, bottom is bass, the rest is harmony', () => {
  const notes = [n(48, 0), n(64, 5), n(72, 10), n(55, 500), n(76, 500), n(77, 1000)];
  const r = Object.fromEntries(E.splitRoles(notes).map((p) => [p.role, p.notes.map((x) => x.midi)]));
  assert.deepStrictEqual(r, { melody: [72, 76, 77], harmony: [64], bass: [48, 55] });
});

test('shared transpose removes sharps for the whole song', () => {
  // G major has one sharp (F#); the shared shift finds one with none
  const gMajor = [67, 69, 71, 72, 74, 76, 78].map((m, i) => n(m, i * 100));
  const { transpose, blackLeft } = E.sharedTranspose(gMajor);
  assert.strictEqual(blackLeft, 0);
  assert.ok(gMajor.every((x) => !E.isBlack(x.midi + transpose)));
});

test('a part moves by whole octaves into the layout range', () => {
  const low = [36, 38, 40, 41, 43].map((m, i) => n(m, i * 100));
  const fit = E.octaveFit(low, L('heartopia-15'), 0);
  assert.strictEqual(fit.inside, 5);
  const { notes } = E.partNotes({ notes: low }, L('heartopia-15'), 0);
  const keys = new Set(L('heartopia-15').keys.map((k) => k.midi));
  assert.ok(notes.every((x) => keys.has(x.midi)), 'every note lands on a real key');
});

test('white-key layouts snap leftover sharps down', () => {
  const out = E.snapToLayout([n(61, 0), n(60, 0)], L('heartopia-22'));
  assert.deepStrictEqual(out.map((x) => x.midi), [60, 60]);
  assert.deepStrictEqual(E.snapToLayout([n(61, 0)], L('heartopia-37')).map((x) => x.midi), [61]);
});

test('fingerprint is stable and code round-trips', () => {
  const song = { tracks: [{ notes: [n(60, 0), n(64, 250)] }] };
  const fp = E.fingerprint(song);
  assert.match(fp, /^[0-9a-z]{5}$/);
  assert.strictEqual(fp, E.fingerprint(JSON.parse(JSON.stringify(song))));
  assert.notStrictEqual(fp, E.fingerprint({ tracks: [{ notes: [n(60, 0), n(65, 250)] }] }));
  const code = E.makeCode({ fp, transpose: -3, startAt: Date.parse('2026-12-08T12:00:00Z') });
  assert.deepStrictEqual(E.parseCode(code), { fp, transpose: -3, startAt: Date.parse('2026-12-08T12:00:00Z') });
  assert.strictEqual(E.parseCode('nope'), null);
});

test('real 3-part file: every player gets a playable part', () => {
  const { parseMidi } = require('../src/core/midi');
  const { writeMidi } = require('../src/core/midiWrite');
  const song = parseMidi(writeMidi([n(72, 0), n(76, 500), n(60, 0), n(64, 500), n(36, 0), n(43, 500)]));
  const parts = E.splitRoles(song.tracks.flatMap((t) => t.notes));
  assert.strictEqual(parts.length, 3);
  const { transpose } = E.sharedTranspose(song.tracks.flatMap((t) => t.notes));
  for (const p of parts) {
    const { notes } = E.partNotes(p, L('heartopia-15'), transpose);
    assert.strictEqual(notes.length, p.notes.length);
  }
});

test('NTP offset formula and timestamp decoding', () => {
  const { offsetFrom, readTimestamp } = require('../src/main/ntp');
  // client sent at 1000, server got it at 1600 and replied at 1601, client heard back at 1201 -> clock is 500 ms behind
  assert.deepStrictEqual(offsetFrom(1000, 1600, 1601, 1201), { offsetMs: 500, rttMs: 200 });
  const b = Buffer.alloc(8); b.writeUInt32BE(2208988800 + 10, 0); b.writeUInt32BE(2 ** 31, 4);
  assert.strictEqual(readTimestamp(b, 0), 10500);
});
