# Agent guide: Візуальні підтримки (Visual Supports UA)

Start here if you are an AI agent picking up this repo. [README.md](README.md) describes the
features. [PLAN.md](PLAN.md) holds the original product plan. This file covers how to work here:
commands, layout, conventions, traps, and the rules the owner set.

## What it is

- A free, non-commercial Angular PWA for Ukrainian teachers, assistants and parents of autistic
  children. They build visual supports both printable and on screen: boards, schedules, social
  stories, worksheets, games, card sets, keyring cards, a child passport, writing paper and
  number-shape maths.
- **All UI text is Ukrainian.** Code, comments, commits and PRs are in English.
- **No accounts, no server.** Data lives in IndexedDB (Dexie). Backup and restore use a JSON file.
  It works offline through a service worker.
- **Live at https://visualhelp.party.** It is served as Cloudflare Workers static assets. Every
  merge to `main` deploys automatically once CI is green.
- **The repo is public.** Never commit secrets, API keys, personal data, or the owner's or
  children's details. See [LICENSE](LICENSE) for the scope of the source code license.

## Commands (Node 22: `nvm use 22`)

```bash
npm ci
npm start                       # http://localhost:4200
npm run lint                    # ng lint (ESLint + Angular rules)
npx ng test --watch=false       # Vitest unit tests (~2,200)
npm run test:scripts            # node --test scripts/*.test.mjs (build scripts, audio, SEO)
npm run build                   # see "Build pipeline" below
npm run test:sw                 # two production builds: slow first install, service-worker update A→B, offline
npm run test:csp                # after a build: main pages under the built _headers, no CSP violations
npx playwright test --project=chromium e2e/<spec>.e2e.ts --trace=off   # targeted e2e
npm run e2e                     # full suite (~720 tests, ~13 min on a CI machine; CI runs 4 shards)
npm run e2e:webkit              # child screen, recordings, main flows as on an iPad; needs `npx playwright install --with-deps webkit`
npm run e2e:firefox             # what can differ in Firefox (CI: 2 shards); here only in the Playwright Docker image
```

- Run the targeted e2e specs for the area you changed. The full suite is slow and writes large
  traces. With `--trace=off`, disk usage stays small; a full disk once broke every run.
- `test:scripts` imports from `node_modules`. In a fresh worktree, run `npm ci` first or symlink
  `node_modules`.

## Layout

| Path                          | What lives there                                                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `src/app/app.routes.ts`       | Top-level routes. Every section is lazy (`loadComponent` / `loadChildren`).                                            |
| `src/app/app.html`, `app.ts`  | Shell, main nav and the «Більше» menu                                                                                  |
| `src/app/core/`               | Models (`models.ts`, `keyring.ts`, `passport.ts`, `number-shapes.ts`, …), Dexie DB (`db.ts`), title/canonical strategy |
| `src/app/core/services/`      | Settings, backup, speech/audio, symbol search, vocabulary loading, …                                                   |
| `src/app/features/<section>/` | One folder per section: pages, print views, specs                                                                      |
| `src/app/data/`               | Ukrainian vocabulary (`vocabulary-uk.ts`, lazy) and the generated slim pin index                                       |
| `public/audio/`               | Pre-generated MP3s (`uk/`) plus `manifest.json`                                                                        |
| `scripts/`                    | Build steps and generators. Each has a `*.test.mjs`.                                                                   |
| `e2e/`                        | Playwright specs, including `a11y.e2e.ts` (axe in day/night/contrast themes)                                           |
| `.github/workflows/ci.yml`    | build, pwa (service worker, CSP), 4 e2e, 2 webkit and 2 firefox shards, then deploy (never over a newer live version)  |

## Conventions

- Angular 22: standalone components, signals, `ChangeDetectionStrategy.OnPush`, zoneless.
  Follow the nearest existing feature. Keyrings are a good example of a section with list, editor,
  show and print views.
- **Adding a section:**
  1. a lazy route;
  2. a nav entry (usually under «Більше»);
  3. a title in `src/app/core/section-titles.json`: say what a teacher would search for;
  4. a description in `scripts/section-descriptions.json` (170 characters at most). The build makes
     the page's HTML and its sitemap entry from 3 and 4;
  5. an e2e spec;
  6. axe checks in `e2e/a11y.e2e.ts`;
  7. a README entry.
