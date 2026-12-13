// Run before ng build: writes the build date (and short commit SHA, when known) into
// src/app/build-info.ts so the About page can show which version is installed. It must run
// before `ng build` so the values are part of the hashed bundle the service worker caches.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HEADER = `// Rewritten by \`scripts/stamp-build.mjs\` at the start of \`npm run build\`; do not commit a stamped copy.
// \`null\` means a development build (ng serve / ng test) that was not stamped.
`;

/** Calendar date (YYYY-MM-DD) in Kyiv, so a late-evening build is not stamped with the previous day. */
export function kyivDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Kyiv',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function shortSha(value) {
  const sha = String(value ?? '').trim().toLowerCase();
  return /^[0-9a-f]{7,40}$/.test(sha) ? sha.slice(0, 7) : null;
}

function detectCommit() {
  const fromEnv = shortSha(process.env.CF_PAGES_COMMIT_SHA ?? process.env.GITHUB_SHA);
  if (fromEnv) return fromEnv;
  try {
    return shortSha(execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    return null;
  }
}

export function buildInfoSource(date, commit) {
  return (
    HEADER +
    `export const BUILD_DATE: string | null = ${JSON.stringify(date)}; // ISO date, e.g. '2026-12-14'\n` +
    `export const BUILD_COMMIT: string | null = ${JSON.stringify(commit)}; // short git SHA, when known\n`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('../src/app/build-info.ts', import.meta.url), buildInfoSource(kyivDate(), detectCommit()));
}
