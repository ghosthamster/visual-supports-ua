import { readFile } from 'node:fs/promises';
import type { Browser, Page } from '@playwright/test';
import { expect, horizontalOverflow, mockArasaac, openTalkSettings, test } from './fixtures';

/** Creates a «Спочатку → Потім» board with one card and returns the editor path. */
async function boardWithCard(page: Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  const name = page.getByLabel('Назва дошки');
  await name.fill(title);
  await page.getByRole('button', { name: /^Картка 1\b/ }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox', { name: 'Що шукати' }).fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByLabel('Підпис під символом').fill('пити воду');
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  return new URL(page.url()).pathname;
}

/** A second teacher: a fresh browser profile with its own empty library. */
async function otherTeacher(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ locale: 'uk-UA' });
  const page = await context.newPage();
  await mockArasaac(page);
  return page;
}

async function expectReceivedBoard(page: Page, title: string, original: string): Promise<void> {
  await page.getByRole('button', { name: 'Зберегти собі' }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  expect(new URL(page.url()).pathname).not.toBe(original);
  await expect(page.getByLabel('Назва дошки')).toHaveValue(title);
  await expect(page.getByRole('button', { name: /^Картка 1\W+пити воду/i })).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 3, name: title })).toBeVisible();
}

test.describe('sharing a board', () => {
  test('link: copy it, open it in a fresh browser, save, and the board is in the library', async ({
    page,
    browser,
    browserName,
  }) => {
    // Only Chromium lets a test read the clipboard.
    const chromium = browserName === 'chromium';
    if (chromium) await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const original = await boardWithCard(page, 'Дошка для колеги');

    await page.getByRole('button', { name: 'Поділитися' }).click();
    const dialog = page.getByRole('dialog', { name: 'Поділитися дошкою' });
    await expect(dialog.getByLabel('Фото на дошці')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Скопіювати посилання' }).click();
    await expect(dialog.getByText('Посилання скопійовано.')).toBeVisible();
    const link = await dialog.getByLabel('Посилання на дошку').inputValue();
    if (chromium) expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
    // Links still carry the board in the query until fragment reading has reached installed
    // copies of the app (see buildImportUrl).
    expect(new URL(link).pathname).toBe('/import');
    expect(new URL(link).searchParams.get('b')).toMatch(/^z/);
    expect(link.length).toBeLessThan(8000);

    const colleague = await otherTeacher(browser);
    await colleague.goto(link);
    await expect(
      colleague.getByRole('heading', { level: 1, name: 'Отримана дошка' }),
    ).toBeVisible();
    await expect(colleague.getByRole('heading', { name: '«Дошка для колеги»' })).toBeVisible();
    await expect(colleague.locator('app-board-view img').first()).toBeVisible();
    // Nothing is saved until they decide.
    await colleague.goto('/');
    await expect(colleague.getByText('Тут будуть ваші дошки')).toBeVisible();
    await colleague.goBack();
    await expectReceivedBoard(colleague, 'Дошка для колеги', original);
    await colleague.context().close();
  });

  test('file: download it, open it from the library, save, and the board is in the library', async ({
    page,
    browser,
  }) => {
    const original = await boardWithCard(page, 'Файл для колеги');
    await page.getByRole('button', { name: 'Поділитися' }).click();
    const dialog = page.getByRole('dialog', { name: 'Поділитися дошкою' });
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Завантажити файл' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('Файл для колеги.vsboard.json');
    const path = (await file.path())!;
    const content = JSON.parse(await readFile(path, 'utf8')) as {
      app: string;
      symbols: { id: string; imageBase64?: string }[];
    };
    expect(content.app).toBe('visual-supports-ua-board');
    expect(content.symbols.length).toBeGreaterThan(0);
    expect(content.symbols.every((symbol) => !symbol.imageBase64)).toBe(true);

    const colleague = await otherTeacher(browser);
    await colleague.goto('/');
    await colleague.locator('input[type="file"]').setInputFiles(path);
    await colleague.waitForURL('**/import');
    await expect(colleague.getByRole('heading', { name: '«Файл для колеги»' })).toBeVisible();
    await expectReceivedBoard(colleague, 'Файл для колеги', original);

    // Receiving the same board again never overwrites: there are now two.
    await colleague.locator('input[type="file"]').setInputFiles(path);
    await colleague.waitForURL('**/import');
    await colleague.getByRole('button', { name: 'Зберегти собі' }).click();
    await colleague.waitForURL(/\/board\/[^/]+\/edit$/);
    await colleague.goto('/');
    await expect(colleague.getByRole('heading', { level: 3, name: 'Файл для колеги' })).toHaveCount(
      2,
    );
    await colleague.context().close();
  });

  test('a file dropped on the library page opens the import preview', async ({ page, browser }) => {
    await boardWithCard(page, 'Перетягнута дошка');
    await page.getByRole('button', { name: 'Поділитися' }).click();
    const download = page.waitForEvent('download');
    await page
      .getByRole('dialog', { name: 'Поділитися дошкою' })
      .getByRole('button', { name: 'Завантажити файл' })
      .click();
    const text = await readFile((await (await download).path())!, 'utf8');

    const colleague = await otherTeacher(browser);
    await colleague.goto('/');
    await expect(colleague.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
    await colleague.evaluate((content) => {
      const data = new DataTransfer();
      data.items.add(new File([content], 'дошка.vsboard.json', { type: 'application/json' }));
      document.body.dispatchEvent(
        new DragEvent('dragover', { dataTransfer: data, bubbles: true, cancelable: true }),
      );
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
      );
    }, text);
    await colleague.waitForURL('**/import');
    await expect(colleague.getByRole('heading', { name: '«Перетягнута дошка»' })).toBeVisible();
    await colleague.context().close();
  });

  test('links with the board in the fragment open too', async ({ page, browser }) => {
    await boardWithCard(page, 'Стара адреса');
    await page.getByRole('button', { name: 'Поділитися' }).click();
    const link = await page
      .getByRole('dialog', { name: 'Поділитися дошкою' })
      .getByLabel('Посилання на дошку')
      .inputValue();
    const fragment = link.replace('/import?b=', '/import#b=');
    expect(fragment).not.toBe(link);

    const colleague = await otherTeacher(browser);
    const requested: string[] = [];
    colleague.on('request', (request) => requested.push(request.url()));
    await colleague.goto(fragment);
    await expect(colleague.getByRole('heading', { name: '«Стара адреса»' })).toBeVisible();
    await expect(colleague.getByRole('button', { name: 'Зберегти собі' })).toBeVisible();
    // A fragment never reaches the server or CDN logs.
    const board = new URL(fragment).hash.slice('#b='.length);
    expect(requested.filter((url) => url.includes(board))).toEqual([]);
    await colleague.context().close();
  });

  test('broken links and files give a friendly message and save nothing', async ({ page }) => {
    await page.goto('/import#b=zне-посилання');
    await expect(page.getByRole('alert')).toContainText('Не вдалося відкрити');
    await page.goto('/import#b=r' + Buffer.from('{"app":"x"}').toString('base64url'));
    await expect(page.getByRole('alert')).toContainText('Це не файл і не посилання');
    await page.goto('/import?b=zне-посилання');
    await expect(page.getByRole('alert')).toContainText('Не вдалося відкрити');
    await page.goto('/import?b=r' + Buffer.from('{"app":"x"}').toString('base64url'));
    await expect(page.getByRole('alert')).toContainText('Це не файл і не посилання');
    await expect(page.getByRole('button', { name: 'Зберегти собі' })).toHaveCount(0);

    await page.goto('/');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'сміття.json',
      mimeType: 'application/json',
      buffer: Buffer.from('це не json'),
    });
    await expect(page.getByRole('alert')).toContainText('Це не файл і не посилання');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText('Тут будуть ваші дошки')).toBeVisible();
  });

  test('the received board fits a phone screen', async ({ page }) => {
    await boardWithCard(page, 'Для телефону');
    await page.getByRole('button', { name: 'Поділитися' }).click();
    const link = await page
      .getByRole('dialog', { name: 'Поділитися дошкою' })
      .getByLabel('Посилання на дошку')
      .inputValue();
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(link);
    await expect(page.getByRole('button', { name: 'Зберегти собі' })).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
  });

  test('the library card has a share button too', async ({ page }) => {
    await boardWithCard(page, 'З картки бібліотеки');
    await page.goto('/');
    const card = page.getByRole('article', { name: 'З картки бібліотеки' });
    await card.getByRole('button', { name: /Інші дії/ }).click();
    await card.getByRole('button', { name: 'Поділитися' }).click();
    const dialog = page.getByRole('dialog', { name: 'Поділитися дошкою' });
    await expect(dialog.getByLabel('Посилання на дошку')).toHaveValue(/\/import\?b=/);
    await dialog.getByRole('button', { name: 'Закрити' }).click();
    await expect(dialog).toBeHidden();
  });
});

