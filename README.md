# Візуальні підтримки (Visual Supports UA)

Free, non-commercial Angular 22 web app for building printable and on-screen visual supports in
Ukrainian for teachers, assistants, and parents of autistic children. Local-only: data stays in
the browser (IndexedDB), with JSON backup/restore and offline PWA support. See [PLAN.md](PLAN.md)
and [docs/spike-arasaac.md](docs/spike-arasaac.md).

```bash
nvm use        # Node 22
npm ci
npm start      # http://localhost:4200
npm run lint && npx ng test --watch=false && npm run test:scripts && npm run build
npx playwright install chromium   # once
npm run test:sw # Chromium updates between two builds offline; a slow install is not called ready
npm run test:csp # after a build: key pages under the real _headers (wrangler dev), no CSP violations
npm run e2e    # Playwright smoke + axe a11y + 320px layout; ARASAAC is mocked, runs offline
```

Pictograms: Sergio Palao, ARASAAC (CC BY-NC-SA 4.0), Government of Aragon.

## Features

- **Visual boards (`/`, `/templates`):** first-then («Спочатку → Потім»), daily schedules
  («Розклад дня», with check-off and step-by-step «По одному кроку» show modes), 5- or 7-day
  weekly schedules («Тиждень»), token boards («Жетони»), and choice boards («Вибір»). The
  «Готові дошки» gallery (`/templates`) provides **63 ready-made board templates** in 9 groups
  (6 featured on `/`). A search on the home page that finds no own board links to the ready boards,
  communication topics and stories that match. A teacher or parent can record their own voice for a card (not on token
  boards): the child hears it on a tap in show mode, and a schedule's steps also in the game «Що
  спочатку?». When the plan changes («Змінити план» in a card of a schedule or a week), a step can be
  cancelled or replaced: the old one stays in its place, crossed out with «Скасовано», the new one
  stands after it, on the screen and on paper. The list, «Зараз і далі» and «По одному кроку» also say
  «Замість … буде …». One button brings the usual plan back. For a
  pupil who already reads, a schedule, a week or a first-then board can show «Лише слова»: larger words without the
  pictures, which stay on the board. Supports board sharing by file or short link (`/import`), plus A4, A5, A3,
  workbook-strip, and classroom-board print layouts.
- **How to begin (`/start`, «Візуальний розклад: як почати»):** a short guide for adults new to visual
  schedules, with buttons to the ready thing each part speaks of. Prints on one A4 sheet. Linked from
  «Більше», the welcome banner and `/about`.
- **Pages of ready things:** `/templates/<id>`, `/scales/ready/<id>` and `/talk/ready/<id>` show a ready
  board, scale or topic before «Створити свою копію». «Показати дитині» on the page of a board or scale
  opens the show mode at once, without a copy: ticks, tokens and choices work and nothing is stored. A tap
  in the gallery makes a copy; «Переглянути» under it opens the page. They are also what search engines index, like
  the ready stories and card sets.
- **Several boards in one print job:** with two boards or more, «Надрукувати кілька» on the home page
  turns the cards into checkboxes; the ticks stay when the search or the child changes. «До друку»
  opens `/board/print?id=…&id=…`: every board from a new sheet, laid out as on its own print page,
  with the number of sheets. The job has one paper: the boards' own when they agree, else A4
  portrait (A5 sheets keep their size, A3 ones are reduced, landscape ones lie on their side). The
  child's name stands over each preview; «Надрукувати ім’я дитини» (off by default) prints it small
  at the bottom of every sheet, also for one board.
- **Print without ticks:** a board used on the screen prints with its ticks or its choice. «Позначки
  виконаного» on both print pages (on by default, shown only when a sheet has something ticked) prints it
  as new; the board keeps its ticks.
- **Observation sheet («Аркуш спостереження»):** on the print page of a schedule, «Що друкувати» offers
  an A4 sheet for the adult: the steps with their pictures, 5 or 10 days, empty cells to mark by hand
  (сам, з підказкою, з допомогою, не робили) and lines for notes. The app stores no marks.
