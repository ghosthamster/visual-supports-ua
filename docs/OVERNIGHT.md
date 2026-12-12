# Overnight log (2026-12-11 → 06:00 2026-12-12)

## Morning summary

**16 PRs merged into `main`**, all with green CI (lint, 391 unit tests, build, 60 Playwright e2e +
axe accessibility scans). Every PR was reviewed by a different model from the one that wrote it,
then I ran lint/tests/build/e2e myself before merging.

### Try it
```bash
nvm use 22 && npm ci && npm start        # http://localhost:4200
npm test -- --watch=false && npm run e2e # unit + browser tests
```

### What to look at (suggested 15-minute tour)
1. **/** Library: tap one of the **«Готові шаблони»** (Ранкова рутина, Спочатку — потім, Жетони, Вибір: перекус,
   Укриття під час тривоги, Після школи) for a ready board in one tap, or create your own (first-then, schedule, token, choice).
2. **Editor**: search symbols in Ukrainian («пити», «перерва», «вареники»), undo, autosave, colours.
3. **Show mode** (▶ on a board): child-facing full screen for a tablet or whiteboard: huge cards, tap to mark done,
   gentle celebration only when finished, long-press (or double-tap / Esc) exit, optional sounds, reduced-motion safe.
4. **Print**: «Формат друку»: A4 sheet / **«Смужка для зошита»** (160 mm strips, several copies per A4,
   cut lines) / **«Для дошки»** (A4 landscape, max size, or each card on its own page for magnets).
   Every sheet: white paper in all themes, crop marks, ARASAAC attribution.
5. **/sets** «Набори карток»: 59 ready-made printable sets (7 at the time of this report: Прохання, Емоції,
   Шкільний день, Гігієна, Їжа, Ігри та винагороди, Безпека incl. укриття/сховатися; the rest cover
   animals, food, kitchen, school, family, doctors, sport, holidays and more), S/M/L sizes,
   Fitzgerald colour borders + legend, key-ring hole.
6. **/timer** (button on the library page): Time-Timer-style visual timer with a shrinking disc, «Що потім?» picture,
   hidden digits by default, chime, keeps the screen awake.
7. **Themes** (sun icon): День / Ніч / Спокійна / Контраст / Авто; compare them side by side on **/themes**.
8. **/symbols**, **/vocabulary** (378 Ukrainian words at the time of this report, 3,413 now; each with its picture, for a teacher to check),
   **/settings** (backup export/import, child profiles, delete all). Works offline (PWA, installable).

### Merged PRs
| # | What |
|---|---|
| 1 | Data layer: Dexie, ARASAAC search, Ukrainian dictionary search |
| 2 | Board components + A4 print |
| 3 | Design tokens, 4 themes, touch-first shell |
| 4 | Ukrainian vocabulary, 231 verified pictograms |
| 5 | Symbol picker, saved symbols, vocabulary review page |
| 6 | Library, child profiles, settings, backup |
| 7 | PWA offline + update banner |
| 8 | Board editor, autosave, cross-tab conflicts, show + print routes |
| 9 | Kid show mode |
| 10 | «Набори карток» printable sets |
| 11 | Playwright e2e + axe a11y scans + CI job; 320px overflow fix |
| 12 | Fixes from Codex post-merge review (stale show taps, reset hold, captions, e2e ports) |
| 13 | +146 Ukrainian words (378 total), all pictures checked by eye |
| 14 | Print formats: workbook strips, whiteboard landscape, card per page |
| 15 | Visual timer |
| 16 | «Готові шаблони»: 6 ready-made boards on the library page |

### Known gaps / honest notes
- **Quota gap 01:30–04:10**: all three providers were out of usage (Codex from 00:05, Gemini 00:39, Claude ~01:30). Partial work
  was saved to WIP branches and finished after the reset; nothing was lost.
- Ukrainian wording was reviewed by models only. **A native-speaking teacher should go through /vocabulary**
  (weak matches: вареники uses a generic dumpling picture; кисломолочний сир; no good pictograms for сирники,
  обтяжена ковдра, борщ as a separate card, "all clear"/відбій).
- Not yet built: A5/A3 paper sizes,
  sharing boards between devices (by design everything stays local in the browser).
- `npm audit`: 0 vulnerabilities in production dependencies; the moderate advisories are dev-only (minimatch via build tooling, fix needs a breaking `--force` upgrade).
- Some board SCSS files are not Prettier-formatted (lint passes; formatting isn't enforced in CI).

### Needs you
- **Hosting**: GitHub Pages needs a paid plan for a private repo; alternatives: make the repo public, or Netlify/Cloudflare Pages.
- **Product name** (currently «Візуальні підтримки») and **code licence** (pictograms are CC BY-NC-SA, so the app must stay non-commercial).
- Teacher review of wording and sets (see above).