- **Accessibility:**
  - visible labels;
  - keyboard paths that work;
  - `aria-live` for status messages;
  - focus moved sensibly after add, move or delete. Safari does not focus a clicked button;
    `core/click-focus.ts` does, so a dialog can return the focus to `document.activeElement`;
  - layouts that work at 320–390 px wide with no horizontal scroll;
  - the header with 200 % text: it changes by its width in `rem` (container queries in `app.scss`).
    No page scrolls sideways at 320 px with 200 % text: a new page joins `e2e/large-text.e2e.ts`;
  - the header and the bottom navigation lie over the page: `scroll-padding` on `html` (`styles.scss`)
    keeps the focus and `#` jumps clear of them. An element needs a `scroll-margin` only for a bar of its
    own page, less `--nav-room`;
  - a pressed button that would become disabled or go away must not lose the focus: use `aria-disabled` with
    a guard in the handler, or move the focus to the next item, else the last, else the heading;
  - forced colours (Windows high contrast) remove every background. A chosen option is seen there by its
    `aria-pressed`, `aria-checked`, `aria-selected` or `aria-current` (one rule in `styles.scss`); a colour to
    choose from has the class `swatch`. Check with `forcedColors: 'active'`;
  - links that repeat on every card name their item, with the visible word first: «Друк дошки «Ранок»»;
  - after «Створити свою копію» the focus goes to the `h1` of the editor, never to a field, which would
    open the keyboard of a phone: the page of the ready item navigates with `{ info: OWN_COPY }`, the
    editor calls `focusOwnCopy` (`core/own-copy-focus.ts`);
  - after any other change of page `PageFocus` (`core/page-focus.ts`) fills a lost focus: the new page's
    `h1`, or on the way back (Back, `replaceUrl`) the link or tile that was used, found by its `href`,
    `data-tile` or `id`. So a page needs an `h1`, and an address replaced by hand needs no focus code. It
    takes the focus from nobody, scrolls nothing and ignores filters and `#` links. A field never gets it;
  - a ticked step gets paler by its frame, picture and heading, never by `opacity` on its words.
- **A ready story is read without a copy** (`/stories/ready/<id>/read`, route data `ready`): the reader is the
  one of own stories, and `StorySession` fills it from the template (`StoryTemplateService.view`) and never
  writes. Its canonical address is the page of the story. In the list a tap opens that page and «Створити
  копію» makes a copy at once; in the lists of ready boards and scales a tap still makes a copy.
- **A ready board or scale is shown without a copy** (`/templates/<id>/show`, `/scales/ready/<id>/show`): the show
  page of own items inside a component that provides an in-memory repository (`ReadyBoardRepository` overrides
  only `get` and `update`), so `BoardSession` does not know of it. A new method that show mode calls must write
  through `update` too. `LEAVE_SHOW` (`core/ready-page.ts`) is the way out: back to the page of the ready item.
  The ticks are only in memory, so the page switches off pull-to-refresh (`overscroll-behavior`).
- **Print:**
  - sizes in mm through `@page` CSS and SVG/mm units;
  - pages must print exactly at 100% scale;
  - tell the teacher to choose «Фактичний розмір» / 100% with `<app-print-hint>`, and name it on the print
    button with `aria-describedby="print-hint"`;
  - size a label with `fitLabel` (`features/boards/label-fit.ts`), so no word is cut or broken;
  - a keyring label under a picture takes up to two lines before it gets smaller (`keyringLabelPt`);
  - keep content away from the paper edge;
  - a preview shrinks to the screen with `fitPaperToScreen()` (`print-sheet/fit-paper.ts`) and unitless
    `calc()`: older browsers cannot divide a length by a length.
    A `ResizeObserver` that changes the height of what it observes writes in the next frame, as there;
  - a job of different boards has one paper and is all portrait (`sharedPage` of `PrintSheet` turns a
    landscape sheet): Safari cannot mix orientations. The turned sheet fills
    the 190 × 275 mm of a portrait one exactly: WebKit prints a taller one on an extra sheet and
    enlarges a job narrower than the page;
  - Firefox raises the `@page` margin to what the printer cannot print and splits a sheet that no longer
    fits, so only there (`@supports (-moz-appearance: none)` in `print-sheet.scss`) sheets are shorter.
    A job has one page name: a second one, or a flex column with a gap, gives blank pages there;
  - the child's name prints on the line above the attribution (`owner` of `PrintSheet`), in 4.5 mm no
    board uses, so it moves nothing. It is off by default and remembered only on the device
    (`printedName`). On the screen a list of boards always says whose they are,
    also the names of links and buttons, in a question or a message (`titleWithChild`); the child's screen never;
  - the observation sheet (`boards/observation-sheet`) is for the adult: it stores nothing, neither marks nor
    the choice of it. Its styles take their heights from `observation-layout.ts`, which fits Firefox's sheet;
  - «Мій день» (`boards/my-day-sheet`) goes home with the child and stores nothing either. It says what the
    child did, never how the child behaved, and always prints pictures, of 28 mm at least: more steps take
    a second sheet;
  - a print is the same in every theme of the app (`e2e/print-themes.e2e.ts`): a contrast rule that can
    reach a sheet asks for the board's own `highContrast` (`:host([data-theme='contrast'])`, `_contrast` in
    `_boards-shared.scss`), never for the theme on `html`;
  - content too wide for the page adds no page: Chromium shrinks the whole job. A page count does not
    show it, so check the scale in the PDF as `pdfPages` in `e2e/print-boards.ts` does.
