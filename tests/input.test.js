const test = require('node:test');
const assert = require('node:assert');
const { createInput, toAbsolute, defineInputTypes } = require('../src/main/input');

test('toAbsolute normalises to 0..65535 across the virtual desktop', () => {
  const m = { vx: -1920, vy: 0, vw: 3840, vh: 1080 };
  assert.deepStrictEqual(toAbsolute(-1920, 0, m), { x: 0, y: 0 });
  assert.deepStrictEqual(toAbsolute(1919, 1079, m), { x: 65535, y: 65535 });
});

test('INPUT struct is 40 bytes on 64-bit (matches the Win32 ABI)', () => {
  if (process.arch !== 'x64' && process.arch !== 'arm64') return;
  const koffi = require('koffi');
  const { INPUT } = defineInputTypes(koffi);
  assert.strictEqual(koffi.sizeof(INPUT), 40);
});

test('createInput sends scancodes, tracks held keys and releaseAll frees them', () => {
  const log = [];
  const inp = createInput({ key: (sc, up) => log.push(['k', sc, up]), mouseMove: (x, y) => log.push(['m', x, y]), mouseButton: (up) => log.push(['b', up]) });
  inp.exec({ op: 'key', type: 'down', key: 'a' });
  inp.exec({ op: 'key', type: 'down', key: 'zzz' }); // unknown key ignored
  inp.exec({ op: 'mouse', action: 'move', x: 5, y: 6 });
  inp.exec({ op: 'mouse', action: 'down' });
  inp.releaseAll();
  assert.deepStrictEqual(log, [['k', 0x1e, false], ['m', 5, 6], ['b', false], ['k', 0x1e, true], ['b', true]]);
});
