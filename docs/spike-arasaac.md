# M1 spike: ARASAAC from the browser (2026-12-11)

- **CORS:** OK. `api.arasaac.org` returns `access-control-allow-origin: *`, so no proxy is needed.
- **Ukrainian coverage:** poor. `GET /v1/pictograms/all/uk` returns 13,948 pictograms but only
  **107** have Ukrainian keywords. `/v1/pictograms/uk/search/{term}` returns nothing (404) for
  common words (рука, мити, їсти, туалет, школа).
- **English:** good (`/en/search/hand` gives 48 results).

**Decision:** Ukrainian search is driven by our own bundled dictionary
(`src/app/data/vocabulary-uk.ts`): Ukrainian word or phrase → English ARASAAC search terms and,
for core vocabulary, pinned pictogram ids (consistency: same action, same symbol). Labels shown
to the child always come from the dictionary or the user, never from machine translation.
Search order: dictionary match → the 107 native `uk` keywords → English search via mapped
terms → raw English query.

Image URL: `https://static.arasaac.org/pictograms/{id}/{id}_500.png`; skin and hair variants via
`https://api.arasaac.org/v1/pictograms/{id}?skin=…&hair=…&download=false`.
