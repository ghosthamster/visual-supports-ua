import type { Page } from '@playwright/test';
import { expect, mockArasaac, test } from './fixtures';
import {
  addAllTiles,
  exitAsAdult,
  expectNoAdultShell,
  expectNoLinkReachableByKeyboard,
  KID_SESSION_KEY,
  launchKidScreen,
  seedThreeSupports,
} from './kid-helpers';

type Supports = Awaited<ReturnType<typeof seedThreeSupports>>;

/** Seeds supports, configures all four tile types, and launches the locked child screen. */
async function startSession(page: Page, history: string[] = []): Promise<Supports> {
  const supports = await seedThreeSupports(page);
  await page.goto('/kid/setup');
  await addAllTiles(page, supports);
  for (const url of history) await page.goto(url);
  await page.goto('/kid/setup');
  await launchKidScreen(page, 4);
  return supports;
}

async function expectLockedOnKid(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/kid$/);
  await expect(page.locator('.kid-tile')).toHaveCount(4);
  await expectNoAdultShell(page);
}

async function sessionFlag(page: Page): Promise<string | null> {
  return page.evaluate((key) => sessionStorage.getItem(key), KID_SESSION_KEY);
}

test.describe('kid session lock: browser history', () => {
  test('Back and Forward across adult history entries before launch work normally', async ({
    page,
  }) => {
    await seedThreeSupports(page);
    await page.goto('/');
    await page.goto('/stories');
    await page.goto('/settings');
    await page.goBack();
    await expect(page).toHaveURL(/\/stories$/);
    await expect(page.locator('header.app-header')).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.locator('header.app-header')).toBeVisible();
  });

  // Split from the test above: each one walks many history entries, and every step reloads the
  // app, so together they were too long for the 30 s budget on a busy machine.
  test('after launch every Back and Forward step ends on the child screen', async ({ page }) => {
    // Many full page loads in a row: wall-clock time scales with how busy the machine is.
    test.slow();
    const supports = await seedThreeSupports(page);
    // Separate documents in the history, so Back and Forward reload the app as a browser does.
    await page.goto('/');
    await page.goto('/stories');
    await page.goto('/settings');
    await page.goto('/kid/setup');
    await addAllTiles(page, supports);
    await launchKidScreen(page, 4);

    // Every Back step and every Forward step ends on the child screen.
    for (let i = 0; i < 6; i++) {
      await page.goBack();
      await expect(page).toHaveURL(/\/kid$/);
      await expectLockedOnKid(page);
    }
    for (let i = 0; i < 6; i++) {
      await page.goForward();
      await expect(page).toHaveURL(/\/kid$/);
      await expectLockedOnKid(page);
    }
    await page.goBack();
    await page.goBack();
    await page.goForward();
    await page.goBack();
    await expectLockedOnKid(page);
    expect(await sessionFlag(page)).toBe('1');
  });

  test('a cached adult page restored by the browser (pageshow / visibilitychange) is sent back to /kid', async ({
    page,
  }) => {
    await seedThreeSupports(page);
    await page.goto('/stories');
    await expect(page.locator('header.app-header')).toBeVisible();

    // The tab started a child session in a *later* document; this one is restored from the
    // back/forward cache with its old in-memory state. Simulate exactly that.
    await page.evaluate((key) => sessionStorage.setItem(key, '1'), KID_SESSION_KEY);
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
    );
    await page.waitForURL(/\/kid$/);
    await expect(page.locator('header.app-header')).toHaveCount(0);
    await expect(page.locator('footer.app-footer')).toHaveCount(0);

    // Same via visibilitychange, from a different adult page.
    await page.evaluate((key) => sessionStorage.removeItem(key), KID_SESSION_KEY);
    await page.goto('/settings');
    await expect(page.locator('header.app-header')).toBeVisible();
    await page.evaluate((key) => sessionStorage.setItem(key, '1'), KID_SESSION_KEY);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForURL(/\/kid$/);
    await expect(page.locator('header.app-header')).toHaveCount(0);
  });

  test('history.pushState + popstate to an adult URL cannot rest on an adult page', async ({
    page,
  }) => {
    await startSession(page, ['/', '/stories']);

    for (const url of ['/settings', '/kid/setup', '/stories', '/about', '/']) {
      await page.evaluate((target) => {
        history.pushState({}, '', target);
        dispatchEvent(new PopStateEvent('popstate', { state: {} }));
      }, url);
      await page.waitForURL(/\/kid$/);
      await expectLockedOnKid(page);
    }
  });

  test('exit, then Back: the adult regains normal navigation and the lock returns only through /kid', async ({
    page,
  }) => {
    // Many full page loads in a row: wall-clock time scales with how busy the machine is.
    test.slow();
    await startSession(page, ['/', '/stories']);
    await exitAsAdult(page);
    await expect(page.locator('header.app-header')).toBeVisible();
    expect(await sessionFlag(page)).toBeNull();

    // Back to adult entries is allowed and shows the normal shell, even through full reloads.
    await page.goBack();
    await expect(page.locator('header.app-header')).toBeVisible();
    for (let i = 0; i < 4 && !/\/stories$/.test(page.url()); i++) await page.goBack();
    await expect(page).toHaveURL(/\/stories$/);
    await expect(page.locator('header.app-header')).toBeVisible();
    await expect(page.locator('footer.app-footer')).toBeVisible();
    expect(await sessionFlag(page)).toBeNull();

    // The shell works: «Більше» → Налаштування.
    await page.getByRole('button', { name: 'Більше' }).click();
    await page.locator('#more-nav-popover').getByRole('link', { name: 'Налаштування' }).click();
    await page.waitForURL(/\/settings$/);
    expect(await sessionFlag(page)).toBeNull();

    // Walking Forward/Back through the old history does not re-lock by itself.
    await page.goBack();
    await page.goForward();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.locator('header.app-header')).toBeVisible();

    // Entering /kid again does lock.
    await page.goto('/kid/setup');
    await expect(page.locator('.selected-item')).toHaveCount(4);
    await launchKidScreen(page, 4);
    expect(await sessionFlag(page)).toBe('1');
    await page.goBack();
    await expectLockedOnKid(page);
  });
});

