'use strict';
// Pre/post-processing for the piano transcription model (Kong et al., "High-resolution Piano Transcription
// with Pedals by Regressing Onset and Offset Times", 2020). A faithful port of the reference
// piano_transcription_inference code so the JS output matches the Python implementation.

const SR = 16000, FPS = 100, SEGMENT = 10 * SR, CLASSES = 88, BEGIN_NOTE = 21;

// Split audio into 10 s windows with 50 % overlap (zero padded to a whole number of windows).
function enframe(audio, segment = SEGMENT) {
  const padded = Math.ceil(audio.length / segment) * segment;
  const x = new Float32Array(Math.max(padded, segment));
  x.set(audio.subarray(0, Math.min(audio.length, x.length)));
  const out = [];
  for (let p = 0; p + segment <= x.length; p += segment / 2) out.push(x.subarray(p, p + segment));
  return out;
}

// outs: array of Float32Array (frames*CLASSES, row major) per window, each with framesPerSeg (=1001) frames.
// Keeps the middle half of every window (first: start..75 %, last: 25 %..end), like the reference deframe().
function deframe(outs, framesPerSeg, classes = CLASSES) {
  if (outs.length === 1) return { data: outs[0].slice(0, framesPerSeg * classes), frames: framesPerSeg };
  const seg = framesPerSeg - 1; // drop the extra last frame of each window
  const q1 = Math.floor(seg * 0.25), q3 = Math.floor(seg * 0.75);
  const parts = [];
  parts.push([0, 0, q3]);
  for (let i = 1; i < outs.length - 1; i++) parts.push([i, q1, q3]);
  parts.push([outs.length - 1, q1, seg]);
  const frames = parts.reduce((s, [, a, b]) => s + (b - a), 0);
  const data = new Float32Array(frames * classes);
  let o = 0;
  for (const [i, a, b] of parts) { data.set(outs[i].subarray(a * classes, b * classes), o); o += (b - a) * classes; }
  return { data, frames };
}

function isMonotonicNeighbour(x, n, neighbour) {
  for (let i = 0; i < neighbour; i++) {
    if (x[n - i] < x[n - i - 1]) return false;
    if (x[n + i] < x[n + i + 1]) return false;
  }
  return true;
}

// Per-class column -> binary peaks + sub-frame shift (Section III-D of the paper).
function binarizeRegression(col, threshold, neighbour) {
  const n = col.length, bin = new Uint8Array(n), shift = new Float32Array(n);
  for (let i = neighbour; i < n - neighbour; i++) {
    if (col[i] > threshold && isMonotonicNeighbour(col, i, neighbour)) {
      bin[i] = 1;
      shift[i] = col[i - 1] > col[i + 1]
        ? (col[i + 1] - col[i - 1]) / (col[i] - col[i + 1]) / 2
        : (col[i + 1] - col[i - 1]) / (col[i] - col[i - 1]) / 2;
    }
  }
  return { bin, shift };
}

// Python truthiness: 0 and null are both "no onset yet".
const truthy = (v) => v !== null && v !== 0;

function detectNotes(frame, onset, onsetShift, offset, offsetShift, velocity, frameThreshold) {
  const out = [];
  let bgn = null, frameDisappear = null, offsetOccur = null;
  const n = onset.length;
  for (let i = 0; i < n; i++) {
    if (onset[i] === 1) {
      if (truthy(bgn)) {
        const fin = Math.max(i - 1, 0);
        out.push([bgn, fin, onsetShift[bgn], 0, velocity[bgn]]);
        frameDisappear = null; offsetOccur = null;
      }
      bgn = i;
    }
    if (truthy(bgn) && i > bgn) {
      if (frame[i] <= frameThreshold && !truthy(frameDisappear)) frameDisappear = i;
      if (offset[i] === 1 && !truthy(offsetOccur)) offsetOccur = i;
      if (truthy(frameDisappear)) {
        const fin = truthy(offsetOccur) && offsetOccur - bgn > frameDisappear - offsetOccur ? offsetOccur : frameDisappear;
        out.push([bgn, fin, onsetShift[bgn], offsetShift[fin], velocity[bgn]]);
        bgn = null; frameDisappear = null; offsetOccur = null;
      }
      if (truthy(bgn) && (i - bgn >= 600 || i === n - 1)) {
        const fin = i;
        out.push([bgn, fin, onsetShift[bgn], offsetShift[fin], velocity[bgn]]);
        bgn = null; frameDisappear = null; offsetOccur = null;
      }
    }
  }
  out.sort((a, b) => a[0] - b[0]);
  return out;
}

// maps: { frame, regOnset, regOffset, velocity } each Float32Array(frames*CLASSES). Returns notes for writeMidi.
function postprocess(maps, frames, opts = {}) {
  const onsetT = opts.onsetThreshold ?? 0.3, offsetT = opts.offsetThreshold ?? 0.3, frameT = opts.frameThreshold ?? 0.1;
  const col = (arr, k) => { const c = new Float32Array(frames); for (let i = 0; i < frames; i++) c[i] = arr[i * CLASSES + k]; return c; };
  const notes = [];
  for (let k = 0; k < CLASSES; k++) {
    const on = binarizeRegression(col(maps.regOnset, k), onsetT, 2);
    const off = binarizeRegression(col(maps.regOffset, k), offsetT, 4);
    const tuples = detectNotes(col(maps.frame, k), on.bin, on.shift, off.bin, off.shift, col(maps.velocity, k), frameT);
    for (const [b, f, bs, fs, v] of tuples) {
      const onsetS = (b + bs) / FPS, offsetS = (f + fs) / FPS;
      notes.push({ midi: k + BEGIN_NOTE, startMs: onsetS * 1000, durMs: Math.max(10, (offsetS - onsetS) * 1000), vel: Math.max(1, Math.min(127, Math.round(v * 128))) });
    }
  }
  notes.sort((a, b) => a.startMs - b.startMs || a.midi - b.midi);
  return notes;
}

Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}),
  { TRANSCRIBE: { SR, FPS, SEGMENT, CLASSES, BEGIN_NOTE }, enframe, deframe, binarizeRegression, detectNotes, postprocess });
