// Content-Security-Policy check against the production build with the built `_headers` applied
// (see playwright.csp.config.ts). Every test fails on any CSP violation, reported either as a
// `securitypolicyviolation` event or as a console message.
import { expect, test as base, type Page } from '@playwright/test';
import { COLOUR_PNG, mockArasaac } from './fixtures';

const test = base.extend<{ violations: string[] }>({
  violations: [
    async ({ page }, use) => {
      const found: string[] = [];
      await page.exposeFunction('reportCspViolation', (text: string) => found.push(text));
      // Init scripts run before the page's own scripts and are not subject to its policy.
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) =>
          Reflect.get(
            window,
            'reportCspViolation',
          )(
            `${event.effectiveDirective} blocked ${event.blockedURI || 'inline'} at ${location.pathname}`,
          ),
        );
      });
      page.on('console', (message) => {
        if (/Content.Security.Policy/i.test(message.text())) found.push(message.text());
      });
      await mockArasaac(page);
      await use(found);
      expect(found, 'CSP violations').toEqual([]);
    },
    { auto: true },
  ],
});

/** A «Спочатку → Потім» board with one searched pictogram; returns its id. */
async function boardWithCard(page: Page): Promise<string> {
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await page.getByRole('button', { name: /^Картка 1\b/ }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox', { name: 'Що шукати' }).fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  return /\/board\/([^/]+)\/edit$/.exec(page.url())![1];
}

test('the policy is served with the inline-script hashes and the page still styles itself', async ({
  page,
}) => {
  const response = await page.goto('/');
  const policy = (await response!.headerValue('content-security-policy')) ?? '';
  expect(policy).toContain("default-src 'self'");
  expect(policy).toMatch(/script-src 'self'( 'sha256-[A-Za-z0-9+/=]+'){3}; /);
  expect(policy).not.toContain('unsafe-eval');
  expect(await response!.headerValue('strict-transport-security')).toBe('max-age=31536000');
  expect(await response!.headerValue('cross-origin-opener-policy')).toBe('same-origin');
  await expect(page.getByRole('heading', { name: 'Готові шаблони' })).toBeVisible();
  // The inline scripts ran: the theme is set, and the stylesheet was switched from print to all.
  await expect(page.locator('html')).toHaveAttribute('data-theme', /^(day|night)$/);
  await expect(page.locator('link[rel="stylesheet"][href^="styles-"]').first()).toHaveAttribute(
    'media',
    'all',
  );
});

for (const [path, heading] of [
  ['/templates', 'Готові дошки'],
  ['/talk', 'Дошки спілкування'],
  ['/stories', 'Соціальні історії'],
  ['/scales', 'Шкали'],
  ['/shelter', 'Укриття'],
  ['/games', 'Ігри'],
  ['/activities', 'Завдання'],
  ['/sets', 'Набори карток'],
  ['/sets/who-is-here', 'Хто сьогодні в класі'],
  ['/sets/check-schedule', 'Перевір розклад'],
  ['/keyrings', 'Картки на брелок'],
  ['/passports', 'Паспорт дитини'],
  ['/number-shapes', 'Числові фігури'],
  ['/timer', 'Таймер'],
  ['/symbols', 'Мої символи'],
  ['/vocabulary', 'Словник'],
  ['/kid/setup', 'Дитячий екран'],
  ['/about', 'Про проєкт'],
] as const) {
  test(`${path} loads`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toContainText(heading);
    await page.waitForLoadState('networkidle');
  });
}

test('board: search, edit, show, print and share by link', async ({ page }) => {
  const id = await boardWithCard(page);
  await expect(page.getByRole('img', { name: 'пити' }).first()).toBeVisible();
  await page.goto(`/board/${id}/show`);
  await expect(page.locator('img').first()).toBeVisible();
  await page.goto(`/board/${id}/print`);
  await expect(page.locator('img').first()).toBeVisible();

  await page.goto(`/board/${id}/edit`);
  await page.getByRole('button', { name: 'Поділитися' }).click();
  const link = await page
    .getByRole('dialog', { name: 'Поділитися дошкою' })
    .getByLabel('Посилання на дошку')
    .inputValue();
  // Open it as a fragment link, the form links will switch to once every copy can read it.
  const board = new URL(link).searchParams.get('b');
  expect(board).toMatch(/^z/);
  await page.goto(`/import#b=${board}`);
  await expect(page.getByRole('button', { name: 'Зберегти собі' })).toBeVisible();
});

