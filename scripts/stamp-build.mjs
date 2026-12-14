// Pass the stamp to Angular before it hashes the bundles. No generated source files
// to commit accidentally, and ng serve / ng test always get the development fallback.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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
  const sha = String(value ?? '')
    .trim()
    .toLowerCase();
  return /^[0-9a-f]{7,40}$/.test(sha) ? sha.slice(0, 7) : null;
}

export function detectCommit(env = process.env) {
  const fromEnv = shortSha(env.CF_PAGES_COMMIT_SHA) ?? shortSha(env.GITHUB_SHA);
  if (fromEnv) return fromEnv;
  try {
    return shortSha(
      execFileSync('git', ['rev-parse', 'HEAD'], {
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    );
  } catch {
    return null;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ng = fileURLToPath(import.meta.resolve('@angular/cli/bin/ng.js'));
  execFileSync(
    process.execPath,
    [
      ng,
      'build',
      `--define=__VS_BUILD_DATE__=${JSON.stringify(kyivDate())}`,
      `--define=__VS_BUILD_COMMIT__=${JSON.stringify(detectCommit())}`,
    ],
    { stdio: 'inherit' },
  );
}
