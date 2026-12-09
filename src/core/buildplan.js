'use strict';
// Build planner: furniture/material checklist + ordered build steps for one house design.
(function () {
// plan = { id, name, items:[{id,name,qty,have,skip}], steps:[{id,text,img?,items:[itemId],done,skip}] }

const clampInt = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+n || 0)));

function newPlan(name, now = Date.now()) {
  return { id: 'p' + now.toString(36), name: String(name || '').trim() || 'House', items: [], steps: [] };
}

function itemState(it) {
  if (it.skip) return 'skip';
  return (it.have || 0) >= (it.qty || 1) ? 'ready' : 'need';
}

// Totals across non-skipped items.
function summary(plan) {
  let need = 0, ready = 0, skipped = 0, missingCount = 0;
  for (const it of plan.items) {
    const s = itemState(it);
    if (s === 'skip') { skipped++; continue; }
    need += it.qty || 1;
    ready += Math.min(it.have || 0, it.qty || 1);
    if (s === 'need') missingCount++;
  }
  return { need, ready, skipped, missing: missingCount, pct: need ? ready / need : 1 };
}

// A step is skipped by the user, or automatically when every item it uses is skipped.
function stepSkipped(plan, step) {
  if (step.skip) return true;
  const ids = step.items || [];
  if (!ids.length) return false;
  const used = plan.items.filter((it) => ids.includes(it.id));
  return used.length > 0 && used.every((it) => it.skip);
}

// Steps to walk through in the guide: not skipped. `blocked` = uses an item you don't have enough of yet.
function guideSteps(plan) {
  return plan.steps.filter((s) => !stepSkipped(plan, s)).map((s) => {
    const uses = plan.items.filter((it) => (s.items || []).includes(it.id) && !it.skip);
    return { step: s, uses, blocked: uses.some((it) => itemState(it) === 'need') };
  });
}

// ---- share code: "HBB1." + base64url(deflate(json)) — images are left out ----
function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
async function pipe(bytes, stream) {
  const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

async function encodePlan(plan) {
  const slim = {
    n: plan.name,
    i: plan.items.map((it) => [it.id, it.name, it.qty || 1]),
    s: plan.steps.map((s) => [s.text, s.items || []]),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(slim));
  return 'HBB1.' + b64url(await pipe(bytes, new CompressionStream('deflate-raw')));
}

async function decodePlan(code, now = Date.now()) {
  const m = /^HBB1\.([A-Za-z0-9_-]+)$/.exec(String(code || '').replace(/\s+/g, ''));
  if (!m) return null;
  try {
    const slim = JSON.parse(new TextDecoder().decode(await pipe(unb64url(m[1]), new DecompressionStream('deflate-raw'))));
    const plan = newPlan(String(slim.n || '').slice(0, 60), now);
    const ids = new Set();
    for (const row of (slim.i || []).slice(0, 500)) {
      const [id, name, qty] = row;
      if (!name || ids.has(String(id))) continue;
      ids.add(String(id));
      plan.items.push({ id: String(id).slice(0, 20), name: String(name).slice(0, 80), qty: clampInt(qty, 1, 999), have: 0, skip: false });
    }
    (slim.s || []).slice(0, 300).forEach((row, k) => {
      const [text, items] = row;
      if (!text) return;
      plan.steps.push({ id: 's' + k, text: String(text).slice(0, 400), items: (items || []).map(String).filter((x) => ids.has(x)), done: false, skip: false });
    });
    return plan;
  } catch { return null; }
}

Object.assign(typeof module !== 'undefined' ? module.exports : (globalThis.HB = globalThis.HB || {}),
  { newPlan, itemState, planSummary: summary, stepSkipped, guideSteps, encodePlan, decodePlan, clampInt });
})();
