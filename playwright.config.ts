import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env['E2E_APP_URL'],
    locale: 'uk-UA',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // iPads run WebKit: what children and teachers do on them is checked there too. Printing is not
    // (only Chromium makes PDFs).
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
      testMatch:
        /(board-voice|core-flows|delete-picture|kid-home|many-boards|page-load-failure|recording|replace-picture|saved-worksheets|scale-steady-levels|scales|schedule-horizontal|shelter|show-follows-edits|stored-pictures|talk|talk-steady-grid|talk-switch|undo-delete|words-only)\.e2e\.ts$/,
    },
    // Teachers' computers with Firefox: what can differ there. Main flows, storage of pictures and
    // recordings, sharing, focus, the layouts of show mode and the shorter printed sheets.
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
      testMatch:
        /(add-delete|board-voice|core-flows|delete-picture|kid-home|page-load-failure|print-heights|print-sheets|recording|replace-picture|saved-worksheets|scale-steady-levels|scales|schedule-horizontal|share|show-corner|show-follows-edits|show-keys-and-focus|stored-pictures|talk|talk-steady-grid|token-show|words-only)\.e2e\.ts$/,
    },
  ],
  webServer: {
    // Use this run's server even when another checkout is testing at the same time.
    // Without hot replacement: its requests fail when a page is left, and Firefox logs each as an error.
    command: 'npx ng serve --port 0 --no-hmr',
    env: { FORCE_COLOR: '0' },
    wait: { stdout: /Local:\s+(?<e2e_app_url>http:\/\/localhost:\d+\/)/ },
    timeout: 180_000,
  },
});
