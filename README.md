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