/** Pages of a PDF and the size of its first page in PostScript points. */
function pdfInfo(pdf: Buffer): { pages: number; width: number; height: number } {
  const text = pdf.toString('latin1');
  const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(text);
  return {
    pages: (text.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length,
    width: Number(box?.[1]),
    height: Number(box?.[2]),
  };
}

test.describe('paper sizes', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium makes PDFs');
  const POINTS_PER_MM = 72 / 25.4;

  test('A5 and A3 sheets print on matching pages and the choice is remembered', async ({
    page,
  }) => {
    const editor = await boardWithCard(page, 'Дошка для паперу');
    await page.goto(editor.replace('/edit', '/print'));
    const paper = page.getByRole('combobox', { name: 'Розмір паперу' });
    const sheet = page.locator('app-print-sheet');
    await expect(paper).toHaveValue('a4');
    await expect(sheet).toHaveAttribute('data-paper', 'a4');

    for (const [value, widthMm, heightMm] of [
      ['a5', 148, 210],
      ['a3', 297, 420],
      ['a4', 210, 297],
    ] as const) {
      await paper.selectOption(value);
      await expect(sheet).toHaveAttribute('data-paper', value);
      await page.emulateMedia({ media: 'print' });
      await expect(page.locator('html')).toHaveCSS(
        'page',
        value === 'a4' ? 'auto' : `paper-${value}`,
      );
      // One board is one sheet, whatever the paper: nothing spills onto a second page.
      const pdf = pdfInfo(await page.pdf({ preferCSSPageSize: true }));
      expect(pdf.pages).toBe(1);
      // Chromium rounds the page to whole pixels, so allow a point or so.
      expect(Math.abs(pdf.width - widthMm * POINTS_PER_MM)).toBeLessThan(1.5);
      expect(Math.abs(pdf.height - heightMm * POINTS_PER_MM)).toBeLessThan(1.5);
      await page.emulateMedia({ media: 'screen' });
    }

    await paper.selectOption('a5');
    await page.waitForTimeout(800);
    await page.reload();
    await expect(paper).toHaveValue('a5');
    await expect(page.locator('app-print-sheet')).toHaveAttribute('data-paper', 'a5');
    await expect(page.getByText(/A5: 148 × 210 мм/)).toBeVisible();
  });

  test('A5 keeps a readable footer and visible crop marks in print, inside the sheet', async ({
    page,
  }) => {
    const editor = await boardWithCard(page, 'Друк на A5');
    await page.goto(editor.replace('/edit', '/print'));
    const paper = page.getByRole('combobox', { name: 'Розмір паперу' });
    const measure = async (value: 'a3' | 'a4' | 'a5') => {
      // The paper control is hidden when printing: choose on screen, then measure in print.
      await paper.selectOption(value);
      await page.emulateMedia({ media: 'print' });
      const result = await page.evaluate(() => {
        const sheet = document.querySelector('.sheet')!;
        const footer = sheet.querySelector('.print-attribution')!;
        const mark = sheet.querySelector('.crop-mark--tl')!;
        const zoom = Number(getComputedStyle(sheet).zoom) || 1;
        const px = (value: string) => parseFloat(value);
        // Effective size on paper: CSS value times the sheet zoom (96px = 72pt * 4/3).
        const pt = (value: string) => (px(value) * zoom * 72) / 96;
        const sheetBox = sheet.getBoundingClientRect();
        const footerBox = footer.getBoundingClientRect();
        const text = footer.querySelector('.attribution-text')!.getBoundingClientRect();
        return {
          zoom,
          footerPt: pt(getComputedStyle(footer).fontSize),
          // Computed values are before the zoom; borders snap to whole device pixels on screen.
          dividerCss: px(getComputedStyle(footer).borderTopWidth),
          cropCss: px(getComputedStyle(mark).borderTopWidth),
          dividerMm: (px(getComputedStyle(footer).borderTopWidth) * zoom * 25.4) / 96,
          cropMm: (px(getComputedStyle(mark).borderTopWidth) * zoom * 25.4) / 96,
          footerInside: footerBox.bottom <= sheetBox.bottom + 0.5 && footerBox.top >= sheetBox.top,
          textInside: text.right <= footerBox.right + 0.5 && text.bottom <= footerBox.bottom + 0.5,
        };
      });
      if (value !== 'a5') await page.emulateMedia({ media: 'screen' });
      return result;
    };

    const a5 = await measure('a5');
    expect(a5.zoom).toBeLessThan(0.7);
    expect(a5.footerPt).toBeGreaterThanOrEqual(6.4);
    // Counter-scaled: 0.3mm / 0.35mm on paper = 1.13px / 1.32px, divided by the zoom.
    expect(a5.dividerCss).toBeGreaterThanOrEqual(1.4);
    expect(a5.cropCss).toBeGreaterThanOrEqual(1.4);
    expect(a5.dividerMm).toBeGreaterThanOrEqual(0.26);
    expect(a5.cropMm).toBeGreaterThanOrEqual(0.26);
    expect(a5.footerInside).toBe(true);
    expect(a5.textInside).toBe(true);
    expect(pdfInfo(await page.pdf({ preferCSSPageSize: true })).pages).toBe(1);
    await page.emulateMedia({ media: 'screen' });

    const a4 = await measure('a4');
    expect(a4.footerPt).toBeGreaterThanOrEqual(6.4);
    expect(a4.footerInside).toBe(true);
    const a3 = await measure('a3');
    expect(a3.footerPt).toBeGreaterThanOrEqual(6.4);
    expect(a3.footerInside).toBe(true);
  });

  test('workbook strips and the whiteboard sheet stay A4 and hide the paper choice', async ({
    page,
  }) => {
    const editor = await boardWithCard(page, 'Лише A4');
    await page.goto(editor.replace('/edit', '/print'));
    const paper = page.getByRole('combobox', { name: 'Розмір паперу' });
    await paper.selectOption('a3');
    const format = page.getByRole('combobox', { name: 'Формат друку' });
    for (const label of ['Смужка для зошита', 'Для дошки (великий)']) {
      await format.selectOption({ label });
      await expect(paper).toHaveCount(0);
      await expect(page.locator('app-print-sheet')).toHaveAttribute('data-paper', 'a4');
    }
    await format.selectOption('a4');
    await expect(paper).toHaveValue('a3');
  });
});

