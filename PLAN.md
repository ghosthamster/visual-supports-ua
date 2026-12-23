# Visual Supports UA: Development Plan

A free, non-commercial web app for teachers and assistants of autistic children
that builds **printable visual supports in Ukrainian**: first-then boards,
visual schedules, token boards, choice boards, and later activities and
social stories.

## 1. Principles

- **No accounts, no server storage.** Everything lives in the user's browser
  (IndexedDB). Users back up and move data with an export/import file.
- **Screen and print.** Every board works full-screen on a tablet or
  interactive whiteboard (tap to mark a step done) and prints as a clean A4
  page that can be laminated and cut.
- **Consistency for the child.** The same action always uses the same symbol.
  Pictures come from symbol libraries or the user's own photos, never from
  random image generation.
- **Ukrainian by default.** UI, labels, fonts and keyword search are Ukrainian
  first. English UI can come later.
- **Non-commercial.** No ads, no paid tiers. This is required by the symbol
  licences (see section 7).
- **Children's photos never leave the device.**

## 2. Inspiration: firstthen.org

Reviewed on 2026-12-11. A free, local-only first-then board by teacher.dev,
with sister apps for token boards, visual timetables and choice boards.
Worth borrowing:

- Board on screen first; printing is Ctrl+P from the same view.
- 2, 3 or 4 steps with editable headings ("FIRST", "THEN").
- A board colour per student, plus a colour per step (red First, green Then).
- High-contrast mode for low vision (CVI): yellow line symbols on black.
- Symbol search with skin and hair colour choice (ARASAAC supports this).
- Recent and favourite symbols; "My photos" tab.
- Everything saved on the device, with backup download and restore, and a
  favourites file to move symbols and photos between devices.

Gaps we fill: search and labels only in English and Spanish (a Ukrainian
search like "мити руки" returns nothing), four separate sites instead of one
app, and no worksheet or activity generators.

## 3. Architecture

| Area | Choice | Why |
|---|---|---|
| Frontend | Angular (latest, standalone components, signals) | Owner's main stack |
| Backend | None in v1 | Local-only storage; static hosting |
| Storage | IndexedDB via Dexie.js | Boards, child profiles, uploaded photos, cached symbols |
| Symbols | ARASAAC REST API, called from the browser; images cached in IndexedDB | Largest free AAC set, CC BY-NC-SA |
| Printing | Dedicated print layouts with CSS `@page A4` and `@media print` | Browser "Save as PDF" works everywhere |
| PDF export | Client-side (pdf-lib or pdfmake) in v1.1 | One-click PDF without the print dialog |
| Offline | PWA (Angular service worker) | Classroom Wi-Fi is unreliable |
| Hosting | Static: GitHub Pages or Cloudflare Pages | Free, no server to maintain |
| CI | GitHub Actions: lint, unit tests, build, deploy preview | |
| Later backend | Small .NET minimal API, only for AI features | Keeps API keys off the client |

### Data model (IndexedDB)

- `Symbol`: id, source (`arasaac` / `photo` / `dyvogra` / `mulberry`),
  sourceId, labelUk, keywords[], imageBlob, attribution.
- `Board`: id, type (`firstThen` / `schedule` / `token` / `choice` / ...),
  title, items[] (symbolId, label override, done flag), style settings,
  childProfileId?, createdAt, updatedAt.
- `ChildProfile`: id, display name or nickname, favourite rewards
  (symbolIds), preferred symbol size, preferred colours. Stored locally only.
- `Settings`: default font, letter case (upper/lower), label position,
  border style, page margins, attribution text.

Backup file: one JSON document (photos as base64) with a schema version, so
imports keep working after upgrades.

## 4. Version 1 (MVP)

Goal: a teacher can make and print the four core boards in under two minutes.

1. **Symbol search** in Ukrainian, with Recent and Favourites tabs: query ARASAAC; if Ukrainian results are
   thin, fall back to a curated Ukrainian-to-English keyword dictionary for
   core classroom vocabulary (school routines, food, toilet, play, emotions).
   The user can rename any label.
2. **Own photos**: upload a photo, crop to square, give it a label. Stays local.
3. **Templates**
   - *First → Then*: 2 or 3 steps ("Спочатку / Потім / Потім").
   - *Visual schedule*: vertical or horizontal strip, 3 to 10 items, cut lines,
     optional "done" column or pocket.
   - *Token board*: 3, 5 or 10 token slots, reward slot, plus a sheet of
     tokens to cut out (stars, smileys or a chosen symbol).
   - *Choice board*: 2, 3 or 4 options with a header ("Я хочу...").
