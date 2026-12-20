import { defineConfig, devices } from '@playwright/test';

/**
 * Checks the Content-Security-Policy against the production build, served the way Cloudflare
 * serves it: `wrangler dev` applies the built `_headers` file, which `ng serve` (used by the main
 * e2e suite) does not. Build first (`npm run build`), then run `npm run test:csp`.
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.csp.ts',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env['CSP_APP_URL'],
    locale: 'uk-UA',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Port 0: a free port, so another checkout can run its checks at the same time.
    command: 'npx wrangler dev --port 0 --ip localhost --show-interactive-dev-session=false',
    env: { FORCE_COLOR: '0', WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
    wait: { stdout: /Ready on (?<csp_app_url>http:\/\/localhost:\d+)/ },
    timeout: 120_000,
  },
});