test.describe('sharing a social story', () => {
  /** Makes a story from a template and opens its «Поділитися» dialog. */
  async function shareStory(page: Page): Promise<string> {
    await page.goto('/stories');
    await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    const title = await page.getByLabel('Назва історії').inputValue();
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.goto('/stories');
    await page.getByRole('button', { name: `Інші дії для «${title}»` }).click();
    await page.getByRole('button', { name: 'Поділитися' }).click();
    await expect(page.getByRole('dialog', { name: 'Поділитися історією' })).toBeVisible();
    return title;
  }

  test('link: a colleague previews the story and saves their own copy', async ({
    page,
    browser,
  }) => {
    const title = await shareStory(page);
    const link = await page.getByLabel('Посилання на історію').inputValue();
    expect(link.length).toBeLessThan(8000);

    const colleague = await otherTeacher(browser);
    await colleague.setViewportSize({ width: 320, height: 640 });
    await colleague.goto(link);
    await expect(
      colleague.getByRole('heading', { level: 1, name: 'Отримана історія' }),
    ).toBeVisible();
    await expect(colleague.getByRole('heading', { name: `«${title}»` })).toBeVisible();
    const pages = await colleague.locator('.story-page').count();
    expect(pages).toBeGreaterThan(1);
    await expect(colleague.locator('.story-page img').first()).toBeVisible();
    expect(await horizontalOverflow(colleague)).toBeLessThanOrEqual(0);

    await colleague.getByRole('button', { name: 'Зберегти собі' }).click();
    await colleague.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expect(colleague.getByLabel('Назва історії')).toHaveValue(title);
    await colleague.goto('/stories');
    await expect(colleague.getByRole('heading', { level: 3, name: title })).toBeVisible();
    await colleague.context().close();
  });

  test('file: saved here, opened with «Відкрити надіслану» there', async ({ page, browser }) => {
    const title = await shareStory(page);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Завантажити файл' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(`${title}.vsstory.json`);

    const colleague = await otherTeacher(browser);
    await colleague.goto('/stories');
    await colleague.getByRole('link', { name: 'Відкрити надіслану' }).click();
    await colleague.waitForURL('**/import');
    await colleague.locator('input[type="file"]').setInputFiles((await file.path())!);
    await expect(colleague.getByRole('heading', { name: `«${title}»` })).toBeVisible();
    await colleague.getByRole('button', { name: 'Зберегти собі' }).click();
    await colleague.waitForURL(/\/stories\/[^/]+\/edit$/);
    await colleague.context().close();
  });
});