4. **Style controls**: symbol size (S/M/L/XL), label above/below/none,
   upper or lower case, print-friendly Cyrillic font (e.g. Andika or Nunito),
   editable step headings, board colour per child, colour per step,
   skin and hair colour for people in symbols, high-contrast mode.
5. **Screen mode**: full-screen board for a tablet or whiteboard; tap a step
   to mark it done.
6. **Print view**: A4, correct margins, cut and Velcro marks, automatic
   attribution footer on every page.
7. **Library**: saved boards in the browser; duplicate, rename, delete.
8. **Backup**: export and import all data as one file.

Out of scope for v1: accounts, sharing links, AI, activities, PDF export
button.

## 5. Milestones

| # | Milestone | Done when |
|---|---|---|
| M0 | Project setup | Angular app, ESLint, unit tests, GitHub Actions build, deployed preview |
| M1 | Spike: ARASAAC from the browser | Confirm CORS, Ukrainian search coverage, image URLs and caching. If CORS fails, add a tiny proxy (Cloudflare Worker) or bundle a curated symbol subset |
| M2 | Symbol picker + card component | Search, pick, rename label, own photo upload |
| M3 | Four templates + print layouts | All four boards print correctly on A4 in Chrome, Safari, Firefox |
| M4 | Library, child profiles, backup | Save, reopen, export, import |
| M5 | PWA + polish | Works offline after first visit; accessibility pass; Ukrainian copy review by the teacher |

## 6. Later phases

**Phase 2: classroom materials**
- Emotion cards and request cards ("Мені потрібна перерва", "Допоможи", "Ще").
- Topic communication boards (canteen, lesson, toilet, playground), grid
  sizes 4 to 24.
- Activity generators, inspired by worksheet generators: matching pairs,
  lotto/bingo, sorting by category, "find the same" built from the chosen
  symbols.
- Colouring pages from symbol outlines.
- Tracing worksheets for Ukrainian letters and words.
- Native PDF export button.

**Phase 3: social stories and AI (optional)**
- Social story editor: one picture and one short sentence per page.
- AI draft of the story text in simple Ukrainian, always shown as a draft
  for the teacher to edit. AI suggests symbols from the library, it does not
  generate pictures.
- AI symbol search by phrase ("мити руки" finds the right pictogram).
- Requires the small .NET backend proxy; no child data or photos are sent.

**Phase 4: more sources and sharing**
- Additional symbol sets: Dyvogra (Ukrainian), Mulberry, Sclera, OpenMoji.
- Share a board as a file or as a link that encodes the board in the URL
  (still no server). **Done:** «Поділитися» in the editor and on the library
  card; `/import` previews a received board and saves it as a new copy.
  - File (`*.vsboard.json`): the board plus the symbols it uses. ARASAAC
    symbols travel as ids only; personal photos are left out unless the
    sender ticks a checkbox (with a warning about children's photos).
  - Link (`/import?b=…`; `#b=…` is also read, and links move to it after a release): deflate-raw + base64url, never carries photos
    (those cards become labelled empty slots); above ~8000 characters the
    dialog suggests the file. The host must serve `index.html` for unknown
    paths (SPA fallback) so that `/import` opens from a pasted link.
  - Social stories (`*.vsstory.json`, payload version 2) and communication
    boards (version 3), scales (`*.vsscale.json`, version 4) and keyring cards
    (`*.vskeyring.json`, version 5) travel the same way, without the teacher's recordings
    or the child profile.
  - Everything received is validated strictly (`core/share/board-share.ts`).
- Paper sizes for the plain sheet print format: A4, A5 (take-home cards) and
  A3 (classroom wall). The layout is worked out once in A4 and the sheet is
  scaled to the paper; workbook strips and the whiteboard sheet stay A4.
- English UI.

## 7. Licensing and attribution

- ARASAAC pictograms: CC BY-NC-SA. Author Sergio Palao, origin ARASAAC,
  property of the Government of Aragon. Non-commercial only; derived works
  under the same licence. Every printed page carries the credit line.
- Sclera: CC BY-NC. Dyvogra: CC BY-NC-SA 4.0. Mulberry: CC BY-SA.
  OpenMoji: CC BY-SA 4.0.
- Materials users create are shared under CC BY-NC-SA.
- No content is copied from other worksheet sites; they are only inspiration.
- App code licence: to be decided by the owner.

## 8. Open questions

1. Does the ARASAAC API return enough Ukrainian keywords, and does it allow
   browser (CORS) requests? Answered in M1.
2. Hosting: GitHub Pages or Cloudflare Pages?
3. Product name and domain.
4. Which 50 to 100 words should the curated core vocabulary cover first?
   Best chosen with the class teacher.