test.describe('kid session lock: shell and in-mode links', () => {
  test('no shell, footer, update banner or link exists on /kid or in any child mode', async ({
    page,
  }) => {
    const { boardTitle, storyTitle, talkTitle } = await startSession(page);
    await expectNoAdultShell(page);
    await expectNoLinkReachableByKeyboard(page);

    // Board show mode: no edit / print / settings links or buttons.
    await page.getByRole('button', { name: boardTitle }).click();
    await page.waitForURL(/\/board\/[^/]+\/show\?from=kid$/);
    const boardDialog = page.getByRole('dialog', { name: new RegExp(boardTitle) });
    await expect(boardDialog).toBeVisible();
    await expectNoAdultShell(page);
    await expect(page.getByRole('button', { name: /Редагувати|Друк|Налаштування/ })).toHaveCount(0);
    await expectNoLinkReachableByKeyboard(page);
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);

    // Story reader.
    await page.getByRole('button', { name: storyTitle }).click();
    await page.waitForURL(/\/stories\/[^/]+\/read\?from=kid$/);
    await expect(page.getByRole('dialog', { name: new RegExp(storyTitle) })).toBeVisible();
    await expectNoAdultShell(page);
    await expect(page.getByRole('button', { name: /Редагувати|Друк|редактор/i })).toHaveCount(0);
    await expectNoLinkReachableByKeyboard(page);
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);

    // Talk board show page.
    await page.getByRole('button', { name: talkTitle }).click();
    await page.waitForURL(/\/talk\/[^/]+\/show\?from=kid$/);
    await expect(page.getByRole('dialog', { name: new RegExp(talkTitle) })).toBeVisible();
    await expectNoAdultShell(page);
    await expect(page.getByRole('button', { name: /Редагувати|Друк/ })).toHaveCount(0);
    await expect(page.locator('input, textarea')).toHaveCount(0);
    await expectNoLinkReachableByKeyboard(page);
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);

    // Timer: no setup form, no settings links.
    await page.getByRole('button', { name: 'Таймер · 1 хв' }).click();
    await page.waitForURL(/\/timer\?from=kid&duration=60$/);
    await expect(page.getByRole('dialog', { name: /Таймер/ })).toBeVisible();
    await expectNoAdultShell(page);
    await expect(page.locator('form.setup')).toHaveCount(0);
    await expectNoLinkReachableByKeyboard(page);
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);
    await expectLockedOnKid(page);
  });

  test('error states inside a child mode only offer a way back to /kid', async ({ page }) => {
    await startSession(page);
    for (const url of [
      '/board/missing/show?from=kid',
      '/stories/missing/read?from=kid',
      '/talk/missing/show?from=kid',
    ]) {
      // A real in-app navigation: a document load would also be valid but loses nothing here.
      await page.goto(url);
      await expect(page.locator('header.app-header')).toHaveCount(0);
      await expect(page.locator('footer.app-footer')).toHaveCount(0);
      const links = page.locator('a[href]');
      await expect(links).toHaveCount(1);
      await expect(links.first()).toHaveAttribute('href', '/kid');
      await links.first().click();
      await expectLockedOnKid(page);
    }
  });

  test('clicking any link the page may still render lands on /kid', async ({ page }) => {
    await startSession(page);
    // Force-inject the adult links an old cached DOM could contain and click them.
    for (const href of ['/settings', '/about', '/', '/kid/setup', '/symbols']) {
      await page.evaluate((target) => {
        const link = document.createElement('a');
        link.href = target;
        link.id = 'injected-adult-link';
        link.textContent = 'adult';
        link.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;width:200px;height:80px';
        document.body.append(link);
      }, href);
      await page.locator('#injected-adult-link').click();
      await page.waitForURL(/\/kid$/);
      await expectLockedOnKid(page);
    }
  });
});