test('a communication board travels by link and by file, and can be used at once', async ({
  page,
  browser,
}) => {
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Урок' }).click();
  await page.waitForURL(/\/talk\/[^/]+$/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Поділитися дошкою «Урок»' }).click();
  const link = await page.getByLabel('Посилання на дошку').inputValue();
  expect(link.length).toBeLessThan(8000);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Завантажити файл' }).click();
  const path = (await (await download).path())!;

  const colleague = await otherTeacher(browser);
  await colleague.setViewportSize({ width: 320, height: 640 });
  await colleague.goto(link);
  await expect(colleague.getByRole('heading', { name: '«Урок»' })).toBeVisible();
  const words = await colleague.locator('.talk-cells li').count();
  expect(words).toBeGreaterThan(4);
  expect(await horizontalOverflow(colleague)).toBeLessThanOrEqual(0);
  await colleague.getByRole('button', { name: 'Зберегти собі' }).click();
  await colleague.waitForURL(/\/talk\/[^/]+$/);
  await expect(colleague.getByLabel('Назва дошки')).toHaveValue('Урок');

  await colleague.goto('/talk');
  expect(await horizontalOverflow(colleague)).toBeLessThanOrEqual(0);
  await colleague.getByRole('link', { name: 'Відкрити надіслану' }).click();
  await colleague.locator('input[type="file"]').setInputFiles(path);
  await expect(colleague.locator('.talk-cells li')).toHaveCount(words);
  await colleague.getByRole('button', { name: 'Зберегти собі' }).click();
  await colleague.waitForURL(/\/talk\/[^/]+$/);
  await colleague.goto('/talk');
  await expect(colleague.getByRole('link', { name: /^Урок · / })).toHaveCount(2);
  await colleague.context().close();
});

test('a scale travels by link and by file, and opens in the editor', async ({ page, browser }) => {
  await page.goto('/scales');
  await page.locator('.template-card').first().click();
  await page.waitForURL(/\/scales\/[^/]+$/);
  await page.goto('/scales');
  const title = (await page.locator('.saved-title').textContent())!.trim();
  await page.getByRole('button', { name: `Поділитися шкалою «${title}»` }).click();
  const link = await page.getByLabel('Посилання на шкалу').inputValue();
  expect(link.length).toBeLessThan(8000);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Завантажити файл' }).click();
  const path = (await (await download).path())!;

  const colleague = await otherTeacher(browser);
  await colleague.setViewportSize({ width: 320, height: 640 });
  await colleague.goto(link);
  await expect(colleague.getByRole('heading', { name: 'Отримана шкала' })).toBeVisible();
  const levels = await colleague.locator('.scale-levels li').count();
  expect([3, 5]).toContain(levels);
  expect(await horizontalOverflow(colleague)).toBeLessThanOrEqual(0);
  await colleague.getByRole('button', { name: 'Зберегти собі' }).click();
  await colleague.waitForURL(/\/scales\/[^/]+$/);

  await colleague.goto('/scales');
  await expect(colleague.locator('.saved-title')).toHaveText(title);
  expect(await horizontalOverflow(colleague)).toBeLessThanOrEqual(0);
  await colleague.getByRole('link', { name: 'Відкрити надіслану' }).click();
  await colleague.locator('input[type="file"]').setInputFiles(path);
  await expect(colleague.locator('.scale-levels li')).toHaveCount(levels);
  await colleague.getByRole('link', { name: 'Не зберігати' }).click();
  await colleague.waitForURL('**/scales');
  await expect(colleague.locator('.saved-title')).toHaveCount(1);
  await colleague.context().close();
});

test('keyring cards travel by link and by file, and open in the editor', async ({
  page,
  browser,
}) => {
  await page.goto('/keyrings');
  await page.locator('.preset-card').first().click();
  await page.waitForURL(/\/keyrings\/[^/]+$/);
  await expect(page.locator('.card-row').first()).toBeVisible();
  const cards = await page.locator('.card-row').count();
  expect(cards).toBeGreaterThan(3);
  await page.goto('/keyrings');
  const title = (await page.locator('.saved-title').textContent())!.trim();
  await page.getByRole('button', { name: `Поділитися набором «${title}»` }).click();
  const link = await page.getByLabel('Посилання на набір').inputValue();
  expect(link.length).toBeLessThan(8000);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Завантажити файл' }).click();
  const path = (await (await download).path())!;

  const colleague = await otherTeacher(browser);
  await colleague.setViewportSize({ width: 320, height: 640 });
  await colleague.goto(link);
  await expect(colleague.getByRole('heading', { name: 'Отриманий набір карток' })).toBeVisible();
  await expect(colleague.locator('.talk-cells li')).toHaveCount(cards);
  expect(await horizontalOverflow(colleague)).toBeLessThanOrEqual(0);
  await colleague.getByRole('button', { name: 'Зберегти собі' }).click();
  await colleague.waitForURL(/\/keyrings\/[^/]+$/);
  await expect(colleague.locator('.card-row')).toHaveCount(cards);

  await colleague.goto('/keyrings');
  expect(await horizontalOverflow(colleague)).toBeLessThanOrEqual(0);
  await colleague.getByRole('link', { name: 'Відкрити надісланий' }).click();
  await colleague.locator('input[type="file"]').setInputFiles(path);
  await expect(colleague.locator('.talk-cells li')).toHaveCount(cards);
  await colleague.context().close();
});

/** Saves the open draft of `/activities` under this name and opens «Поділитися» of it. */
async function shareWorksheet(page: Page, title: string) {
  await page.getByLabel('Назва завдання').fill(title);
  await page.getByRole('button', { name: 'Зберегти завдання' }).click();
  await page.waitForURL(/\/activities\/[^/]+$/);
  await expect(page.getByText('✓ Збережено', { exact: true })).toBeVisible();
  // Not by a click: this soon it counts as the double tap of the one before.
  await page.getByRole('button', { name: 'Поділитися' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Поділитися завданням' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('a worksheet travels by link: preview, save, and the same worksheet opens', async ({
  page,
  browser,
}) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Лото', exact: true }).click();
  await page.getByLabel('Замінити малюнки набором').selectOption({ label: 'Тварини' });
  await page.getByRole('button', { name: 'Застосувати' }).click();
  await page.getByLabel('Розмір поля').selectOption({ label: '3 × 3' });
  const dialog = await shareWorksheet(page, 'Лото для колеги');
  const link = await dialog.getByLabel('Посилання на завдання').inputValue();
  expect(link.length).toBeLessThan(8000);
  await dialog.getByRole('button', { name: 'Закрити' }).click();
  const order = (from: Page) =>
    from
      .locator('app-activity-sheets [data-symbol]')
      .evaluateAll((all) => all.map((element) => element.getAttribute('data-symbol')));
  const sheets = await order(page);
  expect(sheets.length).toBeGreaterThan(18);

  const colleague = await otherTeacher(browser);
  await colleague.setViewportSize({ width: 320, height: 640 });
  await colleague.goto(link);
  await expect(
    colleague.getByRole('heading', { level: 1, name: 'Отримане завдання' }),
  ).toBeVisible();
  await expect.poll(() => order(colleague)).toEqual(sheets);
  expect(await horizontalOverflow(colleague)).toBeLessThanOrEqual(0);
  await colleague.getByRole('button', { name: 'Зберегти собі' }).click();
  await colleague.waitForURL(/\/activities\/[^/]+$/);
  await expect(colleague.getByText(/Завдання збережено\./)).toBeFocused();
  await expect(colleague.getByLabel('Назва завдання')).toHaveValue('Лото для колеги');
  await expect.poll(() => order(colleague)).toEqual(sheets);
  expect(await horizontalOverflow(colleague)).toBeLessThanOrEqual(0);

  // The draft is as it was for a new teacher, and the worksheet is in the list.
  await colleague.goto('/activities');
  await expect(colleague.locator('.saved-title')).toHaveText(['Лото для колеги']);
  await expect(colleague.getByLabel('Назва завдання')).toHaveValue('Знайди пару');
  await colleague.getByRole('button', { name: 'Поділитися завданням «Лото для колеги»' }).click();
  await expect(colleague.getByLabel('Посилання на завдання')).toHaveValue(link);
  await colleague.context().close();
});

