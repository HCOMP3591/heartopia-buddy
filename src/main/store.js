'use strict';
const fs = require('fs');
const path = require('path');

// Tiny JSON key-value store with debounced, atomic writes.
function createStore(file) {
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { data = {}; }
  let timer = null;
  const flush = () => {
    timer = null;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(data));
      fs.renameSync(file + '.tmp', file);
    } catch { /* disk problems must not crash the overlay */ }
  };
  return {
    get: (k, d) => (k in data ? data[k] : d),
    set(k, v) { data[k] = v; if (!timer) timer = setTimeout(flush, 300); },
    flush,
  };
}
module.exports = { createStore };