- **Stored data:**
  - Dexie schema is at **v9**. Add a new table with a new `version()`.
  - `voiceClips` stores re-downloadable shelter MP3 blobs by file name. Backups exclude it,
    and «Видалити всі дані» clears it.
  - Backups carry a schema number chosen by content (`backupSchemaVersionFor`: 8 when passports
    exist, 9 when keyrings exist, 10 when child-screen tiles are chosen, 11 when a board card has a
    recording, 12 when a step is cancelled, 13 when worksheets are saved, 14 when a child has own
    child-screen tiles, 15 when a worksheet of the kind `work` is saved). An older app calls an unknown
    kind of worksheet a damaged file, so a new kind needs the next number.
  - `kidHome` in a backup holds only the child screen's tiles, each rebuilt from known fields; tiles
    whose item is missing are dropped. A merge keeps this device's own tiles when it has any; a full
    restore takes the file's. Session state, and any PIN added later, must never go into a file.
  - Old backups must always still import.
  - **A merge asks who edited last, not who wrote last.** `updatedAt` moves with every write, also with
    a tick. `contentEdit` (`core/content-edit.ts`) holds the time of the last edit after a write that
    left the content alone. A new save path of a board, story, communication board, scale, passport or
    keyring set stores `stamped(stored, next)`, which sees by itself whether the content changed; a
    change to many items at once (`replaceEverywhere`, a deleted profile or picture) uses `stampedAside`. A new
    field that is progress or a switch of show mode joins `NOT_CONTENT` there. Without `contentEdit`,
    or with one of another revision (an older app wrote the item), `updatedAt` counts. So it needs no
    backup schema number and no Dexie version.
  - A new kind of item that a merge compares joins `MERGE_KINDS` (`core/services/backup-merge.ts`) and
    `backup-merge.spec.ts`. `inspectBackup` and the merge use the same `planMerge`, so the dialog says
    what will happen. Equal content is never written: this device keeps its own ticks. Profiles,
    settings and picture names stay as they are here. A version that replaces the one here gets a later
    `updatedAt` (`stampedOver`): an open editor or show mode sees a change only by that.
  - Inside a Dexie transaction, read first and compare after: over a long chain of `await`s that touch
    no table Dexie forgets the transaction, and the next write runs outside it.
  - The home page reminds of a backup copy (`core/services/backup-reminder.ts`, `library/backup-note.ts`):
    5 own items without any copy, the oldest 3 days old, or 3 items edited since a copy 30 days old
    (`contentTime`, so ticks do not count). «Нагадати пізніше» is for 14 days. An export counts as a copy, also
    without recordings; so does a full restore, and a merge into a device without own items. The date is only
    in browser storage. The list waits for the answer (at most 1 s, and only when a reminder may be due), so
    the note never pushes it down. A new kind of item joins `REMINDER_TABLES`.
  - Browser-storage keys (`localStorage`/`sessionStorage`) live only in `src/app/core/app-storage.ts`;
    «Видалити всі дані» removes them all and `scripts/storage-keys.test.mjs` enforces it.
  - The child session is per tab (`sessionStorage`). Only the installed app also keeps it in
    `localStorage` (`KidSession`), so a relaunch opens `/kid` again; every adult exit must go through
    `KidSession.end()`, which clears both.
  - A symbol record may hold only a picture's address. `PictureBackfill` finds such records (at
    start, when one is stored, when online again) and stores the image in the background, so a
    `create()` never has to fetch.
  - Never store a Blob that was read from the database, not even through `update()` or `modify()` on
    its record: in Safari that can lose its file for good. Store a copy (`core/in-memory.ts`), and
    change a symbol only through `SymbolLibraryService`. It also reads a picture again when its
    `<img>` reports an error, so a view needs no code for that.
  - An import prunes picture ids that neither the file nor (on merge) this device has, except
    on talk cells: those keep their label and recording and show as a label-only tile.
  - A file exported without recordings never deletes a local clip. A merge gives each incoming
    item a local clip by its words (never by position); a clip left unused waits for the sweep. For
    board cards this holds for every file below schema 11: it knows of no board recordings.
  - A board card's own voice is `BoardItem.recordingId` (not on token boards). The board and story
    editors keep new and undoable clips in a `drafts` map, stored together with the owner. Typing a
    caption keeps the clip; a picture of another word drops it and says so. A copy shares the clip.
    The talk editor's cell dialog does the same, except that a caption the teacher typed is kept
    with a new picture, and then so is the clip.
  - A copy of a board or story may be for another child (`duplicate(id, copyFor)`, asked by
    `<app-copy-for-dialog>` only where profiles exist). It starts without ticks, tokens or a choice.
    Copies for several children go through `duplicateForEach`: one transaction, all copies or none.
    The app never puts a child's name into a title: titles are shared, names are not.
  - Every repository deletes through `deleteWithUndo` (`core/services/undo-delete.ts`), which returns
    the way back: a function holding the only copy, with in-memory clips. It never overwrites an item
    that is back already and drops ids of what was deleted meanwhile. The list page shows it with
    `<app-undo-offer>` through `RemovalStatus`, which forgets it when the page is left or the data
    is erased or replaced, in any tab. A message about something else (a copy was made) goes
    through `RemovalStatus.note`, which keeps the offer. A new kind of item does the same and joins
    `undo-delete.spec.ts` and `e2e/undo-delete.e2e.ts`.
    A profile has a way back of its own (`ChildProfileRepository.delete`): its boards and stories get
    their child again, unless they got another one.
  - On a small screen (under 640 px wide or up to 600 px high) that offer is a bar fixed above the
    bottom navigation. The page never scrolls to it: it takes the focus without scrolling, and
    `--undo-room` makes the page longer, so that the last card and the footer can be scrolled clear of
    it. Anything else fixed or sticky at the bottom of a list page adds `--undo-room` to its `bottom`.
    When the offer goes away, the focus returns to the place in the list (`takeRemovalPlace`), and
    after an undo to the returned item, never to the heading of a long list.
  - Every kind of item that shows pictures is in `SYMBOL_OWNERS` (`core/services/symbol-owners.ts`).
    Counting the uses of a picture, deleting it and «Замінити скрізь» (`replaceEverywhere`) go
    through it, so a new kind joins there and in `seedRichData`. A replacement writes only the
    items, never a picture's record; a card without its own caption gets the old word. It moves
    `updatedAt` on by 1, so open editors notice and the lists keep their order. The pictures picked
    for games and worksheets (browser storage) are not part of it.
  - Deleting a picture (`deleteSafely`) returns the way back too: the picture with its star, and every
    item nobody has changed since. A communication board is not written at all: its cell keeps the word,
    the recording and the id of the missing picture (a label-only tile, as after an import). A board card
    without its own caption still becomes empty and loses its recording. The question says how many
    (`places` and `loses` of `SYMBOL_OWNERS`), so a new kind fills these in.
    The delete and its undo both store an item with `stampedAside`: neither is an edit for a merge.
  - Read a worksheet kind's pictures with `picturesOf` (`activities/activity-config.ts`), never
    `config.pictures`: that is the common list of older versions, kept unchanged as the start list.
    The page stores through `mergeConfig`, so two tabs keep each other's worksheets. A picture that
    could not be read stays in its list and is not shown; only one that is surely gone is dropped.
    The changes of a ready card set are stored as words (`card-sets/card-set-changes.ts`), so a set
    still gets its new words and pictures. Both live in browser storage and are not in a backup.
    `saveCardSet` returns what to tell the teacher when the browser did not keep them.
  - A saved worksheet (`worksheets`, `core/worksheet.ts`) holds its title, one kind, the picture keys
    and the settings of that kind only. The draft of `/activities` stays in browser storage and is
    never touched by opening or saving one. `WorksheetSession` stores the opened one, and says so when
    another tab changed or deleted it. A new setting of a kind needs a default in `cleanWorksheet`, or
    older backups and worksheets are refused. Only picture ids count as uses of a picture: the
    `word:` keys are words of the dictionary. A picture kept in a setting (`work.then`) joins `pictureKeys` and
    `mapWorksheetPictures`.
  - `/activities` up to 800 px wide has the kinds of worksheet before the row of actions (`kindsFirst`), a
    wider one after it. The page itself changes, not `order` in CSS: the keyboard goes as the eye does.
  - «Моя робота» (`work`) is laid out in mm: `workCell` gives the side of a card and of its place on the strip,
    `e2e/work-system.e2e.ts` checks the fit. Its signs must differ by more than colour.
  - The child screen has one common set of tiles, and a child (profile) may have an own one
    (`KidHomeStore.sets`, `kidHomeSets` in a backup). A child without one has the common tiles, and the
    first change on `/kid/setup` makes an own set, so the common one never changes by accident.
    `KidHomeStore.tiles()` means the tiles of the running session; a page for the adult says whose
    (`tilesOf`, `KidScreenChoice` with `<app-kid-screen-for>`). `KidSession.child()` is whose session it
    is and survives a relaunch. An opened tile notes that child in its history entry, so
    Forward never opens an item of the child before. The child's screen never shows or asks a name. An own set goes, and comes
    back, with its profile. A merge keeps the sets of this device and adds those of other children.
  - A child-screen tile's picture is worked out from the stored item (`kid-home/tile-picture.ts`), so
    it is never stored. A new ready item whose first picture says little («я хочу») or frightens gets
    a line in `READY_PICTURES`.
  - `KidHomeStore.keepTile` wraps that function for a kind with child-screen tiles (in every set). `/kid/setup`
    hides the tile of a deleted item at once but takes it out of storage only when it is left, so
    an undo in another tab finds it.
  - An editor that reloads another tab's version fetches its pictures first, then checks again that
    the teacher has not typed or recorded meanwhile (`StorySession`, `BoardSession`).
  - A control a child taps in show mode that switches both ways, or moves the page, ignores the rest of
    a burst of taps with `RepeatedTap` (`core/repeated-tap.ts`); `app-symbol-card` does so by itself.
    A list that moves needs one guard for all its controls. A key, a switch or a screen reader
    (`isAssistiveClick`) always goes ahead. An e2e test that taps the same control twice waits 600 ms.
  - A press too many harms nothing in show mode. `ShowBoard` starts on the first open card or a heading,
    never on the exit; a view marks another place with `data-start` (a control, a heading, or what holds
    its cards). Never on an element whose name changes by itself, as the timer's: a screen reader says each change. After a reload on a touch screen that focus has no ring until a key is pressed (`data-quiet-focus`). It goes there again when a pressed button leaves the page with the focus. At an end the focus
    goes to the words («Молодець!», «Готово!»), never to a button that starts anew or leaves.
  - A held Enter is one press: `ignoreHeldKeys` (`core/held-key.ts`) drops its repeats inside
    `[data-one-press]` (every `ShowBoard`, `/kid`), and anywhere once the focus has moved. A child's view
    outside `ShowBoard` gets that attribute; a view that listens for keys itself checks `event.repeat`.
    `e2e/show-keys-and-focus.e2e.ts` holds keys and presses twice.
  - Where something ends in show mode, put `<app-kid-return />` («До вибору») first and make the
    other buttons secondary. It shows only in a child session and does not end it. The child gets
    no control that changes a running timer.
  - Boards are silent in show mode: a recorded card plays on a tap, never by itself. Every schedule
    view gives a recorded step a listen button too, because a tap on the card ticks it or moves on.
    The voice service is created only for a board with recordings; its corner button then replaces
    the chime.
  - Show mode follows the stored board live (`follow` in `BoardSession`): it draws only what differs
    from the screen and never writes. A tap that meets a newer version is stored for the same step at
    its new place (`boards/same-step.ts`: cards have no id), or not at all when the step is gone. A
    schedule keeps the element of a step (`step.key`), and with it the focus. For 400 ms after an edit
    has put other cards on the screen a finger's tap does nothing (`rearranged`).
  - A change of plan (`core/plan-change.ts`, schedules and weeks only) is two marks on `BoardItem`:
    `cancelled`, and `replaces` on the card right after it. The word is always «Скасовано»: «Не
    сьогодні» would be wrong on another day of a week. A cancelled step is seen in every view, but is no
    step to do: use `isCancelled` wherever steps are counted, ticked or skipped. The pair moves as one
    (`moveStep`), and the editor drops marks that lost their pair (`tidyPlan`). It is an edit of the
    teacher (`contentEdit`), and «Скинути» keeps it. A copy, a copied day and a shared board get the
    usual plan (`usualBoard`), so the share format stays the same.
  - A plain `<img>` in a show view gets `appHideBroken` (`core/hide-broken-picture.ts`): a picture that
    does not load is hidden, keeps its place and is asked for again when online. The pictures of the
    calming scales and of everything for the shelter (the set, its ready board, stories and talk topic) ship
    with the app (`public/pictograms`, `core/bundled-pictures.ts`, about 415 kB); a changed picture there
    needs its file. A picture that is not stored is shown from there (`shownAddress`); one with the skin or
    hair of the settings only when its own address does not load (`repairImage` of `SymbolLibraryService`).
    A record always keeps the ARASAAC address.
  - A child finds a word on a communication board by its place: in show mode nothing may move the
    grid. The sentence strip (`talk-show.scss`) has a fixed height; a new message or control goes
    inside it. Heights there count from `svh` (`--screen`), never `dvh`: a phone browser's bars come
    and go under the finger. `e2e/talk-steady-grid.e2e.ts` checks five screens, also with 200 % text.
    Its rows are as high as their words need and share the rest, so that all are in view on a phone;
    where they cannot be, a sign over the grid shows that there is more below.
  - The way to other communication boards (`talk-boards-show.ts`, used by the show page and the editor) is
    not a navigation: Back and exit leave from any board at once, and the sentence lives only in memory.
    Each word holds its recording itself, and the pictures of visited boards are kept until the show
    ends. In a child session it offers only the boards that are tiles, and the one that was opened.
    Its button is the leftmost in the corner, and `--corner` in `talk-show.scss` counts its width.
  - «Лише слова» (`style.wordsOnly`, schedules, weeks and first-then boards) hides the pictures and deletes
    none. It needs no schema or share version: an older app ignores it and shows the pictures. Each view of
    these boards passes it to `app-symbol-card`, which draws the word (`word-card.scss`): on the screen CSS
    finds the size from `emsForLines`, on paper `wordCardPt` gives it in pt. The tick and «Скасовано» have a
    place of their own under the word, so nothing moves. A card without any word keeps its picture; the
    tiles, the list of boards and the observation sheet keep the pictures too.
    On a phone a list with a long word (`hasLongWord`), and any list with 200 % text, has the number and the
    listen button over the card. A word is never under 9 px on the screen: it wraps instead.
    The editor of a week shows one day at a time where a column is too narrow for the longest word
    (`oneDay` in `week-board.ts`). The printed week draws its words itself (`fitWord` in `week-print.ts`).
  - On a token board in show mode the reward and all tokens are in view, and giving or taking one
    moves nothing (`e2e/token-show.e2e.ts`): «Ще раз» of a board opened finished has a place of its own.
    Sizes in `rem` there have a limit in container units, for 200 % text; the reward's name is sized by
    its length and its longest word (`rewardFit`).
  - The countdown without a clock (`timer/count-run`, a mode of `/timer`) is moved only by the adult: its
    buttons are `app-hold-button` (a finger holds, taps do nothing; the keyboard, a switch and a screen
    reader press twice). A taken piece leaves its empty place. One piece may come back, only the last
    one taken, for a slip. The child screen has no tile for it: a child alone could not move it on.
  - «Скільки днів до…» (`timer/days-until`, the third choice of `/timer`) is only a sheet of paper: it is no
    mode of the stored timer settings and keeps nothing. Its words need no case («Потім:» and the word as it
    is). It loads by itself (`@defer`), because the timer needs no picture picker.
  - A child finds a scale's level by its place: in show mode every level is in view at once on usual
    screens, and nothing may move them (`scale-show.scss`). The place of the chosen level's text has
    the height of the longest one from the start: hidden copies of all texts lie in the same grid cell.
    A new message there needs such a copy too. `e2e/scale-steady-levels.e2e.ts` checks all ready scales.
  - The numbers of a schedule come from `stepNumbers` (`core/plan-change.ts`) in every view and print: an
    empty place has none, a cancelled step «–».
  - The corner buttons of show mode lie inside the frame of a board (`--show-corner-inset`). A heading
    keeps clear of them with `heading-beside-corner` (`_board-theme.scss`); `e2e/show-corner.e2e.ts`.
  - A horizontal schedule stays in one row where its words fit at a readable size (larger on a
    whiteboard). `schedule-fit.ts` splits longer ones into a grid, which scrolls on a small screen;
    it and the label sizes need the `ADVANCES` widths of `label-fit.ts`, so a new board font needs its widths there.
    A step's heading counts in the width of its card like the label.
  - Firefox takes `min-height: min-content` for 0, so a long label is cut there: a card that has it also
    gets `card-grows-with-words` (`_board-theme.scss`).
  - The board editor says beside «Показати дитині» which cards the child would see as blank places
    (`emptyCardsNote`, `boards/empty-cards.ts`). Such a message never goes on the child's screen.
  - One unreadable photo or recording never stops an export, a merge or a shared file. The backup
    keeps such a photo's record without a picture, leaves the clip out with
    `recordingsIncluded: false`, and the page says what to add again (`onUnreadable`).
  - The start-up sweep of unused recordings runs only when this is the only open tab (Web Locks,
    `sweepIfOnlyTab` in `core/services/only-tab.ts`, eager on purpose: the tab takes its lock at
    once). An editor that keeps clips only in memory must tell it with `protectClips`.
  - An editor with an autosave delay saves at once on `pagehide` and when the page is hidden.
  - An empty required field never blocks autosave: the keyring and scale editors store
    `storableKeyringSet` / `storableScale` (the empty field keeps its last stored text) and say
    «Збережено не все». A new editor does the same and guards leaving while a field is held back.
  - `RecordedClip.interrupted` marks a recording the system cut short. `VoiceRecorder` stores it
    only when the teacher chooses to.
  - Values stored inside `AppSettings` (for example `numberShapes`) are kept by
    `SettingsService.save`, so the general settings form never overwrites them.