- **«Мій день» to take home:** «Що друкувати» of a schedule also offers an A4 sheet for a child who
  speaks little: large pictures of the day's steps, each with a box to tick and a short line, a place to
  draw what the child liked and a line for the adult. Marked by hand; the app stores nothing. More than
  10 steps go on to a second sheet. A week board does not offer it.
- **Undo a delete:** a board, story, communication board, scale, keyring set, saved worksheet or child
  passport deleted by mistake comes back with «Повернути …» above the list (on a phone in a bar at the bottom,
  so the teacher stays at the same place): with its pictures, teacher recordings and child-screen tile.
  A picture deleted in «Мої символи» comes back with its star, everywhere it was. The offer lasts until the page is left, another item is
  deleted, «Сховати» is pressed or the data is erased or replaced from a backup; the copy is only in
  that tab's memory.
- **Replace a picture everywhere («Замінити скрізь», `/symbols`):** the teacher picks a new picture or
  photo, sees where the old one is used and confirms once. Boards, stories, communication boards,
  scales, keyring sets, saved worksheets and passports change together; the words, ticks and voice recordings stay. It
  can be undone until the page is left; the old picture stays in the library.
- **Self-regulation scales (`/scales`, «Шкали»):** vertical 3- or 5-level graded scales with
  **13 ready-made templates**, full-screen show mode with read-aloud or teacher voice recordings,
  and A4 poster + cut-out card printing. In show mode all levels are in view at once, also on a
  phone, and stay in place when the child chooses one; what helps at that level shows beside them.
  The pictures of the calming scales (voice, emotions, pain, anxiety and two more) and of
  everything for the shelter come with the app, so they show
  without a network from the first opening.
- **Boards for several children:** where there are child profiles, «Дублювати» on a board or a story
  asks for whom the copy is: one tap on a child makes it, without the old ticks, tokens or choice.
  «Кільком дітям одразу» makes a copy for each ticked child at once.
  Both editors show the child and can change it. The search on the home page takes words in any
  order from the title, the cards and the child's name, and says which card word was found. From ten
  boards on, the list can also be narrowed to one kind of board.
- **Child passport (`/passports`, «Паспорт дитини» / «Про мене»):** a printable profile for
  new adults (communication, likes, dislikes, what calms, signs of distress, important notes),
  each item with an optional pictogram, 2 example templates, a read-aloud view and A4 printing
  with coloured heading bands. Both examples fit on two sheets. Longer profiles can use more.
  Stored in the `passports` table and included in backups (schema 8,
  written only when passports exist).
- **Writing paper (`/paper`, «Папір для письма»):** printable grid (5 / 10 mm or custom), dot,
  ruled, slanted (65°, «коса лінія») and three-line paper as mm-exact SVG for A4/A5 in either
  orientation, with margin line, name/date header and 1–20 copies. Settings are kept in
  `localStorage` (`vs.paper.v1`); nothing is stored in IndexedDB or backups.
- **Reading by syllables (`/syllables`, «Читання по складах»):** type or paste Ukrainian text and
  see it split into syllables (alternating colours, hyphens or arcs, three text sizes, optional
  capitals) in the Andika font. Tapping a syllable says it aloud; a speaker button after each
  multi-syllable word reads the whole word. Prints as text only. Text and display options are kept
  in `localStorage` (`vs.syllables.v1`); nothing is stored in IndexedDB or backups.
- **Number shapes (`/number-shapes`, «Числові фігури»):** maths with coloured number plates
  (1–10, with holes) and comparison-sign pieces (crocodile «більше/менше», «дорівнює»). Six task
  types: name the number, find the shape, addition, subtraction, comparison and number bonds. The
  generator is seeded and never asks for more pieces than the teacher owns, either per task or
  across the whole sheet. Tasks print as A4 worksheets with an answer key, or play online one at a
  time, with every answer to choose from or only 2–4 near ones. Real-size cut-out sheets (colour or
  outline) print the set. Colours, counts and square size are set in «Набір числових фігур»
  (`/settings`), stored in `AppSettings.numberShapes` and included in backups.
