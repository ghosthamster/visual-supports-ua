import { expect, horizontalOverflow, test } from './fixtures';

test.describe('first-visit welcome and /about', () => {
  test('first visit shows the welcome hero; dismissing hides it and survives reload', async ({
    page,
  }) => {
    await page.goto('/');
    const hero = page.locator('app-welcome-hero');
    await expect(hero).toBeVisible();
    await expect(hero.getByRole('button', { name: /Створити дошку/ })).toBeVisible();
    await expect(hero.getByRole('link', { name: /Надрукувати картки/ })).toHaveAttribute(
      'href',
      '/sets',
    );
    await expect(hero.locator('app-template-illustration')).toHaveCount(0);
    await expect(hero).toContainText('Усе зберігається лише у вашому браузері — без реєстрації');
    await expect(hero.getByRole('link', { name: 'Резервна копія' })).toHaveAttribute(
      'href',
      '/settings#backup',
    );

    // All ready boards, with the search and the filters, not the few on the home page.
    await hero.getByRole('link', { name: /Взяти готовий шаблон/ }).click();
    await page.waitForURL('**/templates');
    await expect(page.getByRole('heading', { level: 1, name: 'Готові дошки' })).toBeInViewport();
    await expect(page.getByRole('searchbox', { name: 'Пошук готових дошок' })).toBeVisible();
    await page.goBack();

    await hero.getByRole('button', { name: 'Сховати привітання' }).click();
    await expect(hero).toBeHidden();

    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
    await expect(hero).toHaveCount(0);
  });

  test('creating a board hides the welcome hero on return to the library', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('app-welcome-hero');
    await expect(hero).toBeVisible();

    await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Збережені дошки' })).toBeVisible();
    await expect(page.locator('app-board-card').first()).toBeVisible();
    await expect(hero).toHaveCount(0);
  });

  test('/about renders with «Про проєкт» route title and footer links to it', async ({ page }) => {
    await page.goto('/');
    const footer = page.locator('footer.app-footer');
    await expect(footer).toBeVisible();
    await expect(footer).toContainText('ARASAAC');

    await footer.getByRole('link', { name: 'Про проєкт' }).click();
    await page.waitForURL('**/about');
    await expect(page).toHaveTitle(/Про проєкт/);
    await expect(page.getByRole('heading', { level: 1, name: 'Про проєкт' })).toBeVisible();
    await expect(page.locator('main')).toContainText('Sergio Palao');
    await expect(page.locator('main')).toContainText('CC BY-NC-SA 4.0');
    await expect(page.locator('main')).toContainText('На початковий екран');
    await expect(page.locator('main')).toContainText('Фактичний розмір / 100%');
    const feedback = page.getByRole('link', {
      name: /Повідомити про помилку чи ідею.*GitHub.*у новій вкладці/,
    });
    await expect(feedback).toHaveAttribute(
      'href',
      'https://github.com/ghosthamster/visual-supports-ua/issues',
    );
    await expect(feedback).toHaveAttribute('target', '_blank');
    await expect(page.locator('main')).not.toContainText('0.0.0');
    await expect(page.locator('main')).toContainText('Застосунок нічого не надсилає автоматично');
    await expect(page.locator('main')).not.toContainText('ніколи не залишають пристрій');
  });

  test('footer navigation from a long page scrolls to the top at 390×800', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/');
    await expect(page.locator('app-welcome-hero')).toBeVisible();

    const footerLink = page.locator('footer.app-footer').getByRole('link', { name: 'Про проєкт' });
    await footerLink.scrollIntoViewIfNeeded();
    const scrollBefore = await page.evaluate(() => window.scrollY);
    expect(scrollBefore).toBeGreaterThan(200);

    await footerLink.click();
    await page.waitForURL('**/about');
    const heading = page.getByRole('heading', { level: 1, name: 'Про проєкт' });
    await expect(heading).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(heading).toBeInViewport();
  });

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 640 },
  ] as const) {
    for (const source of [
      { label: 'welcome hero', url: '/', linkName: 'Резервна копія' },
      { label: 'about page', url: '/about', linkName: 'Налаштування → Резервна копія' },
    ] as const) {
      test(`backup link from ${source.label} lands below sticky header and focuses #backup at ${viewport.width}×${viewport.height}`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(source.url);
        const link = page.getByRole('link', { name: source.linkName });
        await link.scrollIntoViewIfNeeded();
        await link.click();

        await page.waitForURL('**/settings#backup');
        // Wait for the async settings form above #backup to render.
        await expect(page.locator('app-settings form [name="font"]')).toBeVisible();

        const backupHeading = page.locator('#backup');
        await expect(backupHeading).toBeVisible();
        await expect(backupHeading).toBeFocused();
        await expect(backupHeading).toBeInViewport();

        const headerBox = await page.locator('header.app-header').boundingBox();
        const navBox = await page
          .getByRole('navigation', { name: 'Основна навігація' })
          .boundingBox();
        const headingBox = await backupHeading.boundingBox();
        expect(headerBox).not.toBeNull();
        expect(navBox).not.toBeNull();
        expect(headingBox).not.toBeNull();
        expect(headingBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height - 1);
        expect(headingBox!.y + headingBox!.height).toBeLessThanOrEqual(navBox!.y + 1);
      });
    }
  }

  test('welcome hero and footer are hidden in print media', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('app-welcome-hero');
    const footer = page.locator('footer.app-footer');
    await expect(hero).toBeVisible();
    await expect(footer).toBeVisible();

    await page.emulateMedia({ media: 'print' });
    await expect(hero).toBeHidden();
    await expect(footer).toBeHidden();

    await page.emulateMedia({ media: 'screen' });
    await expect(hero).toBeVisible();
    await expect(footer).toBeVisible();
  });

  test('footer is hidden in print-preview pages, running timer, and show mode, keeping phone clearance', async ({
    page,
  }) => {
    const footer = page.locator('footer.app-footer');

    // Activities print preview page hides footer and preserves phone bottom-bar clearance.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/activities');
    await expect(page.getByRole('heading', { level: 1, name: 'Завдання' })).toBeVisible();
    await expect(footer).toBeHidden();
    const navBox = await page.getByRole('navigation', { name: 'Основна навігація' }).boundingBox();
    const mainPaddingBottom = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.querySelector('.app-main')!).paddingBottom),
    );
    expect(navBox).not.toBeNull();
    expect(mainPaddingBottom).toBeGreaterThanOrEqual(navBox!.height);

    // Card-set detail (print) page hides footer too, while index shows it.
    await page.goto('/sets');
    await expect(footer).toBeVisible();
    await page.goto('/sets/requests');
    await expect(page.getByRole('heading', { level: 1, name: 'Прохання' })).toBeVisible();
    await expect(footer).toBeHidden();

    // Talk print preview hides footer (editor shows it).
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/talk');
    await page.getByRole('button', { name: 'Урок' }).click();
    await expect(page.getByLabel('Назва дошки')).toBeVisible();
    await expect(footer).toBeVisible();
    await page.getByRole('button', { name: 'Друк на A4' }).click();
    await expect(page.locator('app-talk-print.preview')).toBeVisible();
    await expect(footer).toBeHidden();

    // Story print page hides footer.
    await page.goto('/stories');
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.getByRole('link', { name: 'Друк' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/print$/);
    await expect(page.locator('app-story-print-page')).toBeVisible();
    await expect(footer).toBeHidden();

    // Running visual timer hides footer.
    await page.goto('/timer');
    await expect(footer).toBeVisible();
    await page.getByRole('button', { name: 'Запустити таймер' }).click();
    await expect(page.getByRole('dialog', { name: /Таймер/ })).toBeVisible();
    await expect(footer).toBeHidden();

    // Board print preview and show mode hide footer.
    await page.goto('/');
    await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    const editPath = new URL(page.url()).pathname;

    await page.goto(editPath.replace('/edit', '/print'));
    await expect(page.locator('app-board-print-page')).toBeVisible();
    await expect(footer).toBeHidden();

    await page.goto(editPath.replace('/edit', '/show'));
    await expect(page.locator('app-show-board dialog')).toBeVisible();
    await expect(footer).toBeHidden();
  });

  for (const width of [320, 390, 768, 1280]) {
    test.describe(`no horizontal overflow at ${width}px`, () => {
      test.use({ viewport: { width, height: 800 } });

      for (const [label, url, heading] of [
        ['home with welcome', '/', 'Мої дошки'],
        ['about', '/about', 'Про проєкт'],
      ] as const) {
        test(label, async ({ page }) => {
          await page.goto(url);
          await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
          if (url === '/') {
            await expect(page.locator('app-welcome-hero')).toBeVisible();
          }
          expect(await horizontalOverflow(page)).toBe(0);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        });
      }
    });
  }
  test.describe('first screen on a phone', () => {
    test.use({ viewport: { width: 360, height: 740 } });

    test('says it is free, shows the start buttons early and drops the duplicate board-type strip', async ({
      page,
    }) => {
      await page.goto('/');
      const hero = page.locator('app-welcome-hero');
      await expect(hero).toBeVisible();
      const perks = hero.getByRole('list', { name: 'Коротко про застосунок' });
      await expect(perks).toContainText('Безкоштовно');
      await expect(perks).toContainText('Без реєстрації');
      await expect(perks).toContainText('Працює без інтернету');
      // The board types are not repeated in the banner: the «Створити» tiles follow right below.
      await expect(hero.getByRole('list', { name: 'Що можна створити' })).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      const start = hero.getByRole('button', { name: /Створити дошку/ });
      const nav = page.getByRole('navigation', { name: 'Основна навігація' });
      await expect(start).toBeInViewport({ ratio: 1 });
      expect(await start.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
        await nav.evaluate((el) => el.getBoundingClientRect().top),
      );
      const dismiss = await hero.getByRole('button', { name: 'Сховати привітання' }).boundingBox();
      expect(dismiss?.width).toBeGreaterThanOrEqual(44);
      expect(dismiss?.height).toBeGreaterThanOrEqual(44);
    });

    test('footer credit link and the backup link are comfortable tap targets', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('app-welcome-hero')).toBeVisible();
      for (const link of [
        page.getByRole('link', { name: 'ARASAAC' }),
        page.getByRole('link', { name: 'Резервна копія' }),
      ]) {
        const box = await link.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
      }
    });
  });

  test('the loading shell is replaced by the app and each page names itself in the head', async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem('vs-ua-theme', 'contrast'));
    let resume!: () => void;
    const paused = new Promise<void>((resolve) => (resume = resolve));
    await page.route('**/main*.js', async (route) => {
      await paused;
      await route.continue();
    });
    await page.goto('/templates', { waitUntil: 'commit' });
    const bar = page.locator('.boot-bar');
    await expect(bar).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    await expect(page.locator('.boot').getByRole('status')).toBeVisible();
    // Unlike the production build, ng serve loads the root rem size from an external stylesheet.
    await page.waitForFunction(() =>
      Boolean(getComputedStyle(document.documentElement).getPropertyValue('--text-base')),
    );
    const height = await bar.evaluate((el) => el.getBoundingClientRect().height);
    resume();
    const header = page.locator('.app-header');
    await expect(header).toBeVisible();
    expect(await header.evaluate((el) => el.getBoundingClientRect().height)).toBe(height);
    await expect(page.locator('.boot')).toHaveCount(0);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://visualhelp.party/templates',
    );
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      'content',
      'https://visualhelp.party/templates',
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image',
    );
    await page.locator('.brand').click();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://visualhelp.party/',
    );
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      'content',
      'https://visualhelp.party/',
    );
  });
});

