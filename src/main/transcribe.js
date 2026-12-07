'use strict';
// Piano audio -> notes, fully offline. Runs the ONNX export of the high-resolution piano transcription
// model (Kong et al. 2020, ByteDance, Apache-2.0) with onnxruntime-node, then the reference post-processing.
const fs = require('fs');
const path = require('path');
const { enframe, deframe, postprocess, TRANSCRIBE } = require('../core/transcribePost');

const MODEL_FILE = path.join(__dirname, '..', '..', 'models', 'piano-transcription.onnx');
let sessionPromise = null;

function getSession() {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const ort = require('onnxruntime-node');
      // Read into memory: works the same from a folder or from inside app.asar.
      const buf = fs.readFileSync(MODEL_FILE);
      return ort.InferenceSession.create(buf, { executionProviders: ['cpu'], graphOptimizationLevel: 'all' });
    })();
    sessionPromise.catch(() => { sessionPromise = null; });
  }
  return sessionPromise;
}

const available = () => fs.existsSync(MODEL_FILE);

// samples: Float32Array of mono 16 kHz audio. onProgress(0..1).
async function transcribe(samples, onProgress = () => {}) {
  const ort = require('onnxruntime-node');
  const session = await getSession();
  const audio = samples instanceof Float32Array ? samples : Float32Array.from(samples);
  const segs = enframe(audio, TRANSCRIBE.SEGMENT);
  const names = { frame: 'frame', regOnset: 'reg_onset', regOffset: 'reg_offset', velocity: 'velocity' };
  const outs = { frame: [], regOnset: [], regOffset: [], velocity: [] };
  let framesPerSeg = 0;
  onProgress(0);
  for (let i = 0; i < segs.length; i++) {
    const feeds = { audio: new ort.Tensor('float32', Float32Array.from(segs[i]), [1, segs[i].length]) };
    const r = await session.run(feeds);
    for (const [k, n] of Object.entries(names)) {
      const t = r[n];
      framesPerSeg = t.dims[1];
      outs[k].push(t.data instanceof Float32Array ? t.data : Float32Array.from(t.data));
    }
    onProgress((i + 1) / segs.length);
  }
  const maps = {};
  let frames = 0;
  for (const k of Object.keys(names)) { const d = deframe(outs[k], framesPerSeg); maps[k] = d.data; frames = d.frames; }
  // Drop the zero padding at the end so no phantom notes appear after the music.
  const real = Math.min(frames, Math.ceil(audio.length / TRANSCRIBE.SR * TRANSCRIBE.FPS) + 1);
  const notes = postprocess(maps, real).filter((n) => n.startMs < audio.length / TRANSCRIBE.SR * 1000);
  return { notes, seconds: audio.length / TRANSCRIBE.SR };
}

module.exports = { transcribe, available, MODEL_FILE };