- **Long lists:** the home page draws 12 cards at once and the rest in steps (`drawMore` in
  `library.ts`); after Back it draws all of them, so the place in the list is there to return to. A
  picture in a list of cards waits until it is near the screen (`nearScreen`): an object URL for each
  of 262 pictures was the largest cost of the page. Its slot needs a size of its own.
- **Storage failures:** show a save error with `saveErrorMessage(error, fallback)`
  (`core/storage-errors.ts`), never `error.name === 'Error'`. It sees through Dexie's wrapped
  `inner` error and says what to do when the disk is full or the database is closed. A list page
  reads its live query with `liveQuerySignal` (`core/live-query-signal.ts`), which never throws
  and reports a failure after 2.5 s of silence, and shows a message when `failed()` is true.
- **«Works offline» promises** need the app's own files, not only the data: ask `OfflineAppService`.
  Its cache names come from Angular's `ngsw-worker.js`; `npm run test:sw` fails if they change.
- **A page whose code does not load** (`core/page-load-failure.ts`, shown by `<app-update>`): the shell says it
  and offers a retry, first by the router, then by loading the address in full, only on a press and only when
  the server answers. Never reload by yourself. In a child session it shows only when `/kid` itself did not load and
  the screen would stay blank, with the retry and no way out; `/kid/setup` starts the session only once `/kid` is open. It covers routes only: an `import()` or `@defer` inside a page
  needs its own message.