- **Shelter pack (`/shelter`, «Укриття»):** the teacher's own copies of the shelter supports in
  one place, for the seconds of an air-raid alert. «Створити набір» makes a schedule («Укриття під
  час тривоги»), a communication board («Укриття»), a feelings scale («Як я почуваюся», with steps
  that work in a shelter) and the stories «Коли звучить тривога» and «Ми в укритті»; any slot can
  instead point at something the teacher already has («Вибрати наявну…»). The hub has one big
  tile per item that opens its full-screen view, and «Змінити», «Друк» and «Вибрати іншу…» below
  them. «Надрукувати весь набір» (`/shelter/print`) prints the ticked parts as one A4 job: the
  schedule, the board, the scale poster and both stories. One «Укриття» tile on the child screen
  (`/kid?group=shelter`) opens the whole pack without the adult controls. The pack is only pointers
  (`AppSettings.shelterPack`: ids, no backup schema bump; a restore keeps it, and an invalid one is dropped on import). The hub also stores what the
  pack needs to work offline: it fetches the images the starter records lack and the few voice
  clips needed by the pack's texts. It keeps these MP3 blobs in IndexedDB (`voiceClips`), so they
  remain playable across app updates. Teacher recordings take priority, and the downloaded MP3s
  are excluded from backups and cleared by «Видалити всі дані». The hub says «Готово до роботи без інтернету» only
  when the service worker has stored the app itself too (`OfflineAppService`); until then it says
  what is still being stored, or that this browser cannot store it. It asks the browser to keep the
  data, can add its tiles to the child screen, shows as a compact card
  on the home page once there is a pack, and is a web-app shortcut.
- **Keyring cards (`/keyrings`, «Картки на брелок»):** small picture cards (S/M/L) to carry on
  a ring or lanyard, with 3 ready-made sets (requests, emotions and more), an editor, a full-screen
  show view and A4 printing as single-sided, duplex or fold cards with a punch-hole corner.
  The editor says beside a card when its label is too long for the card size.
  Stored in the `keyringSets` table (Dexie v7) and included in backups (schema 9, written only
  when keyring sets exist; schema 8 when only passports exist).
- **Communication boards (`/talk`, «Дошки спілкування»):** symbol grids with **25 ready-made
  topics** («Базові слова» first, «Почніть звідси»), sentence building, Ukrainian read-aloud, teacher voice recordings, and A4 printing.
  In the child's view the words never change place while a sentence grows, and an erased sentence
  can be brought back («Повернути») until the next word.
  With two or more boards, «Інші дошки» in the corner of the child's view leads to the others and
  the sentence goes along: «я хочу» on one board, «яблуко» on the next. On the child screen only the
  boards chosen for it are offered. A board without «Складати речення» shows its single words as
  always; the sentence waits and is there again on the next board that builds sentences.
- **Social stories (`/stories`, «Соціальні історії»):** step-by-step illustrated stories with
  **56 ready-made templates**, editor, reader with a «Прочитати сторінку» read-aloud button (optional
  auto-read), and A4 printing. A tap on a ready story opens its page (`/stories/ready/<id>`), which is
  also what search engines index: «Читати» there opens the same reader without a copy and stores
  nothing. «Створити копію», in the list and on that page, makes an own copy to edit. One search on the page covers the teacher's own stories and the
  ready ones (title, key words and text, in any word form and with any apostrophe), and the ready
  ones have **8 categories**. The search and the category are kept in the address
  (`/stories?q=…&category=…`), so they survive a preview. A board search that finds nothing, on the
  home page or in the gallery, links to the ready stories that match.
