import type { Page } from '@playwright/test';
import {
  brokenWords,
  expect,
  expectInsideViewport,
  horizontalOverflow,
  mockArasaac,
  test,
} from './fixtures';
import { launchKidScreen } from './kid-helpers';

/** A board file from a colleague, with words that are long for a phone. */
function boardFile(type: 'schedule' | 'choice' | 'firstThen', labels: string[]): Buffer {
  const board = {
    type,
    title: 'Ранкова рутина',
    items: labels.map((label) => ({ symbolId: 'arasaac:6061', done: false, label })),
    style: {
      fontFamily: 'Nunito',
      letterCase: 'asTyped',
      labelPosition: 'below',
      symbolSize: 'M',
      boardColor: '#ffffff',
      highContrast: false,
      ...(type === 'schedule' ? { orientation: 'vertical', showDoneColumn: true } : {}),
    },
  };
  const symbols = [
    { id: 'arasaac:6061', source: 'arasaac', sourceId: '6061', labelUk: 'пити', keywords: [] },
  ];
  return Buffer.from(
    JSON.stringify({ app: 'visual-supports-ua-board', version: 1, board, symbols }),
  );
}
const MORNING = ['прокинутися', 'туалет', 'мити руки', 'одягнутися', 'сніданок', 'чистити зуби'];

/** Creates a «Спочатку → Потім» board and leaves its editor open. */
async function newBoard(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
}

