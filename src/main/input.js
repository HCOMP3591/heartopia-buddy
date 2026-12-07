'use strict';
// OS-level keyboard/mouse input. Windows uses SendInput (scan codes); other OSes log only (dev/test).
const { scanCode } = require('../core/keymap');

const KEYEVENTF_KEYUP = 0x0002;
const KEYEVENTF_SCANCODE = 0x0008;
const MOUSEEVENTF_LEFTDOWN = 0x0002;
const MOUSEEVENTF_LEFTUP = 0x0004;

function createWindowsBackend() {
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const MOUSEINPUT = koffi.struct('MOUSEINPUT', {
    dx: 'int32', dy: 'int32', mouseData: 'uint32', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr',
  });
  const KEYBDINPUT = koffi.struct('KEYBDINPUT', {
    wVk: 'uint16', wScan: 'uint16', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr',
  });
  const INPUT_U = koffi.union('INPUT_U', { mi: MOUSEINPUT, ki: KEYBDINPUT });
  const INPUT = koffi.struct('INPUT', { type: 'uint32', u: INPUT_U });
  const SendInput = user32.func('uint32 __stdcall SendInput(uint32 cInputs, INPUT *pInputs, int cbSize)');
  const SetCursorPos = user32.func('bool __stdcall SetCursorPos(int X, int Y)');
  const size = koffi.sizeof(INPUT);

  return {
    key(scan, up) {
      const flags = KEYEVENTF_SCANCODE | (up ? KEYEVENTF_KEYUP : 0);
      SendInput(1, [{ type: 1, u: { ki: { wVk: 0, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } } }], size);
    },
    mouseMove(x, y) { SetCursorPos(Math.round(x), Math.round(y)); },
    mouseButton(up) {
      const flags = up ? MOUSEEVENTF_LEFTUP : MOUSEEVENTF_LEFTDOWN;
      SendInput(1, [{ type: 0, u: { mi: { dx: 0, dy: 0, mouseData: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } } }], size);
    },
  };
}

function createInput(backend) {
  const b = backend || (process.platform === 'win32'
    ? createWindowsBackend()
    : { key() {}, mouseMove() {}, mouseButton() {} });
  const held = new Set();
  let mouseHeld = false;
  return {
    exec(item) {
      if (item.op === 'mouse') {
        if (item.action === 'move') b.mouseMove(item.x, item.y);
        else if (item.action === 'down') { b.mouseButton(false); mouseHeld = true; }
        else if (item.action === 'up') { b.mouseButton(true); mouseHeld = false; }
        return;
      }
      const sc = scanCode(item.key);
      if (sc == null) return;
      if (item.type === 'down') { b.key(sc, false); held.add(item.key); }
      else { b.key(sc, true); held.delete(item.key); }
    },
    releaseAll() {
      for (const k of held) { const sc = scanCode(k); if (sc != null) b.key(sc, true); }
      held.clear();
      if (mouseHeld) { b.mouseButton(true); mouseHeld = false; }
    },
  };
}

module.exports = { createInput };