- **Picture games (`/games`, «Ігри»):** **5 calm tablet games** — «Знайди пару», «Що зайве?»,
  «Розклади по групах», «Покажи…», and «Що спочатку?» — using **16 curated game topics**, card
  sets, dictionary categories, custom picks, or the built-in sequences.
  «Що спочатку?» also plays the teacher's own schedules (3–8 filled steps, with their photos and
  captions): the settings store only board ids, so a schedule that was deleted or no longer fits is
  skipped.
  **Right and wrong are shown, not only said:** the tapped card, bin or place stays marked until the
  next tap — a green ✓ when right, a soft amber ↻ with a dashed edge for «try again» (never red) —
  with small star sparkles when motion is allowed (the marks never depend on motion), and short
  synthesised cues (no audio files): a bright two-note rise, a gentle same-pitch «boop-boop» and a
  calm arpeggio at the end of a round. The same marks and sounds are in the «Числові фігури» play
  mode. The sound switch is on by default and saves one preference on the device for every game.
- **Printable worksheets (`/activities`, «Завдання»):** **9 worksheet types** — «Знайди пару»,
  «Лото», «Сортування», «Знайди такий самий», «З’єднай лінією», «Розмальовка», «Пиши по пунктиру»,
  «Послідовність» (with **17 built-in 3–6 step sequences** and a custom sequence builder) and «Моя
  робота»: a work system for 2–5 familiar tasks a pupil does alone. It prints a strip that ends in
  «Потім», its cut-out cards, the same signs for the trays, a «Готово» label and a note for the adult.
  «Сортування» fills its columns and cards from 2–3 ready topics, or takes the teacher's own. A
  sheet waits for its pictures and names any that did not load. «Пиши по пунктиру» draws one dashed
  line along each pen stroke (`stroke-letters.ts`), with capitals of about 15 mm and never below 9.
  Each type keeps its own pictures, title and settings on the device; an empty one can take the
  pictures of another. «Очистити», a set of cards over the own pictures and «Редагувати як власну» over
  the own steps can be taken back («Повернути»).
  «Зберегти завдання» keeps the worksheet under its title in «Мої завдання», at its own address
  (`/activities/<id>`). An opened one stores its changes by itself; the list copies and deletes them.
  They are in backups (schema 13, or 15 with a «Моя робота»; table `worksheets`,
  Dexie v9). «Поділитися» sends one by link or file (share format 6): own steps and pictures too, photos
  only in a file and only when asked. The receiver sees the sheets before saving. They cannot be given
  to a child's profile.
- **Card sets (`/sets`, «Набори карток»):** **63 ready-made printable card sets** with S/M/L
  sizes, borders coloured by word type (Fitzgerald key), and cut/key-ring guides. Words added to a
  set or switched off in it are remembered on the device; «Повернути початковий набір» resets it.
  «Хто сьогодні в класі» (`/sets/who-is-here`) prints a field with the places «У школі» and «Не в школі»
  and blank cards for 4–12 children, for the morning circle: photos and names go on the paper only.
  «Перевір розклад» (`/sets/check-schedule`) prints transition cards: 8 small ones to hand to a pupil and a
  large one with the same picture for the pocket at the schedule; the picture can be the child's own sign.
  For a classroom: «Правила класу», «Прохання на уроці» (desk cards), «Предмети НУШ: 1–4 класи» and «Підписи для
  полиць і зон класу».
- **Classroom & child tools:** visual timer (`/timer`, goes on after a reload; its second mode «Відлік без хвилин» is a 5-4-3-2-1 or 3-2-1
  countdown for when nobody can promise minutes: the adult holds a button to take each square away, then what comes
  next is shown large; also as strips on A4 paper; its third choice «Скільки днів до…» is a printed sheet for a child who
  waits for an event or worries about it: 3–14 boxes to cross off, one each evening, and a large picture of the
  event, nothing is stored), child-facing home screen (`/kid`,
  «Дитячий екран», where a finished item leads back to the tiles) with guarded exit that the installed app reopens after a relaunch (its tiles go
  into backups, schema 10; a child with a profile may have tiles of their own instead of the common ones,
  schema 14; an empty setup page offers games, the timer and ready boards and stories
  to begin with), custom symbols and photos (`/symbols`), 4 colour themes +
  auto (`/themes`), and voice, profile, and backup settings (`/settings`). Merging a backup from another
  device compares when the content was last edited (a ticked step is not an edit), lists the items that
  differ and asks once: keep the newer ones, mine, or both. The settings say when the last copy was saved, and
  the home page calmly reminds of one when there is work to lose («Нагадати пізніше» puts it off for two weeks).

