# Heartopia Buddy 🌸

A free, cozy **overlay helper** for Heartopia (두근두근타운) on Windows: piano auto-play, pixel-art guide / auto-draw, daily to-dos, timers, collection tracker and recipe shopping list. English · 한국어 · 简体中文 · 日本語.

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
| `data/piano-layouts.json`, `data/palette.json` | key layout and colour palette |
| `data/daily-tasks.json` | daily / weekly to-dos and reset hour |
| `data/i18n/*.json` | UI strings (all 4 languages must have every key) |

Rules: ids never change once released; `names.en` is required (other languages fall back to it); bump `dataVersion` in `data/manifest.json`. On push to `main`, GitHub Pages publishes `/data/bundle.json`, and installed apps pick it up at next start (validated first, bundled data is the fallback). Bump `schema` only when the file format changes.

### Releasing the exe
Set `repository`, `heartopia.repo` and `heartopia.dataBaseUrl` in `package.json` and `site/config.js`, then `git tag v0.1.0 && git push --tags`. GitHub Actions builds the portable exe, boots it with `--smoke-test`, and attaches it to the release.

### Data credits
The collection, recipe and crop lists were compiled from public community guides (mainly heartopia.life) and are unverified; item names are English-only for now (other languages fall back to English). Fixes and translations are welcome — see "Updating game data".

### Known gaps (v0.1)
- Piano key layout, pixel-art palette and in-game canvas sizes are **best guesses** (flagged `verified: false`) — verify in game.
- Collection / recipe data is community-compiled (English names only, places may be wrong). The shipped piano layout and palette are still guesses.
- Not code-signed, so Windows SmartScreen may warn on first run.
