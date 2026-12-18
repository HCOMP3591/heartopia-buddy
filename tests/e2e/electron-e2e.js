'use strict';
// Runs inside the Electron main process (see scripts/run-e2e.sh). Drives the real UI and asserts on results.
const assert = require('node:assert');

module.exports = async function e2e({ win, store, inputLog, reload: reloadPage, setClickThrough }) {
  const wc = win.webContents;
  const errors = [];
  wc.on('console-message', (e, level, msg) => { const lv = e.level ?? level; if (lv === 'error' || lv === 3) errors.push(e.message || msg); });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => wc.executeJavaScript(`(async()=>{${code}})()`).catch((e) => { throw new Error(`${e.message}
    in: ${code.slice(0, 160)}`); });
  const waitFor = async (code, ms = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await js(`return !!(${code})`)) return; await wait(100); }
    throw new Error('timeout waiting for: ' + code);
  };
  // The packaged app renders a little later than `npm start`, so wait for the UI instead of sleeping.
  const reload = async () => { await reloadPage(); await waitFor("document.querySelectorAll('.tab').length > 0"); };
  const clickTab = async (i) => { await waitFor(`document.querySelectorAll('.tab')[${i}]`); await js(`document.querySelectorAll('.tab')[${i}].click()`); await wait(300); };
  const playBtn = "[...document.querySelectorAll('.btn.primary')].find(b=>b.textContent==='Play')";
  const step = (n) => console.log('  ✓', n);

  // 1. boot (force English so the test does not depend on the machine's locale)
  await waitFor("document.querySelector('.tabs')");
  if (store.get('lang', null) !== 'en') { store.set('lang', 'en'); await reload(); await waitFor("document.querySelector('.tabs')"); }
  assert.strictEqual(await js("return document.querySelectorAll('.tab').length"), 6);
  assert.match(await js("return document.querySelector('.name').textContent"), /Heartopia Buddy/);
  step('boots with 6 tabs in English');

  // 2. tasks
  await js("document.querySelector('.todo input').click()");
  await wait(500);
  assert.ok(Object.keys(store.get('taskChecks', {})).length === 1);
  await js("const i=document.querySelector('input[placeholder=\"Add your own to-do\"]');i.value='Water the garden';[...document.querySelectorAll('.btn')].find(b=>b.textContent==='Add').click()");
  await wait(300);
  assert.ok(await js("return document.body.textContent.includes('Water the garden')"));
  await js("document.querySelector('input[type=number]').value=5;[...document.querySelectorAll('.btn')].find(b=>b.textContent==='Start').click()");
  await wait(300);
  assert.strictEqual(store.get('timers', []).length, 1);
  step('tasks: check, custom to-do, timer');
  await reload();
  assert.ok(await js("return document.querySelector('.todo.done')"), 'checked state survives restart');
  step('tasks persist across reload');

  // 3. collection
  await clickTab(1);
  await waitFor("document.querySelector('.item')");
  const fishCount = await js("[...document.querySelectorAll('.chip')].find(c=>c.textContent==='Fish').click(); await new Promise(r=>setTimeout(r,200)); return document.querySelectorAll('.item').length");
  assert.ok(fishCount > 100, 'fish list shows ' + fishCount);
  await js("document.querySelector('.item input').click()");
  await wait(300);
  assert.strictEqual(Object.keys(store.get('found', {})).length, 1);
  await js("const s=document.querySelector('input[type=search]');s.value='tuna';s.dispatchEvent(new Event('input'))");
  await wait(300);
  const filtered = await js("return document.querySelectorAll('.item').length");
  assert.ok(filtered > 0 && filtered < 10, 'search narrows list: ' + filtered);
  await js("const s=document.querySelector('input[type=search]');s.value='다랑어';s.dispatchEvent(new Event('input'))");
  await wait(300);
  assert.ok(await js("return document.querySelectorAll('.item').length") > 0, 'Korean search works in English mode');
  await js("[...document.querySelectorAll('.chip')].find(c=>c.textContent==='Recipes').click(); await new Promise(r=>setTimeout(r,200));const s=document.querySelector('input[type=search]');s.value='pie';s.dispatchEvent(new Event('input'))");
  await wait(300);
  await js("document.querySelector('.item.recipe .stepper .btn.mint').click()");
  await wait(300);
  assert.ok(await js("return !!document.querySelector('.cart')"), 'shopping list appears');
  const needs = await js("return [...document.querySelectorAll('.cart .need')].map(n=>n.textContent)");
  assert.ok(needs.length > 0 && needs.every((n) => /×\d+/.test(n)), 'ingredients with amounts: ' + needs.join(' | '));
  assert.ok(await js("return document.querySelectorAll('.cart .need .how').length") > 0, 'ingredients show where to get them');
  assert.strictEqual(store.get('recipeSel', []).length, 1);
  step(`collection: filter, found, search (EN + KO), recipe plan with ${needs.length} ingredients and sources`);

  // 4. piano (auto mode with logging input backend)
  const midi = `const vlq=n=>{const o=[n&127];while((n>>=7))o.unshift((n&127)|128);return o};
    const ev=[];[60,64,67,72].forEach(n=>{ev.push(0,0x90,n,90,...vlq(120),0x80,n,0)});const trk=[...ev,0,0xff,0x2f,0];
    const u32=n=>[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];
    const bytes=Uint8Array.from([0x4d,0x54,0x68,0x64,0,0,0,6,0,0,0,1,1,0xe0,0x4d,0x54,0x72,0x6b,...u32(trk.length),...trk]);
    const dt=new DataTransfer();dt.items.add(new File([bytes],'test.mid'));
    const inp=document.querySelector('input[type=file]');inp.files=dt.files;inp.dispatchEvent(new Event('change'));`;
  await clickTab(2);
  await js(midi);
  await waitFor("document.querySelector('.drop').textContent==='test.mid'");
  await js("[...document.querySelectorAll('.btn')].find(b=>b.textContent==='Save to my songs').click()");
  await wait(300);
  assert.strictEqual(store.get('songs', []).length, 1);
  await waitFor(playBtn); await js(playBtn + '.click()');
  await waitFor("document.body.textContent.includes('Starting in')", 3000);
  const t0 = Date.now();
  await waitFor("!document.body.textContent.includes('Starting in')", 6000);
  await wait(1500);
  const keys = inputLog().filter((e) => e.t === 'key');
  assert.strictEqual(keys.filter((e) => !e.up).length, 4, 'four key presses');
  assert.strictEqual(keys.filter((e) => e.up).length, 4, 'four key releases');
  assert.ok(Date.now() - t0 > 1500);
  step('piano: load MIDI, save to library, countdown, 4 notes pressed & released');

  // 4a. ensemble: a two-channel MIDI splits into two parts; joining a code plays only my part at the agreed instant
  inputLog().length = 0;
  const duo = `const vlq=n=>{const o=[n&127];while((n>>=7))o.unshift((n&127)|128);return o};
    const ev=[];const on=(dt,ch,m)=>ev.push(...vlq(dt),0x90|ch,m,90),off=(dt,ch,m)=>ev.push(...vlq(dt),0x80|ch,m,0);
    ev.push(0,0xc1,32);on(0,0,72);on(0,1,48);off(240,0,72);off(0,1,48);on(0,0,76);on(0,1,52);off(240,0,76);off(0,1,52);on(0,0,79);off(240,0,79);
    const trk=[...ev,0,0xff,0x2f,0];const u32=n=>[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];
    const bytes=Uint8Array.from([0x4d,0x54,0x68,0x64,0,0,0,6,0,0,0,1,1,0xe0,0x4d,0x54,0x72,0x6b,...u32(trk.length),...trk]);
    const dt=new DataTransfer();dt.items.add(new File([bytes],'duo.mid'));
    const inp=document.querySelector('input[type=file]');inp.files=dt.files;inp.dispatchEvent(new Event('change'));`;
  await js(duo);
  await waitFor("document.querySelector('.drop').textContent==='duo.mid'");
  await js("[...document.querySelectorAll('label')].find(l=>l.textContent==='Play one part with friends').querySelector('input').click()");
  await waitFor("document.body.textContent.includes('Clock synced')||document.body.textContent.includes('Clock sync failed')", 15000);
  const opts = await js("const s=[...document.querySelectorAll('select')].find(x=>[...x.options].some(o=>o.textContent.includes('notes')));return [...s.options].map(o=>o.textContent)");
  assert.strictEqual(opts.length, 2, 'two parts: ' + opts.join(' | '));
  assert.ok(opts[1].includes('Bass') && opts[1].includes('2 notes'), opts[1]);
  await js("const s=[...document.querySelectorAll('select')].find(x=>[...x.options].some(o=>o.textContent.includes('notes')));s.value=s.options[1].value;s.dispatchEvent(new Event('change'))");
  // my key setting is the ensemble key: it shows in the info line and goes into the code I share
  const keySlider = "[...document.querySelectorAll('input[type=range]')].find(x=>x.min==='-12')";
  await js(`const s=${keySlider};s.value=-6;s.dispatchEvent(new Event('input'))`);
  assert.ok(await js("return document.body.textContent.includes('shared key -6')"), 'ensemble uses my key setting');
  await js("[...document.querySelectorAll('.btn')].find(b=>b.textContent==='In 30 s').click()");
  await waitFor("[...document.querySelectorAll('input[readonly]')].some(i=>/^HB1\\.[0-9a-z]{5}\\.-6\\./.test(i.value))", 3000);
  const code = await js("const now=await window.hb.clockNow();const p=document.querySelector('.muted').textContent;const fp=[...document.body.querySelectorAll('.muted')].map(e=>e.textContent).find(x=>/^Song /.test(x)).slice(5,10);return HB.makeCode({fp,transpose:0,startAt:Math.ceil((now+6000)/1000)*1000})");
  await js(`const i=[...document.querySelectorAll('input')].find(x=>x.placeholder==="Paste a friend's code");i.value=${JSON.stringify(code)};[...document.querySelectorAll('.btn')].find(b=>b.textContent==='Join').click()`);
  await waitFor("/Starts in/.test(document.body.textContent)", 3000);
  assert.strictEqual(await js(`return ${keySlider}.value`), '0', 'joining a code takes its key');
  const startAt = require('../../src/core/ensemble').parseCode(code).startAt;
  await waitFor(playBtn); await js(playBtn + '.click()');
  await waitFor("document.body.textContent.includes('Waiting for the start')", 3000);
  await wait(Math.max(0, startAt - Date.now()) + 1500);
  const ek = inputLog().filter((e) => e.t === 'key');
  assert.strictEqual(ek.filter((e) => !e.up).length, 2, 'only my 2 bass notes are played');
  assert.strictEqual(ek.filter((e) => e.up).length, 2);
  await js("[...document.querySelectorAll('label')].find(l=>l.textContent==='Play one part with friends').querySelector('input').click()");
  step(`ensemble: 2 parts found, joined code ${code}, played only my part (2 notes) at the agreed time`);

  // 4b. audio -> MIDI with the built-in transcription model (synthetic C-E-G-C' piano-like tones as a WAV)
  const wav = `const SR=16000,dur=4,n=SR*dur,y=new Float32Array(n);
    [[60,.5],[64,1.2],[67,1.9],[72,2.6]].forEach(([m,s])=>{const f=440*2**((m-69)/12);for(let i=0;i<SR*1.2;i++){const t=i/SR,e=Math.exp(-t*3)*Math.min(1,t/.004);let v=0;for(let h=1;h<8;h++)v+=.6**(h-1)*Math.sin(2*Math.PI*f*h*t);y[Math.floor(s*SR)+i]+=.25*e*v;}});
    const b=new DataView(new ArrayBuffer(44+n*2));const w=(o,s)=>[...s].forEach((c,i)=>b.setUint8(o+i,c.charCodeAt(0)));
    w(0,'RIFF');b.setUint32(4,36+n*2,true);w(8,'WAVE');w(12,'fmt ');b.setUint32(16,16,true);b.setUint16(20,1,true);b.setUint16(22,1,true);
    b.setUint32(24,SR,true);b.setUint32(28,SR*2,true);b.setUint16(32,2,true);b.setUint16(34,16,true);w(36,'data');b.setUint32(40,n*2,true);
    for(let i=0;i<n;i++)b.setInt16(44+i*2,Math.max(-1,Math.min(1,y[i]))*32000,true);
    const dt=new DataTransfer();dt.items.add(new File([b.buffer],'chord.wav',{type:'audio/wav'}));
    const inp=document.querySelector('input[type=file]');inp.files=dt.files;inp.dispatchEvent(new Event('change'));`;
  const songsBefore = store.get('songs', []).length;
  await js(wav);
  await waitFor("document.querySelector('.drop').textContent.includes('(AI).mid')", 60000);
  const ai = store.get('songs', []).at(-1);
  assert.strictEqual(store.get('songs', []).length, songsBefore + 1, 'converted song saved to library');
  const { parseMidi } = require('../../src/core/midi');
  const got = parseMidi(Buffer.from(ai.b64, 'base64')).tracks.flatMap((tr) => tr.notes);
  const pitches = [...new Set(got.map((n) => n.midi))].sort((a, b) => a - b);
  for (const m of [60, 64, 67, 72]) assert.ok(pitches.includes(m), `found ${m} in ${pitches}`);
  for (const [m, s] of [[60, 500], [64, 1200], [67, 1900], [72, 2600]]) {
    assert.ok(got.some((n) => n.midi === m && Math.abs(n.startMs - s) < 40), `onset of ${m} near ${s} ms`);
  }
  step(`piano: WAV → AI transcription → MIDI with ${got.length} notes (C4 E4 G4 C5 at the right times)`);

  // 5. pixel art with auto-draw (unknown canvas id -> use the seeded 6x6 grid)
  inputLog().length = 0;
  store.set('pixelCanvas', 'test-6x6'); store.set('pixelCols', 6); store.set('pixelRows', 6); store.set('pixelStep', 30); store.set('pixelDither', false);
  await reload();
  await clickTab(3);
  const img = `const c=document.createElement('canvas');c.width=c.height=60;const g=c.getContext('2d');
    g.fillStyle='#ff6b6b';g.fillRect(0,0,30,60);g.fillStyle='#4361ee';g.fillRect(30,0,30,60);
    const blob=await new Promise(r=>c.toBlob(r));const dt=new DataTransfer();dt.items.add(new File([blob],'flag.png',{type:'image/png'}));
    const inp=document.querySelector('input[type=file]');inp.files=dt.files;inp.dispatchEvent(new Event('change'));`;
  await js(img);
  await waitFor("document.querySelectorAll('.swatch').length>=2");
  const nSwatch = await js("return document.querySelectorAll('.swatch').length");
  assert.ok(await js("return /\\d+ \\/ \\d+ · \\d+-\\d+/.test(document.querySelector('.now .code').textContent)"), 'follow card shows colour code');
  // follow mode: Done moves to the next colour and is remembered
  await js("document.querySelector('.now .btn.mint').click()");
  await wait(200);
  assert.strictEqual(Object.keys(store.get('pixelDone', {})).length, 1);
  // calibration normally comes from clicking on screen. A half-finished setup is kept and offered to continue.
  store.set('calib3', { rect: { x0: 100, y0: 100, x1: 400, y1: 400 }, next: { x: 950, y: 780 }, prev: null, slots: {} });
  await reload(); await clickTab(3);
  assert.ok(await js("return document.body.textContent.includes('Setup 3/14') && [...document.querySelectorAll('.btn.mint')].some(b=>b.textContent==='Continue setup')"), 'partial setup resumes');
  // finished setup: canvas, < > arrows (y=780), ten colour slots (y=850); the game palette is on group 1
  const slots = {}; for (let k = 1; k <= 10; k++) slots[k] = { x: 900 + k * 20, y: 850 };
  store.set('calib3', { rect: { x0: 100, y0: 100, x1: 400, y1: 400 }, next: { x: 950, y: 780 }, prev: { x: 900, y: 780 }, slots });
  store.set('pixelPalGroup', 7); // wrong on purpose: drawing must not trust it
  await reload(); await clickTab(3);
  assert.ok(await js("return document.body.textContent.includes('Setup complete')"), 'setup shows complete');
  await js(img); await waitFor("document.querySelectorAll('.swatch').length>=2");
  const codes = await js("return [...document.querySelectorAll('.swatch')].map(s=>s.textContent.split(' · ')[0])");
  const usedGroups = codes.map((c) => +c.split('-')[0]);
  // A tiny stand-in for the game: replays the clicks onto a 6x6 canvas and drops the very last cell press,
  // so the fill-in pass has exactly one cell to redraw.
  const palData = require('../../data/palette.json')[0];
  const simulate = () => {
    let x = 0, y = 0, group = 1, color = null; const cells = {}; let last = null;
    for (const e of inputLog()) {
      if (e.t === 'move') { x = e.x; y = e.y; continue; }
      if (e.t !== 'btn' || e.up) continue;
      if (y === 780) group = Math.max(1, Math.min(13, group + (x === 950 ? 1 : -1))); // group 1 is the far left
      else if (y === 850) color = palData.groups[group - 1].shades[(x - 900) / 20 - 1];
      else if (x >= 100 && x < 400 && y >= 100 && y < 400) { const k = Math.floor((y - 100) / 50) * 6 + Math.floor((x - 100) / 50); last = { k, prev: cells[k] }; cells[k] = color; }
    }
    // Right after the first pass (no fill-in presses yet) the game "missed" that pass's last cell.
    if (last && inputLog().filter((e) => e.t === 'btn' && !e.up).length === globalThis.__hbFirstRunDowns) {
      if (last.prev) cells[last.k] = last.prev; else delete cells[last.k];
    }
    return cells;
  };
  globalThis.__hbFakeCapture = () => {
    const cells = simulate(), w = 60, h = 60, data = Buffer.alloc(w * h * 4);
    for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
      const hex = cells[Math.floor(py / 10) * 6 + Math.floor(px / 10)] || '#FFFFFF';
      const [r, g, b] = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.92));
      data.set([b, g, r, 255], (py * w + px) * 4);
    }
    return { w, h, data, bgra: true };
  };
  await waitFor("[...document.querySelectorAll('.btn.primary')].some(b=>b.textContent==='Auto-draw')");
  await js("[...document.querySelectorAll('.btn.primary')].find(b=>b.textContent==='Auto-draw').click()");
  // the pre-draw checklist must be ticked before drawing starts
  await waitFor("document.querySelector('.modal .btn.primary')");
  assert.ok(await js("return document.querySelector('.modal .btn.primary').disabled"), 'start stays disabled until every box is ticked');
  await js("document.querySelectorAll('.modal input[type=checkbox]').forEach((c)=>{c.checked=true;c.dispatchEvent(new Event('change'))})");
  await js("document.querySelector('.modal .btn.primary').click()");
  await waitFor("document.body.textContent.includes('Starting in')", 3000);
  await waitFor("!document.body.textContent.includes('Starting in')", 6000);
  await waitFor("document.body.textContent.includes('cells') && document.body.textContent.includes('left')", 4000);
  // first pass ends: remember its press count so the stand-in drops that pass's last cell only
  for (let i = 0; i < 150 && !globalThis.__hbFirstRunDowns; i++) {
    if (await js("return document.body.textContent.includes('Checking the canvas')")) globalThis.__hbFirstRunDowns = inputLog().filter((e) => e.t === 'btn' && !e.up).length;
    else await wait(100);
  }
  assert.ok(globalThis.__hbFirstRunDowns, 'drawing finished and the canvas check started');
  await waitFor("document.body.textContent.includes('No missed cells')", 15000);
  await waitFor("[...document.querySelectorAll('.btn.primary')].some(b=>b.textContent==='Auto-draw')", 5000);
  const fillDowns = inputLog().filter((e) => e.t === 'btn' && !e.up).length - globalThis.__hbFirstRunDowns;
  assert.strictEqual(fillDowns, 2, 'fill-in pass picked the colour slot and redrew the one dropped cell');
  delete globalThis.__hbFakeCapture;
  const log = inputLog();
  const downs = log.filter((e) => e.t === 'btn' && !e.up).length;
  const ups = log.filter((e) => e.t === 'btn' && e.up).length;
  assert.strictEqual(downs, ups, 'every press released');
  const moves = log.filter((e) => e.t === 'move');
  const rights = moves.filter((m) => m.x === 950 && m.y === 780).length;
  const lastGroup = Math.max(...usedGroups);
  assert.strictEqual(rights, lastGroup - 1, `paged right from group 1 to ${lastGroup}`);
  const lefts = moves.map((m, i) => (m.x === 900 && m.y === 780 ? i : -1)).filter((i) => i >= 0);
  assert.strictEqual(lefts.length, 12, 'pages left 12 times first so the palette is on group 1');
  assert.ok(lefts[11] < moves.findIndex((m) => m.x === 950 && m.y === 780), 'returns to group 1 before paging right');
  assert.ok(downs >= 36 + nSwatch + rights + 12, `pixels drawn: ${downs} presses`);
  assert.ok(moves.every((m) => (m.x >= 100 && m.x <= 400 && m.y >= 100 && m.y <= 400) || m.y === 780 || m.y === 850 || (m.x === 76 && m.y === 76)), 'moves stay inside canvas or palette (or park just outside the corner)');
  assert.strictEqual(store.get('pixelPalGroup'), lastGroup, 'remembers the group the game palette ended on');
  step(`pixel: image → ${nSwatch} colours → follow mode → auto-draw sent ${downs} balanced clicks (${rights} page arrows + slots + cells), setup resumes`);

  // 5b. on-screen picking and guide window plumbing
  const { BrowserWindow } = require('electron');
  const png = await js("const c=document.createElement('canvas');c.width=c.height=4;return c.toDataURL('image/png')");
  const otherWindow = async () => {
    for (let i = 0; i < 50; i++) { const w = BrowserWindow.getAllWindows().find((x) => x !== win); if (w && !w.webContents.isLoading()) return w; await wait(100); }
    return null;
  };
  const picked = wc.executeJavaScript("window.hb.pickPoint('test')");
  const picker = await otherWindow();
  assert.ok(picker, 'picker window opened');
  picker.webContents.executeJavaScript("document.title='PICK:120,130'").catch(() => {}); // window closes itself
  const pt = await picked;
  assert.deepStrictEqual({ x: pt.x, y: pt.y }, { x: 120, y: 130 });
  assert.strictEqual(BrowserWindow.getAllWindows().length, 1, 'picker closed after pick');
  const cancelled = wc.executeJavaScript("window.hb.pickPoint('test')");
  (await otherWindow()).webContents.executeJavaScript("document.title='CANCEL'").catch(() => {});
  assert.strictEqual(await cancelled, null);
  await js(`await window.hb.showGuide({ rect: { x0: 50, y0: 50, x1: 250, y1: 250 }, dataUrl: ${JSON.stringify(png)} })`);
  await wait(600);
  assert.strictEqual(BrowserWindow.getAllWindows().length, 2, 'guide window opened');
  await js('await window.hb.hideGuide()');
  await wait(300);
  assert.strictEqual(BrowserWindow.getAllWindows().length, 1, 'guide window closed');
  step('pixel: point picker (pick + cancel) and guide window open/close');

  // 5c. stop button releases everything
  inputLog().length = 0;
  await js("window.hb.runSequence([{atMs:0,op:'key',type:'down',key:'a'},{atMs:0,op:'mouse',action:'down'},{atMs:5000,op:'key',type:'up',key:'a'}],{})");
  await wait(400);
  await js('await window.hb.stopSequence()');
  await wait(400);
  const l2 = inputLog();
  assert.ok(l2.some((e) => e.t === 'key' && e.up), 'held key released on stop');
  assert.ok(l2.some((e) => e.t === 'btn' && e.up), 'held mouse button released on stop');
  step('stop releases held key and mouse button');

  // 5b. build planner: materials, skip, steps, guide, share code
  await clickTab(4);
  const typeIn = (sel, v) => js(`const i=document.querySelector(${JSON.stringify(sel)});i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input'))`);
  const clickBtn = (text) => js(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`);
  await typeIn('input[placeholder="Plan name"]', 'Seaside cottage'); await clickBtn('New plan'); await wait(300);
  for (const [n, q] of [['Wooden chair', 2], ['Rose lamp', 1], ['Fountain', 1]]) {
    await typeIn('input[list=build-names]', n); await typeIn('input[type=number]', String(q)); await clickBtn('Add'); await wait(150);
  }
  assert.strictEqual(store.get('build').plans[0].items.length, 3);
  await js("[...document.querySelectorAll('.item')].find(r=>r.textContent.includes('Wooden chair')).querySelectorAll('.stepper .btn')[1].click()"); await wait(150);
  await js("[...document.querySelectorAll('.item')].find(r=>r.textContent.includes('Wooden chair')).querySelectorAll('.stepper .btn')[1].click()"); await wait(150);
  await js("[...document.querySelectorAll('.item')].find(r=>r.textContent.includes('Fountain')).querySelector('.chip').click()"); await wait(150);
  assert.ok(await js("return document.body.textContent.includes('2/3 ready')"), 'progress counts only kept items');
  await clickBtn('Steps'); await wait(200);
  const addStep = async (text, tags) => {
    for (const tg of tags) { await js(`[...document.querySelectorAll('.chip.small')].find(c=>c.textContent===${JSON.stringify(tg)}).click()`); await wait(100); }
    await typeIn('input.step-in', text); await clickBtn('Add'); await wait(150);
  };
  await addStep('Chairs by the window', ['Wooden chair']);
  await addStep('Fountain in the yard', ['Fountain']);
  await addStep('Lamp corner', ['Rose lamp']);
  assert.strictEqual(store.get('build').plans[0].steps.length, 3);
  assert.ok(await js("return document.body.textContent.includes('its materials are skipped')"));
  await clickBtn('Guide'); await wait(200);
  assert.ok(await js("return document.body.textContent.includes('Step 1 of 2')"), 'skipped fountain step left out');
  await clickBtn('Done, next'); await wait(200);
  assert.ok(await js("return document.body.textContent.includes('Not enough materials yet')"), 'lamp is still missing');
  await clickBtn('Done, next'); await wait(200);
  assert.ok(await js("return document.body.textContent.includes('All built!')"));
  await clickBtn('Share'); await wait(400);
  const planCode = await js("return [...document.querySelectorAll('input[readonly]')].map(i=>i.value).find(v=>v.startsWith('HBB1.'))");
  assert.ok(planCode, 'share code shown');
  await typeIn('input[placeholder="Paste a plan code"]', planCode); await clickBtn('Import'); await wait(300);
  assert.strictEqual(store.get('build').plans.length, 2);
  assert.strictEqual(store.get('build').plans[1].items.length, 3);
  step('build: materials, skip, steps, guide, share code');

  // 6. settings: language + click-through + collapse
  await clickTab(5);
  await js("[...document.querySelectorAll('.chip')].find(c=>c.textContent==='한국어').click()");
  await wait(600);
  assert.match(await js("return document.querySelector('.name').textContent"), /두근두근타운 버디/);
  assert.strictEqual(store.get('lang'), 'ko');
  step('settings: switch to Korean');
  await js("[...document.querySelectorAll('.chip')].find(c=>c.textContent==='日本語').click()");
  await wait(600);
  assert.match(await js("return document.querySelector('.name').textContent"), /ハートピア/);
  await js("[...document.querySelectorAll('.chip')].find(c=>c.textContent==='English').click()");
  await wait(600);

  setClickThrough(true);
  await wait(300);
  assert.ok(await js("return document.body.classList.contains('clickthrough')"));
  setClickThrough(false);
  const before = win.getBounds();
  await js("window.hb.collapse(true); document.body.classList.add('collapsed')");
  await wait(400);
  assert.ok(win.getBounds().width < 120, 'collapsed to a small pill');
  await js("window.hb.collapse(false); document.body.classList.remove('collapsed')");
  await wait(400);
  assert.strictEqual(win.getBounds().width, before.width);
  step('click-through toggles, collapse/expand restores size');

  // 6b. new overlay: top tab bar, a tab opens its panel, the same tab closes it, the icon brings it back
  const cls = win.getBounds();
  await js("[...document.querySelectorAll('.chip')].find(c=>c.textContent==='Top tab bar').click()");
  await waitFor("document.querySelector('.dockpanel .card')");
  assert.ok(await js("return document.querySelectorAll('.dtab').length===6 && document.querySelector('.dtab.active').textContent==='Settings'"));
  await js("document.querySelector('.dtab.active').click()");
  await waitFor("!document.querySelector('.dockpanel')"); await wait(200);
  const barB = win.getBounds();
  assert.ok(barB.height < 90 && barB.width > 400, 'closed tab bar is slim: ' + JSON.stringify(barB));
  await js("document.querySelectorAll('.dtab')[0].click()");
  await waitFor("document.querySelector('.dockpanel .card')"); await wait(200);
  const openB = win.getBounds();
  assert.ok(openB.height > 300 && openB.y === barB.y && Math.abs(openB.x + openB.width / 2 - (barB.x + barB.width / 2)) <= 1, 'panel opens below the bar');
  await js("document.querySelector('.dockbar .icon-btn').click()"); await wait(300);
  assert.ok(win.getBounds().width <= 76, 'hidden to the icon');
  assert.strictEqual(await js("return document.querySelector('.pill img').getAttribute('draggable')"), 'false');
  await js("const p=document.querySelector('.pill');p.dispatchEvent(new PointerEvent('pointerdown',{button:0,pointerId:1,bubbles:true}));await new Promise(r=>setTimeout(r,60));p.dispatchEvent(new PointerEvent('pointerup',{button:0,pointerId:1,bubbles:true}))");
  await waitFor("document.querySelector('.dockpanel .card')"); await wait(200);
  assert.ok(win.getBounds().height > 300, 'icon click brings the panel back');
  await js("document.querySelectorAll('.dtab')[5].click()"); await waitFor("[...document.querySelectorAll('.chip')].some(c=>c.textContent==='Classic')");
  await js("[...document.querySelectorAll('.chip')].find(c=>c.textContent==='Classic').click()");
  await waitFor("document.querySelector('.titlebar')"); await wait(200);
  assert.deepStrictEqual([win.getBounds().width, win.getBounds().height], [cls.width, cls.height], 'classic size comes back');
  step('top tab bar overlay: slim bar, panel opens below, icon hides and restores, back to classic');

  // mouse wheel scrolls the content to the bottom even though no scrollbar is drawn
  await clickTab(1);
  await wait(300);
  for (let i = 0; i < 4; i++) { wc.sendInputEvent({ type: 'mouseWheel', x: 200, y: 400, deltaX: 0, deltaY: -300, canScroll: true }); await wait(100); }
  await wait(300);
  assert.ok(await js("return document.querySelector('.content').scrollTop") > 0, 'wheel scrolls the content');
  assert.strictEqual(await js("return document.documentElement.scrollHeight <= innerHeight"), true, 'page itself never scrolls');
  step('mouse wheel scrolls the content (no scrollbar shown)');

  assert.deepStrictEqual(errors, [], 'no renderer console errors');
  step('no renderer errors');

  // 7. remote data update + new-version notice (local fake servers)
  const http = require('http');
  const { readBundleFromDir } = require('../../src/main/bundle');
  const b = readBundleFromDir(require('path').join(__dirname, '..', '..', 'data'));
  b.manifest.dataVersion += 1;
  b.collections.fish.push({ id: 'fish-e2e-test-fish', names: { en: 'E2E Test Fish', ko: '테스트 물고기' } });
  const srv = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url.endsWith('/manifest.json')) res.end(JSON.stringify(b.manifest));
    else if (req.url.endsWith('/bundle.json')) res.end(JSON.stringify(b));
    else if (req.url.endsWith('/release')) res.end(JSON.stringify({ tag_name: 'v9.9.9', html_url: 'https://example.com/r' }));
    else { res.statusCode = 404; res.end('{}'); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.HB_DATA_URL = `http://127.0.0.1:${srv.address().port}`;
  process.env.HB_RELEASE_API = `http://127.0.0.1:${srv.address().port}/release`;
  store.set('tab', 'collection'); store.set('collCat', 'fish'); store.set('lang', 'en');
  await reload();
  await waitFor("document.body.textContent.includes('9.9.9')", 5000);
  await js("const s=document.querySelector('input[type=search]');s.value='E2E Test';s.dispatchEvent(new Event('input'))");
  await wait(300);
  assert.ok(await js("return document.body.textContent.includes('E2E Test Fish')"), 'remote data shows the new fish');
  await clickTab(5);
  assert.ok(await js("return document.body.textContent.includes('(remote)')"), 'settings says data came from remote');
  // offline next start still has it from the cache
  srv.close(); process.env.HB_DATA_URL = 'http://127.0.0.1:9';
  store.set('tab', 'collection'); await reload();
  await js("const s=document.querySelector('input[type=search]');s.value='E2E Test';s.dispatchEvent(new Event('input'))");
  await wait(300);
  assert.ok(await js("return document.body.textContent.includes('E2E Test Fish')"), 'cached data used when offline');
  step('remote data update, update-available notice, offline cache');
  console.log('E2E PASSED');
};