test('talk board: show mode plays a voice file', async ({ page }) => {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const source = this.src;
      return play.call(this).then(() => {
        if (source.startsWith('blob:')) document.documentElement.dataset['voicePlayed'] = 'true';
      });
    };
  });
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Базові слова' }).click();
  await expect(page.getByLabel('Назва дошки')).toBeVisible();
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  const show = page.getByRole('dialog', { name: /Режим показу/ });
  // On a cold install the worker's prefetch can outlast the first-tap wait. Retry the
  // interaction while the lazy manifest becomes available, then check actual playback.
  const tile = show.getByRole('button', { name: 'я', exact: true });
  await expect(async () => {
    await tile.click();
    await expect(page.locator('html')).toHaveAttribute('data-voice-played', 'true', {
      timeout: 2_000,
    });
  }).toPass({ timeout: 12_000 });
});

test('story: template, reader and print', async ({ page }) => {
  await page.goto('/stories');
  await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
  await page.waitForURL(/\/stories\/[^/]+\/edit$/);
  await page.getByRole('link', { name: 'Читати' }).click();
  await page.waitForURL(/\/stories\/[^/]+\/read$/);
  await expect(page.getByRole('dialog').locator('img').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForURL(/\/stories\/[^/]+\/edit$/);
});

test('activities: colouring page loads the outline pictures', async ({ page }) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Розмальовка', exact: true }).click();
  await expect(page.locator('.print-sheet').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
});

test('games: a game starts', async ({ page }) => {
  await page.goto('/games');
  await page.getByRole('button', { name: 'Що спочатку?', exact: true }).click();
  await page.getByRole('button', { name: 'Почати гру' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.waitForLoadState('networkidle');
});

test('symbols: a photo is previewed and saved', async ({ page }) => {
  await page.goto('/symbols');
  await page.getByRole('button', { name: 'Додати символ' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('tab', { name: 'Мої фото' }).click();
  await picker.getByLabel('Файл із фото').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: COLOUR_PNG,
  });
  await picker.getByLabel('Підпис під символом').fill('фото');
  await picker.getByRole('button', { name: 'Зберегти і додати' }).click();
  await expect(picker).toBeHidden();
  const saved = page.getByRole('list', { name: 'Збережені символи' });
  await expect(saved).toContainText('фото');
  await expect(saved.locator('img').first()).toBeVisible();
});

test('settings: a backup downloads', async ({ page }) => {
  await boardWithCard(page);
  await page.goto('/settings');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Зберегти резервну копію' }).click(),
  ]);
  expect(await download.path()).toBeTruthy();
});

test('kid screen: setup opens', async ({ page }) => {
  await page.goto('/kid/setup');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
});

test('offline: the service worker serves the app under the same policy', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Готові шаблони' })).toBeVisible();
  // The worker registers once the app is stable (at most 30 s) and then caches the app.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
    timeout: 30_000,
  });
  // A controlled reload: the worker answers with the cached page and its cached headers.
  const cached = await page.reload();
  expect(cached!.fromServiceWorker()).toBe(true);
  expect(await cached!.headerValue('content-security-policy')).toContain(
    "script-src 'self' 'sha256-",
  );
  await expect(page.getByRole('heading', { name: 'Готові шаблони' })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Готові шаблони' })).toBeVisible();
  await expect(page.locator('link[rel="stylesheet"][href^="styles-"]').first()).toHaveAttribute(
    'media',
    'all',
  );
  await context.setOffline(false);
});

// «Готово» needs a voice file (or a recording) for every spoken text; every text of the pack has
// one (scripts/audio-manifest.test.mjs), so a prepared pack must say exactly this.
const READY = /^\s*Готово до роботи без інтернету\s*$/;