- **A recorder or editor inside a dialog with its own «Зберегти»** must not say «збережено» before
  that button is pressed (`storedMessage` of `app-voice-recorder`).
- **ARASAAC requests** go through `ArasaacClient`, which gives up after 9 s
  (`ArasaacTimeoutError`). Code that needs several pictures drops the rest after the first timeout.
- **Backup import is untrusted input.** Symbol images must be JPEG/PNG/WebP with matching magic
  bytes, colours must be hex and image URLs exact ARASAAC hosts (`core/safe-values.ts`). Test
  images need a real signature: use `core/testing/image-fixtures.ts`.
- **Sharing** (`core/share/board-share.ts`, `features/share/`): one envelope for every kind, with a
  format version per kind: boards 1, stories 2, communication boards 3, scales 4, keyring sets 5,
  saved worksheets 6.
  - A new kind gets the next version, so an older app says «оновіть» instead of failing oddly.
  - Received files and links are untrusted: rebuild every field, never spread the input.
  - Recordings are never shared, and photos only in a file, when the teacher ticks the box.
  - A worksheet shares only what its page shows (`visibleContent` in `core/worksheet.ts`): a new
    setting that another choice hides joins there. `word:` keys travel as words. A picture that does
    not travel is taken out, with its step. `/import` draws the sheets (`worksheet-preview.ts`, in a
    `@defer`, so a received board does not load the worksheets).
  - Child passports have no sharing on purpose: they hold a child's personal details.