## Voice files and read-aloud

Read-aloud uses **teacher recording → pre-generated voice file → device Web Speech** in priority
order, with automatic Ukrainian voice ranking and voice/speed settings in `/settings`:

- **Pre-generated audio (`public/audio/uk/`):** **4,006 MP3 files** (content-hashed filenames,
  served with immutable caching) covering all but 12 of the **3,428 dictionary words**, plus
  built-in story pages, scale template phrases, sequence captions, keyring preset labels, and the
  «Покажи, де» and «Покажи» game prompts. `scripts/audio-manifest.test.mjs` also requires a clip for every text
  the shelter pack speaks.
- **Manifest (`public/audio/manifest.json`):** maps normalised lower-case Ukrainian text to its
  MP3 filename. Production playback loads it from a lazy app chunk available offline. The
  Settings dictionary download still uses the manifest endpoint.
- **Offline caching:** `ngsw-config.json` has a lazy `audio` asset group, so a clip is stored the
  first time it is played online. The words of a communication board are fetched as soon as it is
  opened or saved with a network (`VoicePrefetch`: two at a time, each file once, nothing for a
  recorded word, a silent board or a device that saves data), so the child's first tap is not slow or silent. Settings →
  «Голос без інтернету» can fetch all of them on request (`VoiceDownloadService`: plain `fetch`
  through the service worker, 4 at a time, stoppable, failed files can be retried). Stop aborts the page's fetches. The worker can finish requests it has
  already started. A localStorage marker holds the count and hash of the distinct filenames.
  Settings verifies the cached URLs before restoring that marker because an app update can copy
  the old cache while a download is in progress. No clips are downloaded just by opening Settings.
- **Download size:** `npm run build` sums the distinct MP3s into `public/audio/size.json` before
  Angular hashes the assets. If that generated file is unavailable, Settings estimates 6.4 KB
  per clip.
- **Generation:** `scripts/generate-voice.mjs` creates missing clips with Google Cloud
  Text-to-Speech, voice `uk-UA-Chirp3-HD-Aoede`, and updates the manifest. The API key is read
  from a local file (`GOOGLE_TTS_KEY_FILE`). No API keys or credentials live in the repo.
- **Guard test:** `scripts/audio-manifest.test.mjs` (`npm run test:scripts`) verifies that every
  built-in sequence caption is in the manifest and every manifest entry points to an existing file
  in `public/audio/uk/`.
- **Teacher recordings:** recorded in the board card, talk-board cell, scale-level and social-story page
  editors, stored locally in IndexedDB, included in backups (within size limits; schema 11 when a
  board card has one), and never sent with anything shared.

## Vocabulary and card sets

- `src/app/data/vocabulary-uk.ts` is the bundled Ukrainian dictionary: **3,429 words and phrases**,
  each with a pinned ARASAAC pictogram, in 23 categories (routine, hygiene, body, food, clothes,
  home, school, play, animals, nature, transport, emotions, requests, people, places, actions,
  rewards, descriptors, time, sport, music, holidays, toys). A teacher can review all of it,
  picture by picture, on the `/vocabulary` page.
- It is a lazy chunk: the home page does not download it. Search over it is a linear scan
  (about 1 ms per query at this size), so no index is needed.
