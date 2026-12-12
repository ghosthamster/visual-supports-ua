# Overnight log (2026-12-11 → 06:00 2026-12-12)

Owner approved autonomous work. Every PR gets a review from a different model than the one
that wrote it, plus my own lint/test/build run, before merging to main.

## Running / done
- [x] M0 scaffold, shared models, Dexie schema, ARASAAC spike (main)
- [x] feat/data-layer: PR #1 merged after Sonnet review + Codex fixes (73 tests). Fixed a Linux-only CI failure myself (Dexie vs Node Blob constructor; src/test-setup.ts).
- [x] feat/board-ui: PR #2 merged after Codex review + Gemini fixes (60/60 print-to-PDF matrix). I rebased it onto themes and resolved conflicts.
- [x] feat/vocabulary-uk: PR #4 merged. 231 words, all with verified pictograms, after Gemini language review.
- [x] feat/themes: PR #3 merged. Compact header with theme menu, bottom tab bar on phones, no flash, self-hosted fonts, print reset.

- [x] feat/symbol-picker: PR #5 merged after Codex review + Sonnet fixes (async races, delete-in-use guard, photo validation).

- [x] feat/kid-show-mode: PR #9 merged — kid show mode (big cards, celebration only on finishing, long-press/double-tap exit, sounds, reduced motion), white print in all themes, single-write resets, phone layouts fixed. Gemini → Claude reviews ×2 → Gemini + Claude fixes.
- [x] Editor card buttons: accessible name includes visible text (axe exclusion removed).
- [x] test/e2e-a11y: PR #11 merged — Playwright e2e (6 smoke flows, 14 axe scans day/night, 24 layout checks at 320–360px), CI e2e job, 320px overflow fixed. Open: editor card aria-label should start with visible caption (axe exclusion in e2e/a11y.e2e.ts).
- [ ] After 04:10 (Codex/Gemini quota reset): cross-provider post-merge review of Claude-written fixes in #10 (481045c) and #9 nits.

- [x] feat/symbol-picker: PR #5 merged after Codex review + Sonnet fixes (async races, delete-in-use guard, photo validation).
- [x] feat/board-editor: PR #8 merged (Codex → Claude review → Codex/Sonnet fixes → Gemini review → my fixes). Editor with undo, autosave + cross-tab conflict detection, show route, A4 print.
- [x] Search labels: translated hits stay unlabelled unless pinned (was labelling a car wash «мити руки"). Fixed on main myself.

- [x] feat/library-settings: PR #6 merged after Sonnet review; I fixed the findings (typed confirm for replace, orphan profile ids, load error state) and resolved conflicts.
- [x] feat/pwa: PR #7 merged. Offline verified in a real browser: pictograms cached (crossorigin added everywhere + regression spec), banner above mobile nav, split ARASAAC data groups.

- [x] feat/card-sets: PR #10 merged — «Набори карток» /sets: 8 printable sets (incl. «Безпека» with сховатися), S/M/L, Fitzgerald colours by word type + printed legend, 6mm key-ring hole, remembered print settings. Gemini → Claude review → Claude fixes; post-merge Codex/Gemini review pending (quota).

- [~] feat/print-formats: PR #14 — A4 / workbook strips (160mm) / whiteboard landscape + card-per-page. Codex (from Claude WIP) → Gemini review (3 minor, fixed by me). Merging after CI.
- [~] feat/visual-timer: PR #15 — /timer. Claude WIP → Gemini → Codex review (5 issues: lingering chime, phone overlap, wake-lock race, late +1 хв, wrong announcement) → Gemini fixing.
- [x] feat/vocabulary-more: PR #13 merged — 146 new visually-checked words (232 → 378): body/pain, clothing steps, Ukrainian food, weekdays, seasons/weather, colours, places, transport, helpers, обережно/можна. Claude → Gemini review (fixed weekday off-by-one, removed «відбій» from siren, 10 picture swaps, russianisms).
- [x] PR #12 merged — Codex post-merge review found & fixed: wrong choice saved after reorder in another tab, stale reset hold, Now/Next caption clipping, e2e port collisions; show mode now reloads silently without leaving fullscreen. Claude reviewed.
- [ ] Next: ready-made board templates on the library page (after timer, both touch library)

Note: 01:30–04:10 all three providers were out of quota (Gemini 00:39, Claude ~01:30, Codex since 00:05); work resumed 04:15.

## Backlog (next, in order)
1. Integration: library page, board editor with symbol picker (search, recent, favourites, photos), show + print routes wired to Dexie.
2. Migrate board components to design tokens; kid-facing screen mode: huge cards, tap to mark done, celebration on finish (reduced-motion safe).
3. Print polish: A4 and A5 options, "for workbook" (half page, staple margin) and "for whiteboard" (large, laminate and cut) presets, cut/Velcro marks, credit line.
4. Request and emotion cards (Допоможи / Ще / Перерва / Стоп; радий / сумний / злий...) as ready-made sets.
5. Vocabulary review page: every dictionary word with its picture, for the teacher to approve or swap.
6. Settings + backup UI (export/import), child profiles.
7. PWA offline, accessibility pass, e2e smoke test.

## Notes
- Codex (GPT-6.3 Astra) usage limit hit at ~00:05; its tasks handed to Claude Sonnet 5.5. Codex usable again after 04:06.

## Needs the owner
- ~~workflow scope~~ done, CI pushed.
- Hosting choice, product name, code licence.
