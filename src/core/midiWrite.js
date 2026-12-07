'use strict';
// notes [{ midi, startMs, durMs, vel }] -> Standard MIDI File bytes (format 0, 120 bpm, 480 ticks per quarter).
function writeMidi(notes, opts = {}) {
  const PPQ = 480, TEMPO = 500000; // µs per quarter
  const msToTick = (ms) => Math.max(0, Math.round((ms * 1000 * PPQ) / TEMPO));
  const ev = [];
  for (const n of notes) {
    const m = Math.max(0, Math.min(127, Math.round(n.midi)));
    const v = Math.max(1, Math.min(127, Math.round(n.vel || 80)));
    const on = msToTick(n.startMs), off = Math.max(on + 1, msToTick(n.startMs + Math.max(1, n.durMs)));
    ev.push({ t: on, o: 1, b: [0x90, m, v] }, { t: off, o: 0, b: [0x80, m, 0] });
  }
  ev.sort((a, b) => a.t - b.t || a.o - b.o);
  const vlq = (n) => { const o = [n & 0x7f]; while ((n >>= 7)) o.unshift((n & 0x7f) | 0x80); return o; };
  const trk = [];
  const name = Array.from(new TextEncoder().encode(String(opts.name || 'Heartopia Buddy').slice(0, 60)));
  trk.push(0, 0xff, 0x03, ...vlq(name.length), ...name);
  trk.push(0, 0xff, 0x51, 0x03, (TEMPO >> 16) & 255, (TEMPO >> 8) & 255, TEMPO & 255);
  trk.push(0, 0xc0, 0); // acoustic grand piano
  let last = 0;
  for (const e of ev) { trk.push(...vlq(e.t - last), ...e.b); last = e.t; }
  trk.push(0, 0xff, 0x2f, 0);
  const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (PPQ >> 8) & 255, PPQ & 255,
    0x4d, 0x54, 0x72, 0x6b, ...u32(trk.length), ...trk]);
}
Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { writeMidi });
