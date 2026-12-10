# Heartopia Buddy 🌸

A free, cozy **overlay helper** for Heartopia (두근두근타운) on Windows. English · 한국어 · 简体中文 · 日本語.

- **Piano**: MIDI auto-play on the real in-game 37 / 22 / 15-key layouts, guide mode, song library, `.mid` export, and a built-in **piano MP3/WAV → MIDI** converter (AI transcription that runs offline on your PC).
- **Ensemble**: split a song into parts (by MIDI track/channel, or melody / harmony / bass) so several players each play one part. Everyone shares one key (transposed to avoid sharps on the white-key layouts) and starts together from an ensemble code; each PC syncs its clock with internet time (SNTP).
- **Pixel art**: any picture → the game's 125-colour palette, every board / clothing / furniture canvas size, paint-along one colour at a time ("group N, shade M" + cell counts + 5/10 grid), on-screen guide, PNG export and auto-draw that checks the canvas afterwards and fills in missed cells.
- **Build**: plan a house. List the furniture and materials it needs, count what you have, skip what you can't get, then follow your build steps one at a time in the overlay. Share a whole plan as one code.
- **Today**: daily / weekly to-dos with server-time resets, custom to-dos, timers.
- **Collection**: 390+ fish, bugs, birds, crops and flowers with where / level / time / weather (Korean names and places from the Korean game), and 240 recipes that add up every raw ingredient, what to cook first and where to get each one.

> Fan-made and unofficial. Not affiliated with the game's developer or publisher. It runs as a separate window and never touches the game's files or memory. Auto-play / auto-draw send keyboard and mouse input for you — use at your own risk.

## For players
Download the single `.exe` from **Releases**, run it, play the game in windowed / borderless mode, and press **F8** to show or hide the helper (**F9** stops auto-play, **F10** toggles click-through).

## For developers
```bash
npm install
npm test               # pure-logic tests (MIDI, piano map, quantizer, resets, data updater, i18n)
npm run validate-data  # schema + translation checks for data/
npm run e2e            # drives the real app on a virtual display (Linux, needs xvfb)
npm start              # run the overlay (needs a desktop)
npm run dist           # build dist/HeartopiaBuddy-<version>.exe (portable, no installer)
```

Layout: `src/core` pure logic (testable, also loaded by the renderer) · `src/main` Electron main (window, shortcuts, SendInput via koffi, data updater) · `src/renderer` UI · `data/` game facts · `site/` download page.

### Updating game data (new plants, items, recipes…)
Edit the JSON in `data/` — no code changes:

| File | What |
|---|---|
| `data/plants.json`, `data/collection/*.json` | `{ "id", "names": {en,ko,zh,ja}, "how": {en,...} , "verified": false }` |
| `data/recipes.json` | `{ "id", "names", "ingredients": [{ "item": "<id>", "qty": 2 }] }` |
| `data/items.json` | raw ingredients `{ id, names, how }` and `any-*` groups `{ id, names, anyOf: [...] }` |
| `data/piano-layouts.json` | `{ id, names, rows: [[key…]], keys: [{ midi, key }] }` per in-game piano |
| `data/palette.json` | `{ id, groups: [{ n, shades: ["#hex"…] }] }` (colour code = `group-shade`) |
| `data/canvases.json` | canvas presets `{ groups: [{ id, names, items: [{ id, names, w, h }] }] }` |
| `data/daily-tasks.json` | daily / weekly to-dos and reset hour |
| `data/i18n/*.json` | UI strings (all 4 languages must have every key) |

Rules: ids never change once released; `names.en` is required (other languages fall back to it); bump `dataVersion` in `data/manifest.json`. On push to `main`, GitHub Pages publishes `/data/bundle.json`, and installed apps pick it up at next start (validated first, bundled data is the fallback). Bump `schema` only when the file format changes.

### Releasing the exe
Set `repository`, `heartopia.repo` and `heartopia.dataBaseUrl` in `package.json` and `site/config.js`, then `git tag v0.1.0 && git push --tags`. GitHub Actions builds the portable exe, boots it with `--smoke-test`, and attaches it to the release.

### Credits
- Game data compiled from public community guides: heartopia-life.me (Korean names, places, recipes) and heartopia.life (English). Unverified — fixes welcome.
- Palette colours and piano key maps cross-checked with community tools, including HeartopiaMPPaint (MIT).
- Piano transcription: *High-resolution Piano Transcription with Pedals by Regressing Onset and Offset Times* (Kong et al., ByteDance, 2020) — code Apache-2.0, weights CC BY 4.0. See `models/NOTICE.md`.
- Runs on Electron, koffi and ONNX Runtime.

### Known gaps
- Community data can be missing or wrong (entries flagged `verified: false` show a "check in game" badge). Chinese / Japanese item names fall back to English.
- MP3 → MIDI works best on solo piano recordings; songs with vocals or other instruments give messier results.
- Not code-signed, so Windows SmartScreen may warn on first run.
