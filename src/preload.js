'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('hb', {
  getData: () => invoke('data:get'),
  storeGet: (k, d) => invoke('store:get', k, d),
  storeSet: (k, v) => invoke('store:set', k, v),
  checkUpdate: () => invoke('app:checkUpdate'),
  openExternal: (url) => invoke('app:openExternal', url),
  setClickThrough: (on) => invoke('overlay:setClickThrough', on),
  setOpacity: (v) => invoke('overlay:setOpacity', v),
  setShortcuts: (s) => invoke('overlay:setShortcuts', s),
  collapse: (on) => invoke('overlay:collapse', on),
  setShape: (shape, size) => invoke('overlay:shape', shape, size),
  getBounds: () => invoke('overlay:bounds'),
  dragStart: () => invoke('overlay:dragStart'),
  dragEnd: () => invoke('overlay:dragEnd'),
  runSequence: (items, opts) => invoke('input:run', items, opts),
  stopSequence: () => invoke('input:stop'),
  syncClock: () => invoke('clock:sync'),
  clockNow: () => invoke('clock:now'),
  pickPoint: (hint, opts) => invoke('screen:pickPoint', hint, opts),
  captureRect: (rect) => invoke('screen:captureRect', rect),
  showGuide: (payload) => invoke('guide:show', payload),
  hideGuide: () => invoke('guide:hide'),
  transcribe: (samples) => invoke('audio:transcribe', samples),
  onEvent: (cb) => {
    const h = (_e, name, payload) => cb(name, payload);
    ipcRenderer.on('hb:event', h);
    return () => ipcRenderer.removeListener('hb:event', h);
  },
  platform: process.platform,
});