- `src/app/features/card-sets/card-sets.data.ts` defines **63 ready-made card sets** (`/sets`)
  built from dictionary labels, including animals, birds and insects, sea life, nature, body parts,
  professions, instruments, fruit and vegetables, opposites, time and calendar, sport, toys, and
  household chores, plus favourite activities for choice and token boards, sensory breaks, the
  kitchen and cooking, cleaning, the bathroom, school supplies, shapes and patterns, positions
  and quantities, soups and snacks, drinks, doctors and health, family, phrases, body feelings,
  PE moves, birthdays, and the people and places in a school. A set may give its cards `captions`
  that differ from the words («Книги» with the picture of «книжкова полиця»); such a set is only for
  printing, not a source for games and worksheets, and needs no voice files. Every label in a set needs a pinned
  pictogram, and every set without captions must fit the tracing worksheet's row width (`worksheets.spec.ts`).
- `vocabulary-uk.spec.ts` enforces unique ids and forms, lower-case Ukrainian letters only, and an
  English term on every entry. Run it after editing the dictionary.
- The 2,093 round 3–6 words (1,335 hand-curated ones plus these make the 3,428 total) live in `src/app/data/vocabulary-uk-round3.ts`, a generated file
  (the hand-curated entries stay in `vocabulary-uk.ts`; one array literal of 2,000+ entries is too
  big for the TypeScript compiler). To add or replace a reviewed batch:
  `node scripts/add-vocabulary.mjs words.json`. It checks that every word, alias and pictogram id is
  unique, categories are valid and text is lower-case Ukrainian, lists all conflicts and writes
  nothing if there are any (`--dry-run` only checks), and otherwise rewrites the whole file, so
  re-running with a corrected JSON replaces the previous batch and running the same JSON twice
  changes nothing. Afterwards run `node scripts/build-vocabulary-pins.mjs`: it regenerates the slim
  index (`vocabulary-pins.generated.ts`, label + pictogram + category) that card sets, stories,
  games and scales import. The full dictionary (aliases and English terms, about 490 kB) loads
  on demand for search and for saving keywords with scale and passport templates. The service worker
  precaches it for offline use. `npm run test:scripts` fails while the generated files are stale.

## Deployment

The app is hosted on Cloudflare (Workers static assets, free plan):
https://visualhelp.party

- Every push to `main` deploys automatically: the `deploy` job in `.github/workflows/ci.yml`
  runs after the unit, PWA and e2e jobs pass, builds the app and runs `wrangler deploy`.
- Config lives in `wrangler.jsonc`. `not_found_handling: single-page-application` serves
  `index.html` for client-side routes such as `/board/<id>/show` and `/import`.
- `/import` reads a shared board, social story, communication board, scale, set of keyring cards or saved worksheet from the fragment (`#b=…`, never sent to the server) or the query
  (`?b=…`). New links still use the query so that copies of the app installed before fragment
  reading can open them; once this release has reached installed devices, switch
  `buildImportUrl` to the fragment so boards stay out of server and CDN logs.
- Security headers live in `public/_headers` under `/*`: a Content-Security-Policy, HSTS (one year,
  no subdomains), `Cross-Origin-Opener-Policy: same-origin` and the usual nosniff/referrer/frame
  headers. `scripts/csp-headers.mjs` adds the sha256 hashes of the built `index.html` inline
  scripts to `script-src` during `npm run build`, and fails the build if it cannot.
  `npm run test:csp` (also in CI) serves the build with `wrangler dev`, which applies `_headers`,
  and fails on any CSP violation across the main pages. To roll the policy back, remove the
  CSP header, the `csp-headers.mjs` build step and the CI invocation of `test:csp` together.
- Repo secrets: `CLOUDFLARE_API_TOKEN` ("Edit Cloudflare Workers" template) and `CLOUDFLARE_ACCOUNT_ID`.
- Manual deploy: `npm run build && npx wrangler deploy` (Node 22.19+).

## License

The original source code is available under the [MIT License](LICENSE).
Media assets and third-party materials are outside its scope. The
[pictograms](public/pictograms/LICENSE.txt) are licensed under CC BY-NC-SA 4.0.
The MIT license alone does not authorize commercial use of the bundled pictograms.
