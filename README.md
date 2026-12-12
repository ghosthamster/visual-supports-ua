# Візуальні підтримки (Visual Supports UA)

Free, non-commercial web app for building printable visual supports in Ukrainian
(first-then boards, visual schedules, token boards, choice boards). Local-only: data stays in
the browser. See [PLAN.md](PLAN.md) and [docs/spike-arasaac.md](docs/spike-arasaac.md).

```bash
nvm use        # Node 22
npm ci
npm start      # http://localhost:4200
npm run lint && npx ng test --watch=false && npm run build
npx playwright install chromium   # once
npm run e2e    # Playwright smoke + axe a11y + 320px layout; ARASAAC is mocked, runs offline
```

Pictograms: Sergio Palao, ARASAAC (CC BY-NC-SA), Government of Aragon.

## Vocabulary and card sets

- `src/app/data/vocabulary-uk.ts` is the bundled Ukrainian dictionary: **1,327 words and phrases**,
  each with a pinned ARASAAC pictogram, in 17 categories (routine, hygiene, body, food, clothes,
  home, school, play, animals, nature, transport, emotions, requests, people, places, actions,
  rewards). A teacher can review all of it, picture by picture, on the `/vocabulary` page.
- It is a lazy chunk: the home page does not download it. Search over it is a linear scan
  (under 1 ms per query at this size), so no index is needed.
- `src/app/features/card-sets/card-sets.data.ts` defines **28 ready-made card sets** (`/sets`)
  built from dictionary labels, including animals, birds and insects, sea life, nature, body parts,
  professions, instruments, and fruit and vegetables.
- `vocabulary-uk.spec.ts` enforces unique ids and forms, lower-case Ukrainian letters only, and an
  English term on every entry. Run it after editing the dictionary.

## Deployment

The app is hosted on Cloudflare (Workers static assets, free plan):
https://visualhelp.party

- Every push to `main` deploys automatically: the `deploy` job in `.github/workflows/ci.yml`
  runs after the unit and e2e jobs pass, builds the app and runs `wrangler deploy`.
- Config lives in `wrangler.jsonc`. `not_found_handling: single-page-application` serves
  `index.html` for client-side routes such as `/board/<id>/show` and `/import?b=…`.
- Repo secrets: `CLOUDFLARE_API_TOKEN` ("Edit Cloudflare Workers" template) and `CLOUDFLARE_ACCOUNT_ID`.
- Manual deploy: `npm run build && npx wrangler deploy` (Node 22.19+).
