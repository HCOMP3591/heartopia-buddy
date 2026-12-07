# Heartopia Buddy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A free Windows overlay app (single portable exe) for Heartopia: piano auto-play/guide, pixel-art guide/auto-draw, and checklist/timers/collection/recipes, in en/ko/zh/ja.

**Architecture:** Electron main process owns the overlay window, global hotkeys, remote data updates and Windows `SendInput` (via koffi). The renderer is plain ES modules (no bundler). All logic that can be pure lives in `src/core/*.js` and is tested with `node --test`. Game facts live in `data/*.json`, loaded bundled-first and refreshed from GitHub Pages.

**Tech Stack:** Electron, electron-builder (portable), koffi, node:test, plain HTML/CSS/JS, GitHub Actions (windows-latest), GitHub Pages.

**Spec:** `docs/superpowers/specs/2026-12-07-heartopia-buddy-design.md`

## Global Constraints

- Default language `en`; supported `en`, `ko`, `zh` (Simplified), `ja`; missing key falls back to `en`.
- Output is ONE portable exe (electron-builder `portable`), no installer, no runtime prerequisites.
- No game assets (icons/images/fonts); all art is own SVG/CSS.
- Never inject into or read the game process; input is OS `SendInput` only.
- Item ids are stable; never renamed once released.
- Remote data must pass schema validation before use; bundled data is the fallback.
- No telemetry. Network only: data manifest/JSON and release version check.
- Unverified game facts carry `"verified": false` in data and show a "needs verification" hint in the UI.

## Review Focus

- MIDI with notes outside the layout's range, empty tracks, tempo changes, or running status must not crash and must fold into range.
- Remote data that is corrupt, schema-newer, or offline must fall back to bundled data without blocking startup.
- Timer/daily reset across the 6:00 boundary and a changed server timezone offset must not double-reset or lose checks.
- Image quantization with transparent pixels, 1x1 images, or palettes with one colour must not throw.
- Unknown / missing translations must show English, never a raw key.

---

### Task 1: Project scaffold, core i18n and data validation

**Files:** Create `package.json`, `src/core/i18n.js`, `src/core/dataSchema.js`, `data/manifest.json`, `data/i18n/{en,ko,zh,ja}.json`, `tests/i18n.test.js`, `tests/dataSchema.test.js`, `.gitignore`

**Interfaces:**
- Produces: `createI18n(dicts, lang) -> { t(key, vars?), setLang(lang), lang }`; `detectLang(osLocale) -> 'en'|'ko'|'zh'|'ja'`; `validateData(bundle) -> { ok: boolean, errors: string[] }`; `missingKeys(dicts) -> { [lang]: string[] }`.

- [ ] Write failing tests: `t` falls back to en; `{name}` interpolation; `detectLang('ko-KR')==='ko'`, `('zh-TW')==='zh'`, `('fr')==='en'`; `missingKeys` reports keys absent from ko/zh/ja vs en; `validateData` rejects duplicate ids, missing `names.en`, bad `schema` number.
- [ ] Implement modules; run `npm test` until passing.
- [ ] Commit.

### Task 2: MIDI parser and piano scheduler

**Files:** Create `src/core/midi.js`, `src/core/piano.js`, `data/piano-layouts.json`, `tests/midi.test.js`, `tests/piano.test.js`

**Interfaces:**
- Produces: `parseMidi(bytes: Uint8Array) -> { tracks: [{name, notes: [{midi, startMs, durMs}]}], durationMs }` (handles format 0/1, tempo map, running status); `mapToLayout(notes, layout, {transpose}) -> { events: [{atMs, type:'down'|'up', key}], dropped: number }` folding notes into layout range by octave; `layout = { id, name, keys: [{midi, key}], verified }`.

- [ ] Failing tests with hand-built MIDI bytes (tempo change, running status, two tracks); out-of-range note folds by octave; empty track gives no events.
- [ ] Implement; pass; commit.

### Task 3: Pixel-art quantizer and calibration math

**Files:** Create `src/core/quantize.js`, `src/core/calibration.js`, `data/palette.json`, `tests/quantize.test.js`, `tests/calibration.test.js`

**Interfaces:**
- Produces: `quantize(rgba: Uint8ClampedArray, w, h, palette: [[r,g,b]], {dither: boolean, bg: 'skip'|'white'}) -> { indices: Int16Array(w*h), counts: number[] }` (index -1 = transparent); `resizeNearest/Box(...)`; `cellCenter(calib, col, row) -> {x,y}` mapping a grid cell to screen px from two canvas corners; `drawOrder(indices, w, h) -> [{color, cells:[...]}]` grouped by colour.

- [ ] Failing tests: exact palette match; transparent -> -1; single-colour palette; 1x1 image; `cellCenter` for corners and middle; `drawOrder` groups by colour with each cell once.
- [ ] Implement; pass; commit.

### Task 4: Checklist, timers, reset logic

**Files:** Create `src/core/reset.js`, `src/core/timers.js`, `data/daily-tasks.json`, `data/plants.json`, `data/collection/*.json`, `data/recipes.json`, `src/core/recipes.js`, tests

**Interfaces:**
- Produces: `lastReset(nowMs, {hour:6, tzOffsetMin}) -> ms`; `weeklyReset(...)` (Saturday); `needsReset(state.lastCheckedMs, nowMs, cfg) -> boolean`; `Timer {id,label,endsAtMs}`; `dueTimers(timers, nowMs)`; `shoppingList(recipes, selection: [{id, qty}]) -> [{itemId, qty}]`.

- [ ] Failing tests around 05:59/06:00 boundary, tz offset change, Saturday weekly, recipe aggregation across shared ingredients.
- [ ] Implement; pass; commit.

### Task 5: Electron shell, overlay window, settings, data updater

**Files:** Create `src/main/main.js`, `src/main/overlay.js`, `src/main/dataUpdater.js`, `src/main/store.js`, `src/preload.js`, `src/main/input.js`, `tests/dataUpdater.test.js`

**Interfaces:**
- Produces: `loadData({bundledDir, cacheDir, fetchImpl, baseUrl}) -> Promise<bundle>` (never rejects; falls back); IPC: `data:get`, `settings:get/set`, `input:key({key, down})`, `input:mouse({x,y,action})`, `input:sequence(events, {cancelOn})`, `overlay:setClickThrough(bool)`, `overlay:toggle`.
- `input.js` uses koffi `SendInput` with scancodes on win32 and a logging no-op elsewhere.

- [ ] Failing tests for `loadData` (offline, corrupt JSON, schema newer, valid newer version replaces bundled).
- [ ] Implement; pass; smoke-run Electron headless if possible; commit.

### Task 6: Renderer UI (design system + 3 feature views)

**Files:** Create `src/renderer/{index.html,styles.css,app.js}`, `src/renderer/views/{tasks,collection,piano,pixel,settings}.js`, `src/renderer/icons.js`

- [ ] Build UI with cozy pastel design system; tabs Tasks / Collection / Piano / Pixel / Settings; language switch; opacity; click-through toggle.
- [ ] Playwright screenshots at 4 languages (no overflow); commit.

### Task 7: Build, CI, release, site

**Files:** Create `.github/workflows/{build.yml,pages.yml}`, `site/index.html`, `scripts/validate-data.js`, `README.md`

- [ ] electron-builder portable config; `--smoke-test` flag exits 0 after window ready; workflow on tag; Pages workflow publishes `site/` + `data/`.
- [ ] Commit; publish when GitHub login is available.