test('settings: the jump list covers every panel and the credit text lives on the about page', async ({
  page,
}) => {
  await page.goto('/settings');
  await expect(page.locator('app-settings form [name="font"]')).toBeVisible();
  const jump = page.getByRole('group', { name: 'Розділи налаштувань' });
  await expect(jump.getByRole('button')).toHaveText([
    'Нові дошки',
    'Профілі дітей',
    'Голос',
    'Голос без інтернету',
    'Резервна копія',
    'Набір числових фігур',
  ]);
  await jump.getByRole('button', { name: 'Голос без інтернету' }).click();
  await expect(page.locator('#offline-voice')).toBeFocused();

  // The credit text is no longer inside the form; a link leads to it on the about page.
  await expect(page.locator('app-settings form').first()).not.toContainText('Sergio Palao');
  await page.getByRole('link', { name: '«Про проєкт»' }).click();
  await expect(page).toHaveURL(/\/about#about-attribution$/);
  const attribution = page.locator('#about-attribution');
  await expect(attribution).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Авторство і ліцензія' })).toBeVisible();
  await expect(page.locator('main')).toContainText('Sergio Palao');
  const headerBox = await page.locator('header.app-header').boundingBox();
  const headingBox = await attribution.boundingBox();
  expect(headerBox).not.toBeNull();
  expect(headingBox).not.toBeNull();
  expect(headingBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height - 1);
});