test('shelter pack: prepared online, it opens and shows its items offline', async ({
  page,
  context,
}) => {
  test.setTimeout(150_000);
  await page.goto('/shelter');
  await expect(page.getByRole('heading', { level: 1, name: 'Укриття' })).toBeVisible();
  // The worker registers once the app is stable (at most 30 s) and then caches the app.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Створити набір' }).click();
  // The new worker is still caching the whole app, so the lazy chunks of the pack wait their turn.
  await expect(page.getByRole('link', { name: /^Шкала Як я почуваюся/ })).toBeVisible({
    timeout: 30_000,
  });
  // Both pictures and clips are in IndexedDB.
  await expect(page.getByTestId('readiness')).toHaveText(READY, {
    timeout: 60_000,
  });

  // Discard the lazy audio cache (including its manifest) while keeping the app shell.
  await page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name.endsWith(':assets:audio:cache'));
    for (const name of names) {
      const cache = await caches.open(name);
      await Promise.all((await cache.keys()).map((entry) => cache.delete(entry)));
    }
  });
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.src.startsWith('blob:')) {
        this.addEventListener('timeupdate', () => {
          if (this.currentTime > 0) document.documentElement.dataset['heardClip'] = 'true';
        });
      }
      return play.call(this);
    };
  });

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('link', { name: /^Шкала Як я почуваюся/ })).toBeVisible();
  await expect(page.getByTestId('readiness')).toHaveText(READY, {
    timeout: 30_000,
  });
  for (const [name, url] of [
    [/^Розклад /, /\/board\/[^/]+\/show\?from=shelter$/],
    [/^Дошка спілкування /, /\/talk\/[^/]+\/show\?from=shelter$/],
    [/^Шкала /, /\/scales\/[^/]+\/show\?from=shelter$/],
    [/^Історія 1 /, /\/stories\/[^/]+\/read\?from=shelter$/],
  ] as const) {
    await page.getByRole('link', { name }).click();
    await page.waitForURL(url);
    await expect(page.getByRole('dialog').first()).toBeVisible();
    // The pictures come from the database, not the network (which is off).
    await expect(page.getByRole('dialog').locator('img').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/shelter$/);
  }
  const audioRequests: string[] = [];
  page.on('request', (request) => {
    if (/\/audio\/uk\/.+\.mp3$/.test(request.url())) audioRequests.push(request.url());
  });
  await page.getByRole('link', { name: /^Дошка спілкування / }).click();
  await page.waitForURL(/\/talk\/[^/]+\/show\?from=shelter$/);
  await page.getByRole('dialog').getByRole('button', { name: 'допоможи', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-heard-clip', 'true');
  expect(audioRequests).toEqual([]);
  await context.setOffline(false);
});

base('the policy is enforced: an injected inline script does not run', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Готові шаблони' })).toBeVisible();
  const outcome = await page.evaluate(
    () =>
      new Promise<{ ran: boolean; directive: string }>((resolve) => {
        document.addEventListener('securitypolicyviolation', (event) =>
          resolve({ ran: !!Reflect.get(window, 'cspProbe'), directive: event.effectiveDirective }),
        );
        const script = document.createElement('script');
        script.textContent = 'window.cspProbe = true';
        document.body.append(script);
      }),
  );
  expect(outcome).toEqual({ ran: false, directive: 'script-src-elem' });
});

test('public pages are served with their own title, and the app starts on them', async ({
  page,
  request,
}) => {
  for (const [path, title] of [
    ['/stories', 'Соціальні історії для дітей з аутизмом'],
    ['/sets', 'Картки для друку з піктограмами українською'],
    ['/start', 'Візуальний розклад: як почати'],
    ['/templates/wash-hands', 'Алгоритм миття рук у картинках'],
    ['/scales/ready/emotions', 'Шкала для дітей «Термометр емоцій»'],
    ['/talk/ready/canteen', 'Дошка спілкування «Їдальня»'],
    ['/sets/emotions', 'Картки «Емоції» для друку'],
    ['/stories/ready/haircut', 'Соціальна історія «Я йду до перукаря»'],
  ]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    expect(html).toContain(`<title>${title} — Візуальні підтримки</title>`);
    expect(html).toContain(`<link rel="canonical" href="https://visualhelp.party${path}">`);
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await expect(page).toHaveTitle(`${title} — Візуальні підтримки`);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
      'href',
      `https://visualhelp.party${path}`,
    );
  }
  // Private addresses still get the app itself.
  const board = await request.get('/board/abc/edit', { maxRedirects: 0 });
  expect(await board.text()).toContain('<link rel="canonical" href="https://visualhelp.party/">');
});