async function newStory(page: Page): Promise<void> {
  await page.goto('/stories');
  await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
  await page.waitForURL(/\/stories\/[^/]+\/edit$/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
}

for (const width of [320, 360]) {
  test.describe(`phone, ${width}px wide`, () => {
    test.use({ viewport: { width, height: 740 }, hasTouch: true });

    test('symbol picker: four results at once, the colours of people one tap away', async ({
      page,
    }) => {
      await mockArasaac(page);
      const words = ['мама', 'мама і тато', 'бабуся', 'прокидатися', 'школа', 'чистити зуби'];
      await page.route('https://api.arasaac.org/**/search/**', (route) =>
        route.fulfill({
          json: words.map((keyword, i) => ({ _id: 2000 + i, keywords: [{ keyword }] })),
          headers: { 'access-control-allow-origin': '*' },
        }),
      );
      await newBoard(page);
      await page.getByRole('button', { name: /^Картка 1\b/ }).click();
      const picker = page.getByRole('dialog', { name: 'Вибір символу' });
      await picker.getByRole('searchbox', { name: 'Що шукати' }).fill('мама');
      const tiles = picker.locator('[data-tile^="search:"]');
      await expect(tiles.nth(3)).toBeVisible();
      for (let i = 0; i < 4; i++) await expectInsideViewport(page, tiles.nth(i));
      const [first, second] = [
        (await tiles.nth(0).boundingBox())!,
        (await tiles.nth(1).boundingBox())!,
      ];
      expect(second.y).toBe(first.y);
      expect(second.x).toBeGreaterThan(first.x + first.width);
      expect(await brokenWords(tiles)).toEqual([]);
      expect(await picker.locator('.panel').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
        0,
      );
      expect(await horizontalOverflow(page)).toBe(0);

      // The two selects are closed away, and the keyboard opens them.
      const skin = picker.getByLabel('Колір шкіри');
      await expect(skin).toBeHidden();
      await picker.getByRole('searchbox', { name: 'Що шукати' }).focus();
      await page.keyboard.press('Tab');
      // Chromium's own «clear» button is not a tab stop, so the next stop is the disclosure.
      await expect(picker.getByText('Вигляд людей')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(skin).toBeVisible();
      await expect(picker.getByLabel('Колір волосся')).toBeVisible();
      await page.keyboard.press('Tab');
      await expect(skin).toBeFocused();
      // Closed again, it still says that a colour was chosen.
      await skin.selectOption({ index: 1 });
      await picker.getByText('Вигляд людей').click();
      await expect(picker.locator('summary')).toHaveText('Вигляд людей: змінено');
    });

    test('share dialog: the copy button itself says that the link was copied', async ({ page }) => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await newBoard(page);
      await page.goto('/');
      const card = page.locator('app-board-card').first();
      await card.getByRole('button', { name: /Інші дії/ }).click();
      await card.getByRole('button', { name: 'Поділитися' }).click();
      const dialog = page.getByRole('dialog', { name: 'Поділитися дошкою' });
      const copy = dialog.getByRole('button', { name: 'Скопіювати посилання' });
      await expect(copy).toHaveText('Скопіювати посилання');
      await copy.click();
      await expect(copy).toHaveText('Скопійовано ✓');
      await expectInsideViewport(page, copy);
      // One announcement: only the status line is live, and the button keeps its name.
      await expect(dialog.getByRole('status')).toHaveCount(1);
      await expect(dialog.getByRole('status')).toHaveText('Посилання скопійовано.');
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      expect(await horizontalOverflow(page)).toBe(0);
      await expect(copy).toHaveText('Скопіювати посилання', { timeout: 8000 });
    });

    test('share dialog: a refused copy is explained beside the button', async ({ page }) => {
      await page.addInitScript(() => {
        navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
      });
      await newBoard(page);
      await page.goto('/');
      const card = page.locator('app-board-card').first();
      await card.getByRole('button', { name: /Інші дії/ }).click();
      await card.getByRole('button', { name: 'Поділитися' }).click();
      const dialog = page.getByRole('dialog', { name: 'Поділитися дошкою' });
      await dialog.getByRole('button', { name: 'Скопіювати посилання' }).click();
      await expect(dialog.getByRole('alert')).toContainText('скопіюйте його вручну');
      await expectInsideViewport(page, dialog.getByRole('alert'));
      await expect(dialog.getByRole('textbox')).toBeFocused();
    });

    test('received board: save at once, whole words and no note about paper', async ({ page }) => {
      for (const [type, labels] of [
        ['schedule', MORNING],
        ['choice', [MORNING[0], MORNING[3], MORNING[2], MORNING[5]]],
        ['firstThen', MORNING.slice(0, 2)],
      ] as const) {
        await page.goto('/import');
        await page.locator('input[type="file"]').setInputFiles({
          name: 'дошка.vsboard.json',
          mimeType: 'application/json',
          buffer: boardFile(type, [...labels]),
        });
        await expect(page.getByRole('heading', { name: '«Ранкова рутина»' })).toBeVisible();
        await expectSaveReachable(page);
        const words = page.locator('app-board-view .card-label');
        await expect(words).toHaveCount(labels.length);
        expect(await brokenWords(words), type).toEqual([]);
        // The preview fits its frame: nothing is cut off or scrolled sideways.
        const frame = page.locator('.preview');
        expect(await frame.evaluate((el) => el.scrollWidth - el.clientWidth), type).toBe(0);
        await expect(page.getByText(/Друк на одному аркуші/)).toBeHidden();
      }
    });

    test('received story, communication board, scale and cards: save at once', async ({ page }) => {
      const links: string[] = [];
      await newStory(page);
      await page.goto('/stories');
      await page.getByRole('button', { name: /^Інші дії для/ }).click();
      await page.getByRole('button', { name: 'Поділитися' }).click();
      links.push(await page.getByLabel('Посилання на історію').inputValue());

      await page.goto('/talk');
      await page.getByRole('button', { name: 'Урок' }).click();
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await page.goto('/talk');
      await page.getByRole('button', { name: 'Поділитися дошкою «Урок»' }).click();
      links.push(await page.getByLabel('Посилання на дошку').inputValue());

      await page.goto('/scales');
      await page.locator('.template-card').first().click();
      await page.waitForURL(/\/scales\/[^/]+$/);
      await page.goto('/scales');
      await page.getByRole('button', { name: /^Поділитися шкалою/ }).click();
      links.push(await page.getByLabel('Посилання на шкалу').inputValue());

      await page.goto('/keyrings');
      await page.locator('.preset-card').first().click();
      await page.waitForURL(/\/keyrings\/[^/]+$/);
      await page.goto('/keyrings');
      await page.getByRole('button', { name: /^Поділитися набором/ }).click();
      links.push(await page.getByLabel('Посилання на набір').inputValue());

      for (const link of links) {
        await page.goto(link);
        await expectSaveReachable(page);
        expect(await brokenWords(page.locator('.story-page, .scale-words'))).toEqual([]);
      }
    });

    test('saved board and story cards: buttons keep whole words', async ({ page }) => {
      await newBoard(page);
      await newStory(page);
      for (const url of ['/', '/stories']) {
        await page.goto(url);
        const card = page.locator('article.vs-card').first();
        await card.getByRole('button', { name: /Інші дії/ }).click();
        const actions = card.locator('.actions > *');
        await expect(actions).toHaveCount(4);
        const cardBox = (await card.boundingBox())!;
        for (const action of await actions.all()) {
          const box = (await action.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(56);
          expect(box.height).toBeGreaterThanOrEqual(56);
          expect(box.x + box.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
          expect(await action.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        }
        // The show or read link, the print link and the menu share one row.
        const row = await actions.evaluateAll((all) =>
          all.slice(1).map((el) => el.getBoundingClientRect().top),
        );
        expect(new Set(row).size).toBe(1);
        expect(await brokenWords(page.locator('main :is(a, button)'))).toEqual([]);
        expect(await horizontalOverflow(page)).toBe(0);
      }
    });

    // Every page that uses the shared button styles.
    for (const url of ['/settings', '/templates', '/kid/setup', '/import']) {
      test(`${url}: buttons keep whole words`, async ({ page }) => {
        await page.goto(url);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(page.locator('main :is(a, button)').first()).toBeVisible();
        expect(await brokenWords(page.locator('main :is(a, button)'))).toEqual([]);
        expect(await horizontalOverflow(page)).toBe(0);
      });
    }

    test('enlarged text: ready stories and the child screen setup are not cut off', async ({
      page,
    }) => {
      for (const size of [20, 24]) {
        for (const url of ['/stories', '/kid/setup']) {
          await page.goto(url);
          await page.addStyleTag({ content: `html { font-size: ${size}px !important; }` });
          const buttons = page.locator('main :is(a, button)');
          await expect(buttons.first()).toBeVisible();
          // Text wider than its button is cut off by the tile or pushes the page sideways.
          const cut = await buttons.evaluateAll((all) =>
            all
              .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
              .map((el) => el.textContent?.trim()),
          );
          expect(cut, `${url} at ${size}px`).toEqual([]);
          expect(await horizontalOverflow(page), `${url} at ${size}px`).toBe(0);
        }
      }
    });

    test('symbol picker: big text leaves the heading and «Закрити» whole', async ({ page }) => {
      await page.goto('/symbols');
      await page.addStyleTag({ content: 'html { font-size: 36px !important; }' });
      await page.getByRole('button', { name: 'Додати символ' }).click();
      const picker = page.getByRole('dialog', { name: 'Вибір символу' });
      for (const target of [
        picker.getByRole('heading', { name: 'Вибір символу' }),
        picker.getByRole('button', { name: /Закрити/ }),
      ]) {
        await target.scrollIntoViewIfNeeded();
        await expectInsideViewport(page, target);
      }
    });

    test('exit hints of the show mode and the child screen stay on the screen', async ({
      page,
    }) => {
      await newBoard(page);
      const editor = new URL(page.url()).pathname;
      await page.goto(editor.replace('/edit', '/show'));
      const hint = page.locator('.exit-hint');
      await page.locator('.show-btn--exit').click();
      await expect(hint).toHaveClass(/is-visible/);
      await expect(hint).toContainText('Утримуйте, щоб вийти');
      await expectInsideViewport(page, hint);
      expect(await brokenWords(hint)).toEqual([]);
      expect(await horizontalOverflow(page)).toBe(0);
      // One tap still does not leave.
      await expect(page).toHaveURL(/\/show$/);

      await page.goto('/kid/setup');
      await page.getByRole('button', { name: /^Додати дошку «/ }).click();
      await launchKidScreen(page, 1);
      await page.locator('.kid-exit-btn').click();
      await expect(hint).toHaveClass(/is-visible/);
      await expect(hint).toContainText('Утримуйте 2 секунди');
      await expectInsideViewport(page, hint);
      expect(await brokenWords(hint)).toEqual([]);
      expect(await horizontalOverflow(page)).toBe(0);
      await expect(page).toHaveURL(/\/kid$/);
    });
  });
}

/** «Зберегти собі» is there once, on the first screen and above the phone's bottom menu. */
async function expectSaveReachable(page: Page): Promise<void> {
  const save = page.getByRole('button', { name: 'Зберегти собі' });
  await expect(save).toHaveCount(1);
  await expectInsideViewport(page, save);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const box = (await save.boundingBox())!;
  const nav = (await page.getByRole('navigation', { name: 'Основна навігація' }).boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
  expect(await horizontalOverflow(page)).toBe(0);
}