- **A search over a list** compares with `searchKey`, `searchTerms` and `hasTerm`
  (`core/text-match.ts`): every typed word must be there, in any order, with any apostrophe or none; a
  number matches only a whole number. Saved and ready stories add ranking (`story-search.ts`). A search that
  names a child stays out of the address (`namesAChild`).
- **A home page search without own boards** links to the ready boards, topics and stories it finds, one line
  for each kind (`app-ready-…-link`). Each loads its data only then, through `readyFinds`
  (`core/ready-finds.ts`): the home page must not download it. Words of parents go into `keywords`. A search
  that may name a child goes along as the state of the link (`ListFilterMemory.state`).
- **The filters of a list** (search, child, kind) stay with the entry of the browser's history through
  `ListFilterMemory` (`core/list-filters.ts`): Back finds the same list, a new visit starts clean. The list
  waits for what its kept filters need (`filterReady`), and then `returnToPlace` (`core/return-to-place.ts`) scrolls back.
  A list with nothing to wait for but its own data (ready boards, card sets, the dictionary) only needs `keptFilters()`.
- **Vocabulary is lazy.** Never statically import `src/app/data/vocabulary-uk.ts` from eager or
  shared code.
  - Built-in datasets use the slim pin index (`vocabulary-pins.ts`, from
    `scripts/build-vocabulary-pins.mjs`), which has no aliases.
  - Search goes through `VocabularyService`.
  - A test fails if the pin index is stale.
