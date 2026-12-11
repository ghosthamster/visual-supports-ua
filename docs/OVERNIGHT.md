# Overnight log (2026-12-11 → 06:00 2026-12-12)

Owner approved autonomous work. Every PR gets a review from a different model than the one
that wrote it, plus my own lint/test/build run, before merging to main.

## Running / done
- [x] M0 scaffold, shared models, Dexie schema, ARASAAC spike (main)
- [x] feat/data-layer: PR #1 merged after Sonnet review + Codex fixes (73 tests). Fixed a Linux-only CI failure myself (Dexie vs Node Blob constructor; src/test-setup.ts).
- [x] feat/board-ui: PR #2 merged after Codex review + Gemini fixes (60/60 print-to-PDF matrix). I rebased it onto themes and resolved conflicts.
- [x] feat/vocabulary-uk: PR #4 merged. 231 words, all with verified pictograms, after Gemini language review.
- [x] feat/themes: PR #3 merged. Compact header with theme menu, bottom tab bar on phones, no flash, self-hosted fonts, print reset.

- [~] feat/symbol-picker: picker dialog, /symbols, /vocabulary review page (Sonnet)

- [~] feat/kid-show-mode: kid-facing show mode (fill screen, tap-to-done animation, now/next, token celebration), theme-aware board colours, high-contrast print on white (Gemini)

- [~] feat/symbol-picker: PR #5 (Sonnet). Codex review: async race bugs, delete-in-use guard, photo validation. Sonnet fixing.
- [~] feat/board-editor: editor, show, print, new routes (Codex), based on PR #5
- [x] Search labels: translated hits stay unlabelled unless pinned (was labelling a car wash «мити руки"). Fixed on main myself.

- [~] feat/library-settings: PR #6 (Codex) library home, settings, profiles, backup. Sonnet reviewing.
- [~] feat/pwa: offline service worker, manifest, app icon, update banner (Sonnet)

## Backlog (next, in order)
1. Integration: library page, board editor with symbol picker (search, recent, favourites, photos), show + print routes wired to Dexie.
2. Migrate board components to design tokens; kid-facing screen mode: huge cards, tap to mark done, celebration on finish (reduced-motion safe).
3. Print polish: A4 and A5 options, "for workbook" (half page, staple margin) and "for whiteboard" (large, laminate and cut) presets, cut/Velcro marks, credit line.
4. Request and emotion cards (Допоможи / Ще / Перерва / Стоп; радий / сумний / злий...) as ready-made sets.
5. Vocabulary review page: every dictionary word with its picture, for the teacher to approve or swap.
6. Settings + backup UI (export/import), child profiles.
7. PWA offline, accessibility pass, e2e smoke test.

## Needs the owner
- ~~workflow scope~~ done, CI pushed.
- Hosting choice, product name, code licence.