test('own steps with a photo travel in a file, the photo only when asked', async ({
  page,
  browser,
}) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Послідовність', exact: true }).click();
  await page.getByRole('button', { name: 'Редагувати як власну' }).click();
  await page.getByRole('button', { name: 'Додати крок' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('tab', { name: 'Мої фото' }).click();
  await picker.getByLabel('Файл із фото').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await picker.getByLabel('Підпис під символом').fill('Наш рушник');
  await picker.getByRole('button', { name: 'Зберегти і додати' }).click();
  await expect(page.getByLabel('Підпис кроку 5')).toHaveValue('Наш рушник');

  const dialog = await shareWorksheet(page, 'Мию руки вдома');
  await expect(dialog.getByText('цих малюнків і кроків із ними в завданні не буде')).toHaveCount(2);
  const save = async () => {
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Завантажити файл' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('Мию руки вдома.vsworksheet.json');
    return (await file.path())!;
  };
  const plain = await save();
  expect(await readFile(plain, 'utf8')).not.toMatch(/imageBase64|рушник/);
  await dialog.getByLabel('Додати мої фото').check();
  const full = await save();

  const colleague = await otherTeacher(browser);
  await colleague.goto('/activities');
  await colleague.getByRole('link', { name: 'Відкрити надіслане' }).click();
  await colleague.waitForURL('**/import');
  await colleague.locator('input[type="file"]').setInputFiles(plain);
  await expect(colleague.locator('.sequence-card')).toHaveCount(4);
  await colleague.getByRole('link', { name: 'Не зберігати' }).click();
  await colleague.waitForURL('**/activities');
  await expect(colleague.locator('.saved-title')).toHaveCount(0);

  await colleague.getByRole('link', { name: 'Відкрити надіслане' }).click();
  await colleague.locator('input[type="file"]').setInputFiles(full);
  await expect(colleague.getByText('У цьому завданні є фото (1).')).toBeVisible();
  await expect(colleague.locator('.sequence-card')).toHaveCount(5);
  await expect(colleague.locator('.sequence-card img[src^="data:image/"]')).toBeVisible();
  await colleague.getByRole('button', { name: 'Зберегти собі' }).click();
  await colleague.waitForURL(/\/activities\/[^/]+$/);
  await expect(colleague.getByLabel('Підпис кроку 5')).toHaveValue('Наш рушник');
  await colleague.reload();
  await expect(colleague.locator('.sequence-card img[src^="blob:"]').first()).toBeVisible();
  await expect(colleague.getByLabel('Підпис кроку 5')).toHaveValue('Наш рушник');
  await colleague.context().close();
});

for (const editor of [
  { path: '/talk', start: '.topics button', title: 'Назва дошки', link: 'дошку' },
  { path: '/scales', start: '.template-card', title: 'Назва шкали', link: 'шкалу' },
  { path: '/keyrings', start: '.preset-card', title: 'Назва набору', link: 'набір' },
  { path: '/stories', start: '.copy-template', title: 'Назва історії', link: 'історію' },
]) {
  test(`the editor in ${editor.path} shares what is on the screen`, async ({ page, browser }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(editor.path);
    await page.locator(editor.start).first().click();
    const title = page.getByLabel(editor.title);
    if (editor.path === '/talk') await openTalkSettings(page);
    await title.fill('Для колеги');
    const share = page.getByRole('button', { name: 'Поділитися' });
    await share.click();
    const link = await page.getByLabel(`Посилання на ${editor.link}`).inputValue();
    await page.keyboard.press('Escape');
    await expect(share).toBeFocused();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    const colleague = await otherTeacher(browser);
    await colleague.goto(link);
    await expect(colleague.getByText('Для колеги').first()).toBeVisible();
    await colleague.context().close();
  });
}

test('a scale or a card without words cannot be shared until it has them', async ({ page }) => {
  for (const [path, start, field] of [
    ['/scales', '.template-card', 'Назва шкали'],
    ['/keyrings', '.preset-card', 'Назва набору'],
  ]) {
    await page.goto(path);
    await page.locator(start).first().click();
    const share = page.getByRole('button', { name: 'Поділитися' });
    await page.getByLabel(field).fill('');
    await expect(share).toBeDisabled();
    await page.getByLabel(field).fill('Знову є назва');
    await expect(share).toBeEnabled();
    await expect(page.getByText('✓ Збережено')).toBeVisible();
  }
});