- **The picture must show the step**, not a word near it: «закрити кран» is not a closing window.
  Look at the pictogram before you pin it. For one special step add a dictionary entry; change a
  word's own picture only if it is wrong everywhere. `src/app/data/ready-pictures.spec.ts` pins the
  corrected pairs and fails when one item shows the same picture under two captions.

## Build pipeline (`npm run build`)

1. `audio-size.mjs` sums the distinct MP3s for the offline-download UI.
2. `stamp-build.mjs` runs `ng build` itself, injecting the Kyiv build date and commit shown on
   `/about`. It writes no tracked files.
3. `preload-chunks.mjs` adds per-route `modulepreload` hints for the routes in its `ROUTE_ENTRIES`
   (add a new section there, or its first visit loads in steps;
   `/ready/*` stands for any ready item). It follows **static imports only**
   (so lazy chunks stay lazy) and re-hashes `index.html` in `ngsw.json`. If that hash is wrong,
   service-worker updates break; `npm run test:sw` checks it.
4. `public-pages.mjs` writes one HTML file per section, built-in card set and ready story, board, scale
   and topic (`stories.html`, `sets/emotions.html`, `templates/morning.html`, `scales/ready/voice.html`)
   from the app's own data, so their ids are public addresses: never change a live one.
   Each has its own title, description, canonical link and no-JavaScript text. It also writes
   `sitemap.xml`. Without it search engines and link previews see the home page at every address.
   It expects exactly one of each tag in `index.html`, else the build fails.
5. `csp-headers.mjs` adds the sha256 hashes of `index.html`'s inline scripts to `script-src` in
   the built `_headers`, so a new inline script needs no policy edit. An inline event handler
   (`onload=…`) fails the build, because hashes cannot allow it. A new external origin (images,
   fetch, audio) must be added to the policy in `public/_headers`; `npm run test:csp` checks the
   main pages against the built policy.
6. `immutable-headers.mjs` writes Cloudflare `_headers`. Cloudflare allows at most **100 rules**,
   and the build has about 147 hashed files, so only the 94 largest get one. Lazy sections should share one chunk per section, not one chunk
   per page.

