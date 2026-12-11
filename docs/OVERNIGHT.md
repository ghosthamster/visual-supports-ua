# Overnight log (2026-12-11 → 06:00 2026-12-12)

Owner approved autonomous work. Every PR gets a review from a different model than the one
that wrote it, plus my own lint/test/build run, before merging to main.

## Running / done
- [x] M0 scaffold, shared models, Dexie schema, ARASAAC spike (main)
- [~] feat/data-layer: services (Codex GPT-6.3 Astra). PR #1 reviewed by Sonnet: merge after fixes (data loss on merge import, search resilience, apostrophes, object URL leaks). Codex fixing.
- [~] feat/board-ui: PR #2 reviewed by Codex: merge after fixes (A4 clipping at L/XL, Ctrl+P skips print tree, pagination, dialog focus). Gemini fixing.
- [~] feat/vocabulary-uk: PR #4, 199 words, 197 pinned ids (Sonnet). Gemini reviewing language + pictogram fit.
- [~] feat/themes: PR #3 done by Gemini (day/night/calm/contrast, /themes showcase); Sonnet reviewing.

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
