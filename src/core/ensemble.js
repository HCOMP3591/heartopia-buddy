'use strict';
// Ensemble play: split a song into parts, one per player, so several accounts together play the whole song.
// Everything here is deterministic from the song file, so every PC that loads the same file gets the same
// parts, the same shared transpose and the same fingerprint.

const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = (m) => BLACK.has(((m % 12) + 12) % 12);

// One part per (track, channel). Parts without notes are dropped.
function partsFromSong(song) {
  const parts = [];
  song.tracks.forEach((tr, ti) => {
    const byCh = new Map();
    for (const n of tr.notes) {
      const ch = n.ch ?? 0;
      if (!byCh.has(ch)) byCh.set(ch, []);
      byCh.get(ch).push(n);
    }
    for (const [ch, notes] of [...byCh.entries()].sort((a, b) => a[0] - b[0])) {
      const mids = notes.map((n) => n.midi);
      parts.push({
        id: `t${ti}c${ch}`, kind: 'track', track: ti, ch, name: tr.name || '', prog: notes[0].prog ?? 0,
        notes, lo: Math.min(...mids), hi: Math.max(...mids),
      });
    }
  });
  return parts;
}

// Split notes into melody (top voice), bass (bottom voice) and harmony (everything between),
// grouping notes that start within `windowMs` of each other as one chord.
function splitRoles(notes, { windowMs = 35 } = {}) {
  const sorted = [...notes].sort((a, b) => a.startMs - b.startMs || a.midi - b.midi);
  const melody = [], harmony = [], bass = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].startMs - sorted[i].startMs <= windowMs) j++;
    const chord = sorted.slice(i, j + 1).sort((a, b) => a.midi - b.midi);
    melody.push(chord[chord.length - 1]);
    if (chord.length >= 2) bass.push(chord[0]);
    harmony.push(...chord.slice(chord.length >= 2 ? 1 : 0, -1));
    i = j + 1;
  }
  const mk = (role, list) => {
    const mids = list.map((n) => n.midi);
    return { id: 'role-' + role, kind: 'role', role, notes: list, lo: list.length ? Math.min(...mids) : 0, hi: list.length ? Math.max(...mids) : 0 };
  };
  return [mk('melody', melody), mk('harmony', harmony), mk('bass', bass)].filter((p) => p.notes.length);
}

// Shift (-6..+5 semitones) that leaves the fewest black-key notes across the WHOLE song.
// Shared by every player, so parts stay in tune with each other even on white-key-only layouts.
function sharedTranspose(allNotes) {
  let best = 0, bestCount = Infinity;
  for (const t of [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6]) {
    let c = 0;
    for (const n of allNotes) if (isBlack(n.midi + t)) c++;
    if (c < bestCount) { bestCount = c; best = t; }
  }
  return { transpose: best, blackLeft: bestCount };
}

// Whole-octave shift that puts the most notes of a part inside the layout's range.
// Moving the whole part keeps its melody line intact; mapToLayout still folds stragglers.
function octaveFit(notes, layout, transpose = 0) {
  const mids = layout.keys.map((k) => k.midi);
  const lo = Math.min(...mids), hi = Math.max(...mids);
  let best = 0, bestIn = -1;
  for (const k of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
    let inside = 0;
    for (const n of notes) { const m = n.midi + transpose + 12 * k; if (m >= lo && m <= hi) inside++; }
    if (inside > bestIn) { bestIn = inside; best = k; }
  }
  return { octave: best, inside: bestIn, total: notes.length };
}

// A layout without black keys cannot play sharps: snap them down to the white key below.
function snapToLayout(notes, layout) {
  const have = new Set(layout.keys.map((k) => ((k.midi % 12) + 12) % 12));
  return notes.map((n) => {
    let m = n.midi;
    for (let d = 0; d < 12 && !have.has(((m % 12) + 12) % 12); d++) m--;
    return m === n.midi ? n : { ...n, midi: m };
  });
}

// Notes for one player: their part, moved by the shared transpose and the part's best octave.
function partNotes(part, layout, transpose) {
  const { octave } = octaveFit(part.notes, layout, transpose);
  const moved = part.notes.map((n) => ({ ...n, midi: n.midi + transpose + 12 * octave }));
  return { notes: snapToLayout(moved, layout), octave };
}

// Short fingerprint of the song's notes so players can check they loaded the same file.
function fingerprint(song) {
  let h = 5381;
  for (const tr of song.tracks) for (const n of tr.notes) {
    h = ((h * 33) ^ (n.midi + Math.round(n.startMs) * 131)) >>> 0;
  }
  return h.toString(36).slice(-5).padStart(5, '0');
}

// Ensemble code: "HB1.<fingerprint>.<transpose>.<startAtSeconds>" — shared in chat so everyone starts together.
function makeCode({ fp, transpose, startAt }) {
  return `HB1.${fp}.${transpose}.${Math.round(startAt / 1000)}`;
}
function parseCode(code) {
  const m = /^HB1\.([0-9a-z]{5})\.(-?\d{1,2})\.(\d{9,11})$/.exec(String(code || '').trim());
  if (!m) return null;
  return { fp: m[1], transpose: +m[2], startAt: +m[3] * 1000 };
}

Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}),
  { partsFromSong, splitRoles, sharedTranspose, octaveFit, snapToLayout, partNotes, fingerprint, makeCode, parseCode, isBlack });
