import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const FILES = Array.from({ length: 12 }, (_, i) => `v${i}.mp3`);
const MARKER_KEY = 'vs-ua-voice-offline';
const SIZE_LABEL = 'Завантажити всі голосові файли (≈1 МБ)';

/** Serves a manifest of FILES and answers each voice file after a short delay. */
async function mockVoices(
  page: Page,
  options: { delay?: number; respond?: (file: string, attempt: number) => number } = {},
) {
  const { delay = 40, respond = () => 200 } = options;
  const requests: string[] = [];
  const attempts = new Map<string, number>();
  const stats = { inFlight: 0, peak: 0 };
  await page.route('**/audio/size.json', (route) =>
    route.fulfill({ json: { count: FILES.length, bytes: 120000 } }),
  );
  await page.route('**/audio/manifest.json', (route) =>
    route.fulfill({ json: Object.fromEntries(FILES.map((f, i) => [`слово ${i}`, f])) }),
  );
  await page.route('**/audio/uk/*.mp3', async (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop()!;
    requests.push(file);
    const attempt = (attempts.get(file) ?? 0) + 1;
    attempts.set(file, attempt);
    stats.inFlight++;
    stats.peak = Math.max(stats.peak, stats.inFlight);
    await new Promise((resolve) => setTimeout(resolve, delay));
    stats.inFlight--;
    const status = respond(file, attempt);
    await route.fulfill(
      status === 200
        ? { body: Buffer.alloc(300, 1), contentType: 'audio/mpeg' }
        : { status, body: 'nope' },
    );
  });
  return { requests, stats };
}

/** In dev there is no service worker: pretend one controls the page, as it does when installed. */
async function pretendControlled(page: Page) {
  await page.addInitScript(
    (files) => {
      Object.defineProperty(navigator.serviceWorker, 'controller', { get: () => ({}) });
      const original = window.fetch;
      window.fetch = async (...args) => {
        const response = await original(...args);
        if (response.ok && files.some((file) => response.url.endsWith('/' + file))) {
          const cache = await caches.open('test-audio');
          await cache.put(response.url, response.clone());
        }
        return response;
      };
    },
    ['manifest.json', ...FILES],
  );
}

async function axeBlocking(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual(
    [],
  );
}

const section = (page: Page) => page.getByRole('region', { name: 'Голос без інтернету' });

test('without a service worker the download is off and says why', async ({ page }) => {
  const { requests } = await mockVoices(page);
  await page.goto('/settings');
  const panel = section(page);
  await expect(panel.getByRole('heading', { name: 'Голос без інтернету' })).toBeVisible();
  await expect(panel).toContainText('після того, як ви закриєте й знову відкриєте застосунок');
  const button = panel.getByRole('button', { name: SIZE_LABEL });
  await expect(button).toBeDisabled();
  await axeBlocking(page);
  // Nothing was downloaded by opening the page.
  expect(requests).toEqual([]);
});

test('downloads every file, four at a time, shows progress and remembers it', async ({ page }) => {
  await pretendControlled(page);
  const { requests, stats } = await mockVoices(page);
  await page.goto('/settings');
  const panel = section(page);
  const button = panel.getByRole('button', { name: SIZE_LABEL });
  await expect(button).toBeEnabled();
  expect(requests).toEqual([]);

  await button.click();
  const stop = panel.getByRole('button', { name: 'Зупинити' });
  await expect(stop).toBeFocused();
  await expect(
    panel.getByRole('progressbar', { name: 'Збережено голосових файлів' }),
  ).toBeVisible();
  await expect(panel.getByRole('status')).toContainText('Завантажуємо');
  await axeBlocking(page);

  await expect(panel.getByRole('status')).toContainText('Усі голосові файли збережено');
  await expect(panel.getByRole('button', { name: 'Перевірити ще раз' })).toBeFocused();
  expect([...requests].sort()).toEqual([...FILES].sort());
  expect(stats.peak).toBeLessThanOrEqual(4);
  expect(stats.peak).toBeGreaterThan(1);
  await axeBlocking(page);

  const marker = await page.evaluate((key) => localStorage.getItem(key), MARKER_KEY);
  expect(JSON.parse(marker!).count).toBe(FILES.length);

  // A later visit still knows, and downloads nothing.
  requests.length = 0;
  await page.reload();
  await expect(panel.getByRole('status')).toHaveText('Усі голосові файли збережено.');
  expect(requests).toEqual([]);
});

test('leaving Settings and coming back keeps a single download running', async ({ page }) => {
  await pretendControlled(page);
  const { requests } = await mockVoices(page, { delay: 600 });
  await page.goto('/settings');
  const panel = section(page);
  await panel.getByRole('button', { name: SIZE_LABEL }).click();
  await expect(panel.getByRole('button', { name: 'Зупинити' })).toBeVisible();
  await page.locator('a.brand').click();
  await expect(panel).toHaveCount(0);
  await page.goBack();
  await expect(panel.getByRole('status')).toContainText('Усі голосові файли збережено');
  expect([...requests].sort()).toEqual([...FILES].sort());
});

test('a failed file does not stop the rest; retry fetches only the failed one', async ({
  page,
}) => {
  await pretendControlled(page);
  const { requests } = await mockVoices(page, {
    respond: (file, attempt) => (file === 'v3.mp3' && attempt === 1 ? 500 : 200),
  });
  await page.goto('/settings');
  const panel = section(page);
  await panel.getByRole('button', { name: SIZE_LABEL }).click();
  await expect(panel.getByRole('status')).toContainText(
    'Збережено 11 з 12. Не вдалося завантажити: 1.',
  );
  expect(new Set(requests).size).toBe(12);
  await axeBlocking(page);

  requests.length = 0;
  const retry = panel.getByRole('button', { name: 'Спробувати ще раз' });
  await expect(retry).toBeFocused();
  await retry.click();
  await expect(panel.getByRole('status')).toContainText('Усі голосові файли збережено');
  expect(requests).toEqual(['v3.mp3']);
});

test('the stop button stops the download and it can be continued', async ({ page }) => {
  await pretendControlled(page);
  const { requests } = await mockVoices(page, { delay: 300 });
  await page.goto('/settings');
  const panel = section(page);
  await panel.getByRole('button', { name: SIZE_LABEL }).click();
  await panel.getByRole('button', { name: 'Зупинити' }).click();
  await expect(panel.getByRole('status')).toContainText('Завантаження зупинено');
  await expect(panel.getByRole('button', { name: 'Продовжити завантаження' })).toBeFocused();
  const stoppedAt = requests.length;
  expect(stoppedAt).toBeLessThan(FILES.length);
  await page.waitForTimeout(800);
  expect(requests).toHaveLength(stoppedAt);

  await panel.getByRole('button', { name: 'Продовжити завантаження' }).click();
  await expect(panel.getByRole('status')).toContainText('Усі голосові файли збережено');
});

test('save-data mode shows a warning but does not block', async ({ page }) => {
  await pretendControlled(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', {
      value: Object.assign(new EventTarget(), { saveData: true }),
    });
  });
  await mockVoices(page);
  await page.goto('/settings');
  const panel = section(page);
  await expect(panel).toContainText('Увімкнено економію трафіку');
  await expect(panel.getByRole('button', { name: SIZE_LABEL })).toBeEnabled();
  await axeBlocking(page);
});
