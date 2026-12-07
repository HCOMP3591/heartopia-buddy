'use strict';
// OS-level keyboard/mouse input. Windows uses SendInput (scan codes); other OSes log only (dev/test).
const { scanCode } = require('../core/keymap');

const KEYEVENTF_KEYUP = 0x0002;
const KEYEVENTF_SCANCODE = 0x0008;
const MOUSEEVENTF_LEFTDOWN = 0x0002;
const MOUSEEVENTF_LEFTUP = 0x0004;

function defineInputTypes(koffi) {
  const MOUSEINPUT = koffi.struct('MOUSEINPUT', {
    dx: 'int32', dy: 'int32', mouseData: 'uint32', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr',
  });
  const KEYBDINPUT = koffi.struct('KEYBDINPUT', {
    wVk: 'uint16', wScan: 'uint16', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr',
  });
  const INPUT_U = koffi.union('INPUT_U', { mi: MOUSEINPUT, ki: KEYBDINPUT });
  const INPUT = koffi.struct('INPUT', { type: 'uint32', u: INPUT_U });
  return { MOUSEINPUT, KEYBDINPUT, INPUT_U, INPUT };
}

// Screen px -> SendInput absolute coordinates (0..65535 across the virtual desktop).
function toAbsolute(x, y, m) {
  return {
    x: Math.round(((x - m.vx) * 65535) / Math.max(1, m.vw - 1)),
    y: Math.round(((y - m.vy) * 65535) / Math.max(1, m.vh - 1)),
  };
}

function createWindowsBackend() {
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const { INPUT } = defineInputTypes(koffi);
  const SendInput = user32.func('uint32 __stdcall SendInput(uint32 cInputs, INPUT *pInputs, int cbSize)');
  const SetCursorPos = user32.func('bool __stdcall SetCursorPos(int X, int Y)');
  const GetSystemMetrics = user32.func('int __stdcall GetSystemMetrics(int nIndex)');
  const size = koffi.sizeof(INPUT);
  const MOVE = 0x0001, ABSOLUTE = 0x8000, VIRTUALDESK = 0x4000;
  const send = (u, type) => SendInput(1, [{ type, u }], size);

  return {
    key(scan, up) {
      const flags = KEYEVENTF_SCANCODE | (up ? KEYEVENTF_KEYUP : 0);
      send({ ki: { wVk: 0, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } }, 1);
    },
    mouseMove(x, y) {
      const m = { vx: GetSystemMetrics(76), vy: GetSystemMetrics(77), vw: GetSystemMetrics(78), vh: GetSystemMetrics(79) };
      const a = toAbsolute(x, y, m);
      SetCursorPos(Math.round(x), Math.round(y));
      send({ mi: { dx: a.x, dy: a.y, mouseData: 0, dwFlags: MOVE | ABSOLUTE | VIRTUALDESK, time: 0, dwExtraInfo: 0 } }, 0);
    },
    mouseButton(up) {
      const flags = up ? MOUSEEVENTF_LEFTUP : MOUSEEVENTF_LEFTDOWN;
      send({ mi: { dx: 0, dy: 0, mouseData: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } }, 0);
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

module.exports = { createInput, toAbsolute, defineInputTypes };
