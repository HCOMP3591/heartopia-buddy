'use strict';
// calib = { x0, y0, x1, y1, cols, rows } : screen-pixel bounds of the canvas and its grid size.
function cellCenter(calib, col, row) {
  const cw = (calib.x1 - calib.x0) / calib.cols;
  const ch = (calib.y1 - calib.y0) / calib.rows;
  return {
    x: Math.round(calib.x0 + cw * (col + 0.5)),
    y: Math.round(calib.y0 + ch * (row + 0.5)),
  };
}
Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}), { cellCenter });