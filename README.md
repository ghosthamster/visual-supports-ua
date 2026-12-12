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

## Deployment

The app is hosted on Cloudflare (Workers static assets, free plan):
https://visual-supports-ua.cloudflare-propose666.workers.dev

- Every push to `main` deploys automatically: the `deploy` job in `.github/workflows/ci.yml`
  runs after the unit and e2e jobs pass, builds the app and runs `wrangler deploy`.
- Config lives in `wrangler.jsonc`. `not_found_handling: single-page-application` serves
  `index.html` for client-side routes such as `/board/<id>/show` and `/import?b=…`.
- Repo secrets: `CLOUDFLARE_API_TOKEN` ("Edit Cloudflare Workers" template) and `CLOUDFLARE_ACCOUNT_ID`.
- Manual deploy: `npm run build && npx wrangler deploy` (Node 22.19+).