test.describe('kid session lock: reload, welcome and timer', () => {
  test('a reload (service-worker update) keeps the lock on /kid and inside every child mode', async ({
    page,
  }) => {
    // Many full page loads in a row: wall-clock time scales with how busy the machine is.
    test.slow();
    const { boardTitle, storyTitle, talkTitle } = await startSession(page);

    await page.reload();
    await expectLockedOnKid(page);
    expect(await sessionFlag(page)).toBe('1');

    for (const [name, urlPattern] of [
      [boardTitle, /\/board\/[^/]+\/show\?from=kid$/],
      [storyTitle, /\/stories\/[^/]+\/read\?from=kid$/],
      [talkTitle, /\/talk\/[^/]+\/show\?from=kid$/],
      ['Таймер · 1 хв', /\/timer\?from=kid&duration=60$/],
    ] as const) {
      await page.getByRole('button', { name }).click();
      await page.waitForURL(urlPattern);
      await page.reload();
      await expect(page).toHaveURL(urlPattern);
      await expect(page.locator('header.app-header')).toHaveCount(0);
      await expect(page.locator('footer.app-footer')).toHaveCount(0);
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await page.waitForURL(/\/kid$/);
    }

    // Reloading an adult URL during the session still ends on /kid.
    await page.goto('/settings');
    await page.waitForURL(/\/kid$/);
    await page.reload();
    await expectLockedOnKid(page);
  });

  test('first-visit welcome never pulls the child out', async ({ page }) => {
    // Fresh storage: no boards, welcome not dismissed.
    await page.goto('/kid/setup');
    await page.getByRole('button', { name: '1 хв', exact: true }).click();
    await page.getByRole('button', { name: /Додати таймер · 1 хв/ }).click();
    await launchKidScreen(page, 1);

    await page.goto('/');
    await page.waitForURL(/\/kid$/);
    await expect(
      page.getByRole('heading', { name: /Візуальні підтримки українською/ }),
    ).toHaveCount(0);
    await expect(page.locator('header.app-header')).toHaveCount(0);

    await page.reload();
    await expect(page).toHaveURL(/\/kid$/);
    await expect(page.locator('.kid-tile')).toHaveCount(1);
    await expect(page.locator('welcome-hero, app-welcome-hero')).toHaveCount(0);
  });

  test('when the timer finishes, leaving it stays inside the child area', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-03-02T09:00:00Z') });
    await page.goto('/kid/setup');
    await page.getByRole('button', { name: '1 хв', exact: true }).click();
    await page.getByRole('button', { name: /Додати таймер · 1 хв/ }).click();
    await launchKidScreen(page, 1);

    await page.getByRole('button', { name: 'Таймер · 1 хв' }).click();
    await page.waitForURL(/\/timer\?from=kid&duration=60$/);
    const dialog = page.getByRole('dialog', { name: /Таймер/ });
    await expect(dialog.getByRole('timer')).toBeVisible();

    await page.clock.fastForward(61_000);
    await expect(dialog.getByText('Готово!', { exact: true })).toBeVisible();
    // Still on the child timer: no redirect to an adult page, no shell, no links.
    await expect(page).toHaveURL(/\/timer\?from=kid&duration=60$/);
    await expectNoAdultShell(page);

    await page.keyboard.press('Escape');
    await page.waitForURL(/\/kid$/);
    await expect(page.locator('.kid-tile')).toHaveCount(1);
    await expectNoAdultShell(page);
    expect(await sessionFlag(page)).toBe('1');
  });
});

