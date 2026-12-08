'use strict';
// Minimal Standard MIDI File parser (format 0/1, tempo map, running status).

function parseMidi(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let p = 0;
  const u8 = () => { if (p >= b.length) throw new Error('Invalid MIDI file: unexpected end'); return b[p++]; };
  const u16 = () => (u8() << 8) | u8();
  const u32 = () => ((u8() << 24) | (u8() << 16) | (u8() << 8) | u8()) >>> 0;
  const tag = () => String.fromCharCode(u8(), u8(), u8(), u8());
  const vlq = () => { let v = 0, c; do { c = u8(); v = (v << 7) | (c & 0x7f); } while (c & 0x80); return v; };

  if (b.length < 14 || tag() !== 'MThd') throw new Error('Invalid MIDI file: missing header');
  const hlen = u32();
  u16(); // format (0/1 treated the same)
  const ntrks = u16();
  const division = u16();
  p = 8 + hlen;
  if (division & 0x8000) throw new Error('Invalid MIDI file: SMPTE timing is not supported');

  const tempos = [{ tick: 0, us: 500000 }];
  const raw = [];

  for (let t = 0; t < ntrks && p < b.length; t++) {
    if (tag() !== 'MTrk') throw new Error('Invalid MIDI file: bad track chunk');
    const len = u32();
    const endP = Math.min(p + len, b.length);
    let tick = 0, status = 0, name = '';
    const open = new Map();
    const notes = [];
    const program = new Map();
    while (p < endP) {
      tick += vlq();
      let s = b[p];
      if (s & 0x80) { status = s; p++; }
      else if (!status) throw new Error('Invalid MIDI file: running status without status');
      s = status;
      if (s === 0xff) {
        const type = u8(); const l = vlq();
        if (type === 0x51 && l === 3) tempos.push({ tick, us: (b[p] << 16) | (b[p + 1] << 8) | b[p + 2] });
        else if (type === 0x03) name = String.fromCharCode(...b.slice(p, p + l));
        p += l;
        if (type === 0x2f) { p = endP; break; }
      } else if (s === 0xf0 || s === 0xf7) {
        p += vlq();
      } else {
        const kind = s & 0xf0, ch = s & 0x0f;
        const d1 = u8();
        const d2 = (kind === 0xc0 || kind === 0xd0) ? 0 : u8();
        if (ch === 9) continue; // skip drums
        if (kind === 0xc0) { program.set(ch, d1); continue; }
        const k = `${ch}:${d1}`;
        if (kind === 0x90 && d2 > 0) {
          if (!open.has(k)) open.set(k, []);
          open.get(k).push(tick);
        } else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) {
          const st = open.get(k);
          if (st && st.length) notes.push({ midi: d1, a: st.shift(), b: tick, ch, prog: program.get(ch) ?? 0 });
        }
      }
    }
    for (const [k, st] of open) for (const a of st) { const ch = +k.split(':')[0]; notes.push({ midi: +k.split(':')[1], a, b: Math.max(a, endTickOf(notes, a)), ch, prog: program.get(ch) ?? 0 }); }
    p = endP;
    raw.push({ name, notes });
  }

  function endTickOf(_n, a) { return a; }

  tempos.sort((x, y) => x.tick - y.tick);
  const seg = [];
  let ms = 0, last = { tick: 0, us: tempos[0].tick === 0 ? tempos[0].us : 500000 };
  seg.push({ tick: 0, ms: 0, us: last.us });
  for (const tp of tempos) {
    if (tp.tick === 0) { seg[0].us = tp.us; last = { tick: 0, us: tp.us }; continue; }
    ms += ((tp.tick - last.tick) * last.us) / division / 1000;
    seg.push({ tick: tp.tick, ms, us: tp.us });
    last = { tick: tp.tick, us: tp.us };
  }
  const toMs = (tick) => {
    let s = seg[0];
    for (const x of seg) { if (x.tick <= tick) s = x; else break; }
    return s.ms + ((tick - s.tick) * s.us) / division / 1000;
  };

  let durationMs = 0;
  const tracks = raw.map((r) => ({
    name: r.name,
    notes: r.notes
      .map((n) => ({ midi: n.midi, startMs: round(toMs(n.a)), durMs: round(toMs(n.b) - toMs(n.a)), ch: n.ch, prog: n.prog }))
      .sort((x, y) => x.startMs - y.startMs || x.midi - y.midi),
  }));
  for (const t of tracks) for (const n of t.notes) durationMs = Math.max(durationMs, n.startMs + n.durMs);
  return { tracks, durationMs };
}

const round = (x) => Math.round(x * 1000) / 1000;

Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { parseMidi });