Bundle budgets are set in `angular.json`: initial is just under 390 kB, where the warning starts. The database
library (about 110 kB) is not part of it: eager code (`app.config.ts`, `app.ts` and what they
import) must not import `db.ts`, `app-db.ts` or a repository, else `preload-chunks.mjs` fails the
build. Start-up work that needs the database goes into `core/services/start-up-storage.ts`, which
loads by itself. The home page and `/timer` must not import the word index (`vocabulary-pins.ts`, 33 kB
compressed), also not through another section: the same script checks it. A ready item gets its words with
`findPin`, not through `card-sets.data.ts`, which brings all card sets.

## Voice files (read-aloud)

The app plays sound from three sources, in this order: a teacher's own recording, then a
pre-generated MP3, then the device's voice. Ship an MP3 for any fixed text the app speaks: story
pages, sequence captions, preset labels, prompts.

- Files are `public/audio/uk/<sha1(key)[:16]>.mp3`. The key is the `normalizeSpeechText` form of
  the text: NFC, apostrophe variants → `'`, collapsed spaces, trimmed, lower case.
  `manifest.json` maps key → file; it is one line with sorted keys.
- **Generate:**

  ```bash
  GOOGLE_TTS_KEY_FILE=… node scripts/generate-voice.mjs "текст" …
  node scripts/generate-voice.mjs --dry-run "текст"
  ```

  - Voice: Google Cloud TTS `uk-UA-Chirp3-HD-Aoede`.
  - The API key belongs to the owner. Ask them for it (via a secret prompt, never in chat) and keep
    it outside the repo. Never print it, commit it, or put it in CI or the app.
  - The repo script has not yet made a live API call. Its request matches the one that generated
    the existing clips, except the key now goes in a header.

- `scripts/audio-manifest.test.mjs` fails when a built-in sequence caption, story page, keyring
  preset label or word of a ready talk topic has no clip. `TALK_WORDS_WITHOUT_CLIP` there lists the
  known gaps; take a word off it when its clip is made. Extend the test when you add a new kind of
  fixed spoken text.
- When you change a caption, generate the new clip and delete clips that nothing uses any more.

## Testing traps

- The unit-test DOM has no layout: `getBoundingClientRect` returns zeros and
  `document.elementsFromPoint` is missing. Stub them, and guard runtime code with `?.`.
- **Async content above an anchor breaks jump links.** A panel that renders late above `#backup`
  pushed the heading out of view (`e2e/welcome-about.e2e.ts`). Place late-loading panels below
  jump targets, or reserve their height.
- **`locator.evaluateAll` does not wait.** It finds the elements and reads them in two steps, so a
  list that is still rendering gives a mixed answer. Use `await expect.poll(read).toEqual(…)`.
- WebKit test contexts behave like Safari's private windows, which cannot store Blobs. Keep the
  persistent profile from `e2e/fixtures.ts`.
- Firefox applies `:hover` under a resting pointer after a reload: move the mouse away before measuring.
  `page.pdf` works only in Chromium.
- **Semantic conflicts between PRs.** Two PRs can each be green and still break `main` together.
  This happened when the keyrings PR read dictionary aliases just as the lazy-vocabulary PR
  removed them. If anything has merged since a PR branch was last tested, merge `origin/main` into
  the branch and let CI rerun before you merge.
- Some layout and timing e2e tests flake under heavy parallel load. Rerun a single failing spec
  alone before you call it flaky, and check that the same test isn't failing in CI too.

## Working rules (from the owner)

- **Use branches and PRs**, never commit directly to `main`.
  - Squash merge with `gh pr merge N --squash --match-head-commit <sha>`.
  - Delete the branch afterwards.
  - GitHub turns PRs based on other PR branches into a stack, and `gh pr merge` refuses those.
    `PUT /repos/…/pulls/N/merge-async` on the top PR merges the whole stack. Never delete a branch
    before the merge is confirmed: that closes every PR above it.
- **Reviews:** code written by one AI provider is reviewed by a different one before it merges.
  The reviewer may push fixes. Verify the result yourself: read the diff and run the checks.
- **No trademarked product names** anywhere: UI, code, file or branch names, commits, PR titles or
  bodies. For example, the number-plate maths feature is «Числові фігури» at `/number-shapes`,
  never a brand name. Check with `git grep -i <brand>` before merging. A squash merge copies
  branch commit messages, so set `--subject` and `--body` yourself when an old message had the
  name.
- **Commit trailers:** end each message with a `Co-Authored-By:` line for the agent that wrote it.
- **Before demos:** the owner sometimes presents the live site. Freeze risky merges a few hours
  before, and finish with a live smoke check: key pages load at desktop and phone width, with no
  console errors.

## Open questions for the owner

- Final hosting and final name.
- Number shapes: the default colours were sampled from the owner's photo and still need their
  check. Whether the plate shapes or colours are protected designs is a legal question, not a
  technical one.
- No print layout has been checked on a physical printer yet. All checks so far used Chromium PDF
  output.