test.describe('kid session lock: the installed app', () => {
  /** The next page of the context runs as the app opened from its icon. */
  async function relaunch(page: Page, installed: boolean): Promise<Page> {
    const next = await page.context().newPage();
    await mockArasaac(next);
    if (installed) {
      await next.addInitScript(() =>
        Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true }),
      );
    }
    await page.close();
    return next;
  }

  test('a relaunch opens the locked child screen until an adult exits', async ({ page }) => {
    let app = await relaunch(page, true);
    await app.goto('/kid/setup');
    await app.getByRole('button', { name: /Додати таймер · 5 хв/ }).click();
    await launchKidScreen(app, 1);
    // A timer is running when the system closes the app.
    await app.getByRole('button', { name: 'Таймер · 5 хв' }).click();
    await expect(app.getByRole('timer')).toBeVisible();

    for (const url of ['/', '/settings', '/shelter']) {
      app = await relaunch(app, true);
      await app.goto(url);
      await expect(app).toHaveURL(/\/kid$/);
      await expect(app.locator('.kid-tile')).toHaveCount(1);
      await expectNoAdultShell(app);
    }
    // The timer tile works again (from its start).
    await app.getByRole('button', { name: 'Таймер · 5 хв' }).click();
    await expect(app.getByRole('timer')).toBeVisible();
    await app.keyboard.press('Escape');
    await app.waitForURL(/\/kid$/);

    await exitAsAdult(app);
    app = await relaunch(app, true);
    await app.goto('/');
    await expect(app.locator('header.app-header')).toBeVisible();
    await expect(app).toHaveURL(/\/$/);
  });

  test('a new browser tab is not locked by a session elsewhere', async ({ page }) => {
    let app = await relaunch(page, true);
    await app.goto('/kid/setup');
    await app.getByRole('button', { name: /Додати таймер · 5 хв/ }).click();
    await launchKidScreen(app, 1);
    app = await relaunch(app, false);
    await app.goto('/settings');
    await expect(app.locator('header.app-header')).toBeVisible();
    await expect(app).toHaveURL(/\/settings$/);
  });
});
