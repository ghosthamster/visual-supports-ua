import type { Locator, Page } from '@playwright/test';
import { TRACING_ADVANCES } from '../src/app/features/activities/tracing';
import { GAME_TOPICS } from '../src/app/features/games/game-topics';
import { brokenWords, COLOUR_PNG, expect, horizontalOverflow, test } from './fixtures';

async function start(page: Page, activity: string) {
  await page.goto('/activities');
  await page.getByRole('button', { name: activity, exact: true }).click();
  await page.getByLabel('Замінити малюнки набором').selectOption('school-day');
  await page.getByRole('button', { name: 'Застосувати' }).click();
  // The pictures are read from the library first; until then the list is the old one.
  await expect(page.getByText('Малюнки замінено. Набір «Шкільний день».')).toBeVisible();
}

async function order(page: Page) {
  return page
    .locator('.worksheet img')
    .evaluateAll((images) =>
      images.map((image) => image.closest('app-activity-picture')!.getAttribute('data-symbol')),
    );
}

async function checkPrint(page: Page, count: number) {
  const sheets = page.locator('.print-sheet');
  await expect(sheets).toHaveCount(count);
  const preview = await order(page);
  expect(preview.length).toBeGreaterThan(0);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.controls')).toBeHidden();
  await expect(page.locator('.toolbar')).toBeHidden();
  await expect(sheets).toHaveCount(count);
  expect(await order(page)).toEqual(preview);
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() =>
      page
        .locator('.worksheet img')
        .evaluateAll((images) =>
          images.every((image) => (image as HTMLImageElement).naturalWidth > 0),
        ),
    )
    .toBe(true);
  for (const sheet of await sheets.all()) {
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(sheet.locator('.attribution-text')).toContainText('ARASAAC');
    expect(
      await sheet.evaluate((el) => {
        const body = el.querySelector('.sheet-body')!;
        return (
          body.scrollHeight <= body.clientHeight + 1 &&
          body.scrollWidth <= body.clientWidth + 1 &&
          [...el.querySelectorAll('img')].every((img) => img.height > 30 && img.width > 30)
        );
      }),
    ).toBe(true);
  }
}

test('matching pairs, word column, saved seed and print', async ({ page }) => {
  await start(page, 'Знайди пару');
  await page.getByLabel('Кількість пар').selectOption({ label: '8' });
  await expect(page.locator('.pair')).toHaveCount(8);
  const original = await order(page);
  expect(original).toHaveLength(16);
  expect(original.every((name, i) => i % 2 || name !== original[i + 1])).toBe(true);
  await page.getByRole('button', { name: 'Перемішати ще раз' }).click();
  await expect.poll(() => order(page)).not.toEqual(original);
  await page.getByLabel('Назва завдання').fill('Мій день');
  await page.getByLabel('Праворуч лише слова').check();
  await page.getByLabel('Підписи під малюнками').uncheck();
  await expect(page.locator('.pair strong')).toHaveCount(8);
  const shuffled = await order(page);
  await page.reload();
  await expect(page.locator('.worksheet h2')).toHaveText('Мій день');
  await expect(page.locator('.pair strong')).toHaveCount(8);
  await expect(page.locator('.pair app-activity-picture span')).toHaveCount(0);
  await expect.poll(() => order(page)).toEqual(shuffled);
  await checkPrint(page, 1);
});

test('lotto prints six different 4×4 boards and a sheet of calling cards', async ({ page }) => {
  await start(page, 'Лото');
  await page.getByLabel('Кількість полів').selectOption({ label: '6' });
  await page.getByLabel('Розмір поля').selectOption({ label: '4 × 4' });
  const boards = page.locator('.board');
  await expect(boards).toHaveCount(6);
  await expect(boards.first().locator('img')).toHaveCount(16);
  const ids = await boards.evaluateAll((els) =>
    els.map((el) =>
      [...el.querySelectorAll('app-activity-picture')].map((item) =>
        item.getAttribute('data-symbol'),
      ),
    ),
  );
  expect(new Set(ids.map((items) => items.join('|'))).size).toBe(6);
  await expect(page.locator('.calls .cut')).toHaveCount(new Set(ids.flat()).size);
  await expect(page.locator('.crop-mark')).toHaveCount(4);
  await checkPrint(page, 7);
});

test('sorting prints named categories with optional saved pictures and a cut strip', async ({
  page,
}) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Сортування', exact: true }).click();
  await page.getByLabel('Що сортувати').selectOption({ label: 'Мої категорії й малюнки' });
  await page.getByLabel('Замінити малюнки набором').selectOption('school-day');
  await page.getByRole('button', { name: 'Застосувати' }).click();
  await page.getByLabel('Кількість категорій').selectOption({ label: '3' });
  await page.getByLabel('Категорія 1', { exact: true }).fill('Напої');
  await page.getByRole('button', { name: 'Вибрати малюнок для категорії 1' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(page.locator('.column img')).toBeVisible();
  await page.reload();
  await expect(page.locator('.column')).toHaveCount(3);
  await expect(page.locator('.column').first()).toContainText('Напої');
  await expect(page.locator('.column img')).toHaveCount(1);
  await expect(page.locator('.strip .cut')).toHaveCount(6);
  await expect(page.locator('.crop-mark')).toHaveCount(4);
  await checkPrint(page, 1);
});

test('sorting: ready topics fill both the columns and the cards', async ({ page }) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Сортування', exact: true }).click();
  await page.getByLabel('Кількість категорій').selectOption({ label: '3' });
  await page.getByLabel('Кількість карток').selectOption({ label: '8' });
  const names = ['Звірі (ссавці)', 'Музичні інструменти', 'Шкільне приладдя'];
  for (const [i, label] of names.entries()) {
    await page.getByLabel('Тема ' + (i + 1)).selectOption({ label });
  }
  await expect(page.locator('.column strong')).toHaveText(names);
  await expect(page.locator('.strip .cut')).toHaveCount(8);
  const labels = names.flatMap((name) => GAME_TOPICS.find((t) => t.name === name)!.labels);
  for (const card of await page.locator('.strip .cut span').allTextContents()) {
    expect(labels).toContain(card.toLocaleLowerCase('uk-UA'));
  }
  const saved = await order(page);
  await page.reload();
  await expect(page.locator('.column strong')).toHaveText(names);
  expect(await order(page)).toEqual(saved);
  expect(await brokenWords(page.locator('.categories'))).toEqual([]);
  await checkPrint(page, 1);
});

test('sorting: animals under food and toys are named and not printed', async ({ page }) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Сортування', exact: true }).click();
  await page.getByLabel('Що сортувати').selectOption({ label: 'Мої категорії й малюнки' });
  const print = page.getByRole('button', { name: 'Друкувати' });
  await expect(print).toBeEnabled();
  await page.getByLabel('Замінити малюнки набором').selectOption({ label: 'Тварини' });
  await page.getByRole('button', { name: 'Застосувати' }).click();
  await expect(page.locator('.hint')).toContainText('не підходять до жодної категорії: кіт');
  await expect(print).toBeDisabled();
  await page.getByLabel('Категорія 2', { exact: true }).fill('Тварини');
  await expect(page.locator('.print-sheet')).toHaveCount(1);
  await expect(print).toBeEnabled();
});

test('sorting: settings stored before the topics open with the own columns', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('vs.activities.v1')) return;
    const names = ['Напої', 'Солоне', 'Одяг'];
    localStorage.setItem(
      'vs.activities.v1',
      JSON.stringify({ kind: 'sort', categories: names.map((name) => ({ name, image: null })) }),
    );
  });
  await page.goto('/activities');
  await expect(page.locator('.column strong')).toHaveText(['Напої', 'Солоне']);
  await expect(page.getByLabel('Категорія 1', { exact: true })).toHaveValue('Напої');
});

test('find the same prints one target among five options in each row', async ({ page }) => {
  await start(page, 'Знайди такий самий');
  await page.getByLabel('Варіантів у рядку').selectOption({ label: '5' });
  await page.getByLabel('Кількість рядків').selectOption({ label: '6' });
  await page.getByLabel('Підписи під малюнками').check();
  await expect(page.locator('.find')).toHaveCount(6);
  for (const row of await page.locator('.find').all()) {
    const [target, ...choices] = await row
      .locator('img')
      .evaluateAll((images) =>
        images.map((img) => img.closest('app-activity-picture')!.getAttribute('data-symbol')),
      );
    expect(choices).toHaveLength(5);
    expect(choices.filter((item) => item === target)).toHaveLength(1);
  }
  await checkPrint(page, 1);
});

test('insufficient pictures disable printing, and the picker restores a usable sheet', async ({
  page,
}) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Очистити', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Друкувати' })).toBeDisabled();
  await page.getByRole('button', { name: 'Додати малюнок' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByLabel('Підпис під символом').fill('Напій');
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(page.getByRole('button', { name: 'Прибрати «Напій»' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Прибрати «Напій»' })).toBeVisible();
  await page.getByLabel('Замінити малюнки набором').selectOption('food');
  await page.getByRole('button', { name: 'Застосувати' }).click();
  await expect(page.getByRole('button', { name: 'Друкувати' })).toBeEnabled();
});

test('navigation and worksheet preview fit phone and tablet widths in high contrast', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('vs-ua-theme', 'contrast'));
  await page.goto('/');
  await page.getByRole('link', { name: 'Завдання' }).click();
  await expect(page.locator('.print-sheet')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 360, 640, 781, 801, 880, 960, 1024, 1100, 1151]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => horizontalOverflow(page), { message: String(width) }).toBe(0);
    await expect
      .poll(
        () =>
          page
            .locator(
              '.main-nav > a:visible, .nav-more-trigger:visible, .theme-trigger, .print-sheet',
            )
            .evaluateAll((elements) =>
              elements.every((el) => el.getBoundingClientRect().right <= innerWidth + 1),
            ),
        { message: String(width) },
      )
      .toBe(true);
  }
  await checkPrint(page, 1);
});

test('uses the app letter case and opens the print dialog for the current worksheet', async ({
  page,
}) => {
  await page.goto('/settings');
  await page.getByLabel('Великі чи малі літери').selectOption('upper');
  await page.getByRole('button', { name: 'Зберегти налаштування' }).click();
  await expect(page.getByText('Налаштування збережено.')).toBeVisible();
  await page.getByRole('link', { name: 'Завдання' }).click();
  await expect(page.locator('.worksheet h2')).toHaveText('ЗНАЙДИ ПАРУ');
  await page.getByLabel('Праворуч лише слова').check();
  const word = page.locator('.pair strong').first();
  await expect(word).toHaveText(/^[А-ЯІЇЄҐ]+$/u);
  await page.evaluate(() => {
    window.print = () => {
      document.title = 'Друк завдання';
    };
  });
  await page.getByRole('button', { name: 'Друкувати' }).click();
  await expect(page).toHaveTitle('Друк завдання');
});

/** A4 in CSS pixels at 96 dpi. */
const A4 = { width: (210 * 96) / 25.4, height: (297 * 96) / 25.4 };

/** What every printed worksheet must satisfy, whatever its type. */
async function checkSheets(page: Page, count: number) {
  const sheets = page.locator('.print-sheet');
  await expect(sheets).toHaveCount(count);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.controls')).toBeHidden();
  await expect(page.locator('.toolbar')).toBeHidden();
  await expect(sheets).toHaveCount(count);
  await page.evaluate(async () => {
    await document.fonts.load('400 16px Andika', 'абвгґдеєжзиіїйклмнопрстуфхцчшщьюя');
    await document.fonts.ready;
  });
  for (const sheet of await sheets.all()) {
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(sheet.locator('.attribution-text')).toContainText('ARASAAC');
    const fit = await sheet.evaluate((el) => {
      const body = el.querySelector('.sheet-body')!;
      const worksheet = el.querySelector('.worksheet')!;
      const box = el.getBoundingClientRect();
      const inner = body.getBoundingClientRect();
      return {
        width: box.width,
        height: box.height,
        overflowBody:
          body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1,
        overflowSheet:
          worksheet.scrollHeight > worksheet.clientHeight + 1 ||
          worksheet.scrollWidth > worksheet.clientWidth + 1,
        // Everything drawn on the sheet stays inside its printable area.
        outside: [...worksheet.querySelectorAll('img, svg, figure, .trace-row')].filter((item) => {
          const rect = item.getBoundingClientRect();
          return (
            rect.left < inner.left - 1 ||
            rect.right > inner.right + 1 ||
            rect.top < inner.top - 1 ||
            rect.bottom > inner.bottom + 1
          );
        }).length,
      };
    });
    // One sheet is one A4 page: not wider, and not taller (that would print a second page).
    expect(fit.width).toBeLessThanOrEqual(A4.width + 1);
    expect(fit.height).toBeLessThanOrEqual(A4.height + 1);
    expect(fit.overflowBody).toBe(false);
    expect(fit.overflowSheet).toBe(false);
    expect(fit.outside).toBe(0);
  }
}

async function imagesLoaded(page: Page, selector: string) {
  await expect
    .poll(() =>
      page
        .locator(selector)
        .evaluateAll((images) =>
          images.every((image) => (image as HTMLImageElement).naturalWidth > 0),
        ),
    )
    .toBe(true);
}

test('colouring pages: outline pictures, labels, sheets per page, saved settings and print', async ({
  page,
}) => {
  const outlines: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('color=false')) outlines.push(request.url());
  });
  await start(page, 'Розмальовка');
  await expect(page.getByText('Особисті фото не можна перетворити на контур')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Перемішати ще раз' })).toHaveCount(0);

  await page.getByLabel('Малюнків на аркуші').selectOption({ label: '4' });
  await page.getByLabel('Кількість малюнків').selectOption({ label: '8' });
  await expect(page.locator('.colour figure')).toHaveCount(8);
  await expect(page.locator('.print-sheet')).toHaveCount(2);
  await expect(page.locator('h2.no-print')).toContainText('2 арк.');

  // Every picture is the black-and-white version served by ARASAAC.
  const lines = page.locator('app-line-art');
  await expect(lines).toHaveCount(8);
  await expect(page.locator('app-line-art[data-line-art="api"]')).toHaveCount(8);
  expect(
    await lines.locator('img').evaluateAll((images) =>
      images.every((image) => {
        const url = new URL((image as HTMLImageElement).src);
        return (
          url.hostname === 'api.arasaac.org' &&
          url.searchParams.get('color') === 'false' &&
          image.getAttribute('crossorigin') === 'anonymous'
        );
      }),
    ),
  ).toBe(true);
  await imagesLoaded(page, '.colour img');
  expect(outlines.length).toBeGreaterThanOrEqual(8);

  // Labels: plain by default, outlined or none on request.
  await expect(page.locator('.colour figcaption')).toHaveCount(8);
  await expect(page.locator('.colour figcaption.outline')).toHaveCount(0);
  await page
    .getByLabel('Підпис під малюнком')
    .selectOption({ label: 'Підпис контуром (можна розфарбувати)' });
  await expect(page.locator('.colour figcaption.outline')).toHaveCount(8);
  await expect(page.locator('.colour figcaption').first()).not.toHaveCSS(
    '-webkit-text-stroke-width',
    '0px',
  );
  await page.getByLabel('Підпис під малюнком').selectOption({ label: 'Без підпису' });
  await expect(page.locator('.colour figcaption')).toHaveCount(0);
  await page.getByLabel('Підпис під малюнком').selectOption({ label: 'Звичайний підпис' });

  for (const [perPage, sheets] of [
    ['1', 8],
    ['2', 4],
    ['4', 2],
  ] as const) {
    await page.getByLabel('Малюнків на аркуші').selectOption({ label: perPage });
    await expect(page.locator('.print-sheet')).toHaveCount(sheets);
    await expect(page.locator('.colour figure')).toHaveCount(8);
  }

  await page.getByLabel('Малюнків на аркуші').selectOption({ label: '2' });
  await page.reload();
  await expect(page.getByLabel('Малюнків на аркуші')).toHaveValue(/2/);
  await expect(page.locator('.print-sheet')).toHaveCount(4);
  await imagesLoaded(page, '.colour img');
  const preview = await page
    .locator('.colour figcaption')
    .evaluateAll((items) => items.map((item) => item.textContent?.trim()));
  await checkSheets(page, 4);
  expect(
    await page
      .locator('.colour figcaption')
      .evaluateAll((items) => items.map((item) => item.textContent?.trim())),
  ).toEqual(preview);
  // The outlines are big: at least half the width of the sheet at two per page.
  expect(
    await page
      .locator('.colour img')
      .evaluateAll((images) => images.every((image) => image.getBoundingClientRect().width > 300)),
  ).toBe(true);
});

test('colouring pages outline the saved colour picture when the outline is missing, and retry', async ({
  page,
}) => {
  let offline = true;
  // Crisp coloured pictograms, like the real ones.
  await page.route('https://static.arasaac.org/**', (route) =>
    route.fulfill({
      body: COLOUR_PNG,
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  await page.route(
    (url) => url.hostname === 'api.arasaac.org' && url.searchParams.get('color') === 'false',
    (route) => (offline ? route.fulfill({ status: 404 }) : route.fallback()),
  );
  await start(page, 'Розмальовка');
  await page.getByLabel('Малюнків на аркуші').selectOption({ label: '4' });
  await expect(page.locator('app-line-art[data-line-art="filter"]')).toHaveCount(4);
  const images = page.locator('app-line-art img.fallback');
  await expect(images).toHaveCount(4);
  // An outline filter, not grey-scale: that would print coloured areas as black shapes.
  await expect(images.first()).toHaveCSS('filter', /url\(.*#vs-line-art.*\)/);
  await imagesLoaded(page, '.colour img');
  await checkSheets(page, 1);
  await page.emulateMedia({ media: 'screen' });

  // The coloured fixture (an orange disc, a dark blue square) comes out as outlines. A grey-scale
  // filter would print the square as a solid black shape.
  const shot = await images.first().screenshot();
  const dark = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + base64;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] < 300) count++;
    return count / (data.length / 4);
  }, shot.toString('base64'));
  expect(dark).toBeGreaterThan(0.005);
  expect(dark).toBeLessThan(0.12);

  // A visible note says so, and the button tries the outlines again.
  const note = page.locator('.outline-note');
  await expect(note).toBeVisible();
  await expect(note).toContainText('Контурну версію не вдалося завантажити');
  await expect(note).toContainText('4');
  offline = false;
  await note.getByRole('button', { name: 'Спробувати ще раз' }).click();
  await expect(page.locator('app-line-art[data-line-art="api"]')).toHaveCount(4);
  await expect(note).toHaveCount(0);
  await imagesLoaded(page, '.colour img');
});

test('photos cannot be coloured in: they are skipped, with a hint', async ({ page }) => {
  await start(page, 'Розмальовка');
  await page.getByRole('button', { name: 'Очистити', exact: true }).click();
  await page.getByRole('button', { name: 'Додати малюнок' }).click();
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
  await picker.getByLabel('Підпис під символом').fill('Моя мама');
  await picker.getByRole('button', { name: 'Зберегти і додати' }).click();
  await expect(picker).toBeHidden();
  // Only a photo: nothing to colour.
  await expect(page.locator('.hint')).toContainText('лише з піктограмами ARASAAC');
  await expect(page.getByRole('button', { name: 'Друкувати' })).toBeDisabled();
  // With a pictogram as well, the photo is left out and the sheet says how many.
  await page.getByLabel('Замінити малюнки набором').selectOption('food');
  await page.getByRole('button', { name: 'Застосувати' }).click();
  await page.getByRole('button', { name: 'Додати малюнок' }).click();
  await picker.getByRole('tab', { name: 'Мої фото' }).click();
  await picker.getByRole('button', { name: /Моя мама/ }).click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(page.getByText(/Фото в розмальовку не потрапляють/)).toBeVisible();
  await expect(page.locator('.hint')).toContainText('Фото пропущено');
  await expect(page.locator('.colour figcaption', { hasText: 'Моя мама' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Друкувати' })).toBeEnabled();
});

/** Every letter of every row, with its tails and accents, must lie inside its ruled row. */
async function checkInk(page: Page) {
  const problems = await page.evaluate(async () => {
    await document.fonts.ready;
    const found: string[] = [];
    for (const svg of document.querySelectorAll<SVGSVGElement>('.trace-row svg')) {
      const [, , width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number);
      const word = svg.getAttribute('aria-label');
      const cap = Number(svg.dataset['cap']);
      if (cap < 9) found.push(`${word}: capitals ${cap} mm`);
      const baseline = Number(svg.dataset['baseline']);
      let previous = 0;
      for (const slot of svg.querySelectorAll<SVGGElement>('.model, .copy')) {
        const x = slot.transform.baseVal.consolidate()!.matrix.e;
        // The line is up to 0.17 of the capital height thick.
        const pen = slot.classList.contains('model') ? cap * 0.045 : cap * 0.085;
        const box = slot.getBBox();
        const left = x + box.x - pen;
        const right = x + box.x + box.width + pen;
        const top = baseline + box.y - pen;
        const bottom = baseline + box.y + box.height + pen;
        if (top < 0 || bottom > height || left < previous || right > width) {
          found.push(
            `${word}: ${top.toFixed(1)}..${bottom.toFixed(1)} of ${height.toFixed(1)}, ${left.toFixed(1)}..${right.toFixed(1)} of ${width.toFixed(1)}`,
          );
        }
        previous = right;
      }
    }
    return found;
  });
  expect(problems).toEqual([]);
}

/** The words of the solid models, line by line. */
function modelTexts(page: Page) {
  return page
    .locator('.trace-row svg:has(.model)')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('aria-label')!));
}

const WORDS = 'мама\nґанок\nп’ять\nїжак\nщука\nбудинок\nцибуля\nЮрій\nвдячний\nдощ\nєнот';

test('tracing: typed words on school ruling, copies, options, saved settings and print', async ({
  page,
}) => {
  await start(page, 'Пиши по пунктиру');
  await page.getByLabel(/^Слова/).fill(WORDS);
  await page.getByLabel('Показувати малюнок').uncheck();
  // 11 words on 5 lines per sheet: three sheets.
  await expect(page.locator('.print-sheet')).toHaveCount(3);
  const rows = page.locator('.trace-row');
  await expect(rows).toHaveCount(11);
  await expect(page.locator('.trace-row app-activity-picture')).toHaveCount(0);
  await expect(page.locator('.worksheet h2').first()).toHaveText('Пиши по пунктиру');
  const row = rows.first();
  const word = (index: number) => rows.nth(index).getByRole('img').last();
  // One solid model, then two copies, on a three-line ruling.
  await expect(row.locator('.model')).toHaveCount(1);
  await expect(row.locator('.copy')).toHaveCount(2);
  await expect(word(0)).toHaveAccessibleName('мама');
  await expect(row.locator('line.top, line.middle, line.base')).toHaveCount(3);
  await expect(word(1)).toHaveAccessibleName('ґанок');
  await expect(word(2)).toHaveAccessibleName('п’ять');
  // One dashed line per stroke, with a dot at the start of every letter; the model is solid.
  await expect(row.locator('.copy path').first()).not.toHaveCSS('stroke-dasharray', 'none');
  await expect(row.locator('.copy path').first()).toHaveCSS('fill', 'none');
  await expect(row.locator('.copy').first().locator('.start')).toHaveCount(4);
  await expect(row.locator('.model path').first()).toHaveCSS('stroke-dasharray', 'none');
  await expect(row.locator('.model .start')).toHaveCount(0);

  // «мама» has room for two copies in large letters and for three in medium ones.
  await page.getByLabel('Копій для обведення').selectOption({ label: '4' });
  await expect(row.locator('.copy')).toHaveCount(2);
  await expect(page.locator('.hint')).toContainText('копій менше');
  await page.getByLabel('Розмір літер').selectOption({ label: 'Середні' });
  await expect(row.locator('.copy')).toHaveCount(3);
  await page.getByLabel('Розмір літер').selectOption({ label: 'Великі' });
  await page.getByLabel('Копій для обведення').selectOption({ label: '2' });

  await page.getByLabel('Вигляд копій').selectOption({ label: 'Суцільний контур' });
  await expect(row.locator('.copy path').first()).toHaveCSS('stroke-dasharray', 'none');
  await expect(row.locator('.copy .start')).toHaveCount(0);
  await page.getByLabel('Вигляд копій').selectOption({ label: 'Пунктир' });

  // Letter size and lines per sheet depend on each other.
  const lines = page.getByLabel('Рядків на аркуші');
  await expect(lines.locator('option')).toHaveText(['3', '4', '5', '6', '7', '8']);
  await lines.selectOption({ label: '8' });
  await expect(page.locator('.print-sheet')).toHaveCount(2);
  await page.getByLabel('Розмір літер').selectOption({ label: 'Середні' });
  await expect(lines.locator('option')).toContainText(['10', '12']);
  await lines.selectOption({ label: '12' });
  await expect(page.locator('.print-sheet')).toHaveCount(1);
  await page.getByLabel('Розмір літер').selectOption({ label: 'Великі' });
  await expect(lines).toHaveValue(/8/);
  await lines.selectOption({ label: '6' });
  await expect(page.locator('.print-sheet')).toHaveCount(2);

  // Letter case: the worksheet's own choice, or the app setting.
  await page.getByLabel('Великі чи малі літери').selectOption({ label: 'ВЕЛИКІ літери' });
  await expect(word(0)).toHaveAccessibleName('МАМА');
  expect(await modelTexts(page)).toContain('ЮРІЙ');
  await page.getByLabel('Великі чи малі літери').selectOption({ label: 'малі літери' });
  await expect(word(7)).toHaveAccessibleName('юрій');
  await page.getByLabel('Великі чи малі літери').selectOption({ label: 'Як у налаштуваннях' });
  await expect(word(7)).toHaveAccessibleName('Юрій');

  await page.reload();
  await expect(page.getByLabel(/^Слова/)).toHaveValue(WORDS);
  await expect(page.getByLabel('Рядків на аркуші')).toHaveValue(/6/);
  await expect(page.getByLabel('Показувати малюнок')).not.toBeChecked();
  await expect(page.locator('.print-sheet')).toHaveCount(2);

  const preview = await modelTexts(page);
  await checkSheets(page, 2);
  expect(await modelTexts(page)).toEqual(preview);
  await checkInk(page);
});

test('tracing keeps every letter inside the ruled line at both sizes', async ({ page }) => {
  await start(page, 'Пиши по пунктиру');
  await page
    .getByLabel(/^Слова/)
    .fill(
      'бвдйїрущцЦЙЇ\nДЩУРЦЙ\nзв’язок\nсиньо-жовтий\nьюя\nґ’є\n01-02-2026\n1234567890\n10-11-12',
    );
  for (const [size, rows] of [
    ['Великі', '4'],
    ['Середні', '10'],
    ['Середні', '3'],
  ]) {
    await page.getByLabel('Розмір літер').selectOption({ label: size });
    await page.getByLabel('Рядків на аркуші').selectOption({ label: rows });
    for (const letterCase of ['малі літери', 'ВЕЛИКІ літери']) {
      await page.getByLabel('Великі чи малі літери').selectOption({ label: letterCase });
      await expect(page.locator('.trace-row').first()).toBeVisible();
      await checkInk(page);
    }
  }
  await page.getByLabel('Великі чи малі літери').selectOption({ label: 'Як у налаштуваннях' });
  await checkSheets(page, 4);
  await checkInk(page);
});

test('tracing writes the labels of the chosen pictures next to the pictures', async ({ page }) => {
  await page.goto('/settings');
  await page.getByLabel('Великі чи малі літери').selectOption('upper');
  await page.getByRole('button', { name: 'Зберегти налаштування' }).click();
  await expect(page.getByText('Налаштування збережено.')).toBeVisible();
  await page.getByRole('link', { name: 'Завдання' }).click();
  await page.getByRole('button', { name: 'Пиши по пунктиру', exact: true }).click();
  await page.getByLabel('Замінити малюнки набором').selectOption('food');
  await page.getByRole('button', { name: 'Застосувати' }).click();
  await page.getByLabel('Що писати').selectOption('pictures');
  await page.getByLabel('Кількість малюнків').selectOption({ label: '6' });
  await page.getByLabel('Рядків на аркуші').selectOption({ label: '3' });
  // Six labels; the copy of a long one takes a line of its own.
  await expect(page.locator('.trace-row .model')).toHaveCount(6);
  await expect(page.locator('.trace-row')).toHaveCount(7);
  await expect(page.locator('.print-sheet')).toHaveCount(3);
  await expect(page.locator('.trace-row app-activity-picture')).toHaveCount(6);
  // The app letter case (upper) is the default.
  const models = await modelTexts(page);
  expect(models.every((word) => word === word.toLocaleUpperCase('uk-UA'))).toBe(true);
  await imagesLoaded(page, '.trace-row img');
  await checkSheets(page, 3);
  await checkInk(page);
  await page.emulateMedia({ media: 'screen' });
  await page.getByLabel('Показувати малюнок').uncheck();
  await expect(page.locator('.trace-row app-activity-picture')).toHaveCount(0);
  await expect(page.locator('.trace-row .model')).toHaveCount(6);
});

test('tracing: a typed word that matches a picture label shows that picture', async ({ page }) => {
  await start(page, 'Пиши по пунктиру');
  const label = (await page.locator('.thumb span:not(.cross)').first().innerText()).trim();
  await page.getByLabel(/^Слова/).fill(label + '\nмама');
  // A long label may take two lines; its picture stands beside the first one.
  await expect(page.locator('.trace-row').last().getByRole('img')).toHaveAccessibleName('мама');
  await expect(page.locator('.trace-row app-activity-picture')).toHaveCount(1);
  await expect(page.locator('.trace-row').first().locator('app-activity-picture')).toHaveCount(1);
  await imagesLoaded(page, '.trace-row img');
  await checkSheets(page, 1);
});

test('tracing explains what is missing, and offers fewer copies for long words', async ({
  page,
}) => {
  await start(page, 'Пиши по пунктиру');
  const print = page.getByRole('button', { name: 'Друкувати' });
  await page.getByLabel(/^Слова/).fill('?! *** ...');
  await expect(page.locator('.hint')).toContainText('Впишіть хоча б одне слово');
  await expect(print).toBeDisabled();
  await page.getByLabel(/^Слова/).fill('ш'.repeat(24));
  await expect(page.locator('.hint')).toContainText('не вміщується');
  await expect(page.locator('.hint')).not.toContainText('зменште');
  await expect(print).toBeDisabled();
  // An entry over the limit is reported, never cut short.
  await page.getByLabel(/^Слова/).fill('мама\n' + 'в'.repeat(25));
  await expect(page.locator('.hint')).toContainText('довший за 24');
  await expect(print).toBeDisabled();
  // Words past the twelfth are named in a note.
  await page
    .getByLabel(/^Слова/)
    .fill(Array.from({ length: 14 }, (_, i) => 'а'.repeat(i + 1)).join('\n'));
  await expect(page.locator('.hint')).toContainText('перших 12 слів, ще 2');
  await expect(page.locator('.trace-row .model')).toHaveCount(12);
  await expect(print).toBeEnabled();
  await page.getByLabel(/^Слова/).fill('мама\nперевзутися');
  await page.getByLabel('Копій для обведення').selectOption({ label: '4' });
  await expect(page.locator('.hint')).toContainText('копій менше');
  await expect(page.locator('.trace-row').nth(0).locator('.copy')).toHaveCount(1);
  // The copy of a long word stands under its model.
  await expect(page.locator('.trace-row').nth(1).locator('.model, .copy')).toHaveClass('model');
  await expect(page.locator('.trace-row').nth(2).locator('.model, .copy')).toHaveClass('copy');
  await expect(print).toBeEnabled();
  await checkSheets(page, 1);
  await checkInk(page);
});

test('tracing: the width table matches the real Andika letters, digits and punctuation', async ({
  page,
}) => {
  await page.goto('/activities');
  const table = [...TRACING_ADVANCES];
  const measured = await page.evaluate(async (entries) => {
    const chars = entries.map(([ch]) => ch).join('');
    await document.fonts.load('400 1000px Andika', chars);
    await document.fonts.ready;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('font-family', 'Andika');
    text.setAttribute('font-weight', '400');
    text.setAttribute('font-size', '1000');
    svg.append(text);
    document.body.append(svg);
    const result: Record<string, number> = {};
    for (const [ch] of entries) {
      // A no-break space keeps the width of the space: SVG would collapse a plain one.
      text.textContent = ch === ' ' ? '\u00a0' : ch;
      result[ch] = text.getComputedTextLength();
    }
    svg.remove();
    return result;
  }, table);
  const wrong = table
    .filter(([ch, units]) => Math.abs(measured[ch] - units) > 1)
    .map(([ch, units]) => `${ch}: table ${units}, font ${measured[ch].toFixed(1)}`);
  expect(wrong).toEqual([]);
});

test('tracing: dates and numbers with hyphens stay inside the line', async ({ page }) => {
  await start(page, 'Пиши по пунктиру');
  await page.getByLabel(/^Слова/).fill('01-02-2026\n1234567890\n12-12-12\n2026');
  await page.getByLabel('Копій для обведення').selectOption({ label: '4' });
  await page.getByLabel('Показувати малюнок').uncheck();
  await expect(page.locator('.trace-row .model')).toHaveCount(4);
  await checkInk(page);
  await page.getByLabel('Показувати малюнок').check();
  await checkInk(page);
});

test('tracing: long labels of a card set are wrapped, in capitals too', async ({ page }) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Пиши по пунктиру', exact: true }).click();
  await page.getByLabel('Замінити малюнки набором').selectOption('requests');
  await page.getByRole('button', { name: 'Застосувати' }).click();
  await page.getByLabel('Що писати').selectOption('pictures');
  await page.getByLabel('Кількість малюнків').selectOption({ label: '12' });
  const print = page.getByRole('button', { name: 'Друкувати' });
  for (const letterCase of ['малі літери', 'ВЕЛИКІ літери']) {
    await page.getByLabel('Великі чи малі літери').selectOption({ label: letterCase });
    await expect(print).toBeEnabled();
    await expect(page.locator('.hint').filter({ hasText: 'не вміщується' })).toHaveCount(0);
    const texts = await modelTexts(page);
    expect(texts.join(' ').toLocaleLowerCase('uk-UA')).toContain('мені потрібна перерва');
    // The phrase is on more than one line, and its picture only beside the first.
    expect(texts.length).toBeGreaterThan(12);
    await checkInk(page);
  }
  await page.getByLabel('Показувати малюнок').uncheck();
  await expect(print).toBeEnabled();
  await checkInk(page);
});

test('tracing: the instruction fits the look of the copies', async ({ page }) => {
  await start(page, 'Пиши по пунктиру');
  await expect(page.locator('.worksheet header p').first()).toHaveText(
    'Обведи слово по пунктиру. Починай кожну літеру від крапки.',
  );
  await page.getByLabel('Вигляд копій').selectOption({ label: 'Суцільний контур' });
  await expect(page.locator('.worksheet header p').first()).toHaveText(
    'Веди олівець усередині літер.',
  );
  await expect(page.getByText('До 12 слів, кожне — до 24 символів')).toBeVisible();
});

test('sequencing: choose built-in sequence, shuffle, toggle options, answer key and print', async ({
  page,
}) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Послідовність', exact: true }).click();
  await expect(page.locator('.worksheet h2').first()).toHaveText('Мию руки');
  await expect(page.locator('.sequence-slot')).toHaveCount(4);
  await expect(page.locator('.sequence-slot .slot-number')).toHaveText(['1', '2', '3', '4']);
  await expect(page.locator('.sequence-card.cut')).toHaveCount(4);
  await expect(page.locator('.crop-mark')).toHaveCount(4);

  // Cards are shuffled and never in 1..N identity order.
  const cardOrder = () =>
    page
      .locator('.sequence-card')
      .evaluateAll((cards) => cards.map((card) => Number(card.getAttribute('data-card'))));
  const firstOrder = await cardOrder();
  expect(firstOrder).not.toEqual([1, 2, 3, 4]);
  expect([...firstOrder].sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);

  // Shuffling again changes the cut-out order while keeping it non-identity.
  await page.getByRole('button', { name: 'Перемішати ще раз' }).click();
  await expect.poll(cardOrder).not.toEqual(firstOrder);
  expect(await cardOrder()).not.toEqual([1, 2, 3, 4]);

  // Switch to a 6-step built-in sequence.
  await page
    .getByRole('combobox', { name: 'Послідовність' })
    .selectOption({ label: 'Печу печиво (6 кроків)' });
  await expect(page.locator('.worksheet h2').first()).toHaveText('Печу печиво');
  await expect(page.locator('.sequence-slot')).toHaveCount(6);
  await expect(page.locator('.sequence-card.cut')).toHaveCount(6);
  expect(await cardOrder()).not.toEqual([1, 2, 3, 4, 5, 6]);

  // Show/hide labels and numbers on cut-out cards.
  await expect(page.locator('.sequence-card .card-number')).toHaveCount(0);
  await page.getByLabel('Номери на картках').check();
  await expect(page.locator('.sequence-card .card-number')).toHaveCount(6);
  await expect(page.locator('.sequence-card app-activity-picture span')).toHaveCount(6);
  await page.getByLabel('Підписи під малюнками').uncheck();
  await expect(page.locator('.sequence-card app-activity-picture span')).toHaveCount(0);
  await page.getByLabel('Підписи під малюнками').check();

  // Enable answer-key page and switch to medium (single-strip) size.
  await page.getByLabel('Аркуш із відповідями').check();
  await expect(page.locator('.print-sheet')).toHaveCount(2);
  await expect(page.locator('h2.no-print')).toContainText('2 арк.');
  await expect(page.locator('.sequence-answer .card-number')).toHaveText([
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
  ]);
  await page.getByLabel('Розмір карток').selectOption('medium');

  const savedOrder = await cardOrder();
  await page.reload();
  await expect(page.locator('.worksheet h2').first()).toHaveText('Печу печиво');
  await expect(page.locator('.print-sheet')).toHaveCount(2);
  await expect(page.getByLabel('Номери на картках')).toBeChecked();
  await expect(page.getByLabel('Аркуш із відповідями')).toBeChecked();
  await expect(page.getByLabel('Розмір карток')).toHaveValue('medium');
  expect(await cardOrder()).toEqual(savedOrder);

  await imagesLoaded(page, '.sequence img');
  await checkSheets(page, 2);
  await page.emulateMedia({ media: 'screen' });

  // Also verify large size with 6 steps fits A4 without overflow.
  await page.getByLabel('Розмір карток').selectOption('large');
  await checkSheets(page, 2);
});

test('sequencing: every card has the same dashed cut line, on the answer key too', async ({
  page,
}) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Послідовність', exact: true }).click();
  await page.getByLabel('Аркуш із відповідями').check();
  await page.emulateMedia({ media: 'print' });
  for (const selector of ['.sequence-card', '.sequence-answer']) {
    await expect(page.locator(selector)).toHaveCount(4);
    const lines = await page.locator(selector).evaluateAll((cards) =>
      cards.map((card) => {
        const { borderStyle, borderWidth, borderColor } = getComputedStyle(card);
        return [borderStyle, borderWidth, borderColor].join(' ');
      }),
    );
    expect(new Set(lines).size).toBe(1);
    expect(lines[0]).toMatch(/^dashed /);
  }
});

test('sequencing: teacher builds a custom sequence with the picture picker', async ({ page }) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Послідовність', exact: true }).click();
  await page.getByLabel('Джерело кроків').selectOption('custom');
  await expect(page.locator('.hint')).toContainText('щонайменше 2 кроки');
  await expect(page.getByRole('button', { name: 'Друкувати' })).toBeDisabled();

  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  for (const [query, label] of [
    ['яблуко', 'взяти яблуко'],
    ['мити руки', 'помити яблуко'],
    ['їсти', 'з’їсти яблуко'],
  ]) {
    await page.getByRole('button', { name: '+ Додати крок' }).click();
    await picker.getByRole('searchbox').fill(query);
    await picker.locator('[data-tile^="search:"]').first().click();
    await picker.getByLabel('Підпис під символом').fill(label);
    await picker.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(picker).toBeHidden();
  }

  await expect(page.getByRole('button', { name: 'Друкувати' })).toBeEnabled();
  await expect(page.locator('.sequence-slot')).toHaveCount(3);
  await expect(page.locator('.sequence-card.cut')).toHaveCount(3);

  // Reorder step 2 up and verify answer key reflects the new order across reload.
  await page.getByRole('button', { name: 'Перемістити крок 2 вище' }).click();
  await page.getByLabel('Аркуш із відповідями').check();
  await expect(page.locator('.sequence-answer app-activity-picture span')).toHaveText([
    'помити яблуко',
    'взяти яблуко',
    'з’їсти яблуко',
  ]);
  await page.reload();
  await expect(page.locator('.sequence-answer app-activity-picture span')).toHaveText([
    'помити яблуко',
    'взяти яблуко',
    'з’їсти яблуко',
  ]);
  await imagesLoaded(page, '.sequence img');
  await checkSheets(page, 2);
});

test('connect: pictures on the left, shuffled words on the right, dots, answer key and print', async ({
  page,
}) => {
  await start(page, 'З’єднай лінією');
  await expect(page.locator('.worksheet h2').first()).toHaveText('З’єднай лінією');
  const rows = () => page.locator('.connect-picture').count();
  expect(await rows()).toBe(5);
  await expect(page.locator('.connect-word')).toHaveCount(5);
  // A clear dot at the start and at the end of every row, and no lines on the blank sheet.
  await expect(page.locator('.connect-lines .dot')).toHaveCount(10);
  await expect(page.locator('.connect-lines .answer')).toHaveCount(0);
  await expect(page.locator('.connect-lines')).toHaveAttribute('aria-hidden', 'true');
  // Words never come in the order of the pictures.
  const pictureWords = () =>
    page
      .locator('.connect-picture img')
      .evaluateAll((images) => images.map((image) => (image as HTMLImageElement).alt));
  const words = () => page.locator('.connect-word').allTextContents();
  const lowered = (list: string[]) => list.map((word) => word.toLocaleLowerCase('uk-UA'));
  expect(lowered(await words())).not.toEqual(lowered(await pictureWords()));
  expect(lowered(await words()).sort()).toEqual(lowered(await pictureWords()).sort());

  const original = await words();
  await page.getByRole('button', { name: 'Перемішати ще раз' }).click();
  await expect.poll(words).not.toEqual(original);
  expect(lowered(await words())).not.toEqual(lowered(await pictureWords()));

  // 3 to 6 rows.
  await page.getByLabel('Кількість малюнків').selectOption({ label: '3' });
  await expect(page.locator('.connect-picture')).toHaveCount(3);
  await page.getByLabel('Кількість малюнків').selectOption({ label: '6' });
  await expect(page.locator('.connect-word')).toHaveCount(6);
  await expect(page.getByLabel('Кількість малюнків').locator('option')).toHaveText([
    '3',
    '4',
    '5',
    '6',
  ]);

  // Word case, and the saved answer-key page.
  await page.getByLabel('Великі чи малі літери').selectOption({ label: 'ВЕЛИКІ літери' });
  const upper = await words();
  expect(upper.every((word) => word === word.toLocaleUpperCase('uk-UA'))).toBe(true);
  await page.getByLabel('Великі чи малі літери').selectOption({ label: 'малі літери' });
  const lower = await words();
  expect(lower.every((word) => word === word.toLocaleLowerCase('uk-UA'))).toBe(true);
  await page.getByLabel('Аркуш із відповідями').check();
  await expect(page.locator('.print-sheet')).toHaveCount(2);
  await expect(page.locator('h2.no-print')).toContainText('2 арк.');
  await expect(page.locator('.connect[data-key="true"] .answer')).toHaveCount(6);
  await expect(page.locator('.connect[data-key="true"] .connect-lines')).toHaveAttribute(
    'role',
    'img',
  );
  const saved = await words();
  await page.reload();
  await expect(page.getByLabel('Великі чи малі літери').locator('option:checked')).toHaveText(
    'малі літери',
  );
  await expect(page.getByLabel('Аркуш із відповідями')).toBeChecked();
  await expect(page.locator('.print-sheet')).toHaveCount(2);
  expect(await words()).toEqual(saved);

  await imagesLoaded(page, '.connect img');
  await checkSheets(page, 2);
  await page.emulateMedia({ media: 'screen' });
  for (const count of ['3', '4', '5']) {
    await page.getByLabel('Кількість малюнків').selectOption({ label: count });
    await checkSheets(page, 2);
    await page.emulateMedia({ media: 'screen' });
  }
});

test('connect: an answer line ends at the dot of the right word', async ({ page }) => {
  await start(page, 'З’єднай лінією');
  await page.getByLabel('Аркуш із відповідями').check();
  await imagesLoaded(page, '.connect img');
  const key = page.locator('.connect[data-key="true"]');
  const matches = await key.evaluate((el) => {
    const pictures = [...el.querySelectorAll('.connect-picture img')].map((i) =>
      (i as HTMLImageElement).alt.toLocaleLowerCase('uk-UA'),
    );
    const words = [...el.querySelectorAll('.connect-word')].map((w) =>
      (w.textContent ?? '').toLocaleLowerCase('uk-UA'),
    );
    const svg = el.querySelector('.connect-lines')!;
    const box = svg.getBoundingClientRect();
    const scale = box.height / 204;
    const dots = [...svg.querySelectorAll('.dot')];
    const rowOf = (y: number) => Math.round(y / scale / (204 / words.length) - 0.5);
    return [...svg.querySelectorAll('.answer')].map((line) => {
      const from = rowOf(Number(line.getAttribute('y1')) * scale);
      const to = rowOf(Number(line.getAttribute('y2')) * scale);
      return { picture: pictures[from], word: words[to], dots: dots.length };
    });
  });
  expect(matches).toHaveLength(5);
  expect(matches.every(({ picture, word }) => picture === word)).toBe(true);
});

test('connect: failed pictures block printing until removed', async ({ page }) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'З’єднай лінією', exact: true }).click();
  const print = page.getByRole('button', { name: 'Друкувати' });
  await expect(print).toBeEnabled();
  const url = await page.locator('.connect-picture img').first().getAttribute('src');
  await page.route(url!, (route) => route.abort());
  await page.reload();
  await expect(page.locator('.hint')).toContainText('Не завантажився малюнок «яблуко»');
  await expect(print).toBeDisabled();
  await page.locator('.pictures .thumb').first().click();
  await expect(print).toBeEnabled();
});

/** Counts calls of the print dialog. */
async function watchPrint(page: Page) {
  await page.addInitScript(() => {
    const win = window as unknown as { printed: number };
    win.printed = 0;
    window.print = () => win.printed++;
  });
  return () => page.evaluate(() => (window as unknown as { printed: number }).printed);
}

for (const kind of [
  'Знайди пару',
  'Лото',
  'Сортування',
  'Знайди такий самий',
  'Розмальовка',
  'Пиши по пунктиру',
  'Послідовність',
  'З’єднай лінією',
  'Моя робота',
]) {
  test(`missing pictures: «${kind}» names them, does not print, and tries again`, async ({
    page,
  }) => {
    let blocked = true;
    await page.route('https://*.arasaac.org/**', (route) =>
      blocked ? route.abort() : route.fallback(),
    );
    await page.goto('/activities');
    await page.getByRole('button', { name: kind, exact: true }).click();
    if (kind.startsWith('Пиши')) {
      await page.getByLabel('Що писати').selectOption({ label: 'Підписи малюнків зі списку' });
    }
    const print = page.getByRole('button', { name: 'Друкувати', exact: true });
    const hint = page.locator('.hint.missing');
    await expect(hint).toContainText(/Не завантажилися малюнки: «.+»/);
    await expect(print).toBeDisabled();
    await expect(print).toHaveAccessibleDescription(/Не завантажилися малюнки/);
    blocked = false;
    await hint.getByRole('button', { name: 'Спробувати ще раз' }).click();
    await expect(hint).toHaveCount(0);
    await expect(print).toBeEnabled();
    await expect(page.locator('.preview h2').first()).toBeFocused();
    await imagesLoaded(page, '.worksheet img');
  });
}

test('missing pictures: waits for slow ones, but not for ever', async ({ page }) => {
  await page.clock.install();
  const waiting: (() => void)[] = [];
  let hang = true;
  await page.route('https://static.arasaac.org/**', async (route) => {
    if (hang) await new Promise<void>((resolve) => waiting.push(resolve));
    return route.fallback();
  });
  await page.goto('/activities');
  const print = page.getByRole('button', { name: 'Друкувати', exact: true });
  await expect(page.locator('.preview h2').first()).toContainText('Завантажуємо малюнки…');
  await expect(print).toBeDisabled();
  await page.clock.runFor(10_000);
  await expect(page.locator('.hint.missing')).toContainText('Без малюнків це завдання не виконати');
  await expect(page.locator('.preview h2').first()).not.toContainText('Завантажуємо');
  // They arrive after all.
  hang = false;
  waiting.forEach((resolve) => resolve());
  await expect(page.locator('.hint.missing')).toHaveCount(0);
  await expect(print).toBeEnabled();
});

for (const kind of ['Знайди пару', 'Розмальовка']) {
  test(`missing pictures: «${kind}» asks again when a request never got an answer`, async ({
    page,
  }) => {
    await page.clock.install();
    let hang = true;
    // Never answered: the browser keeps these requests open.
    await page.route('https://*.arasaac.org/**', (route) =>
      hang ? new Promise<void>(() => undefined) : route.fallback(),
    );
    await page.goto('/activities');
    await page.getByRole('button', { name: kind, exact: true }).click();
    await expect(page.locator('.preview h2').first()).toContainText('Завантажуємо малюнки…');
    await page.clock.runFor(10_000);
    await page.clock.runFor(10_000);
    const hint = page.locator('.hint.missing');
    await expect(hint).toBeVisible();
    hang = false;
    await hint.getByRole('button', { name: 'Спробувати ще раз' }).click();
    await expect(hint).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Друкувати', exact: true })).toBeEnabled();
  });
}

test('missing pictures: words can stand in when the teacher says so', async ({ page }) => {
  const printed = await watchPrint(page);
  await page.route('https://*.arasaac.org/**', (route) => route.abort());
  await page.goto('/activities');
  const anyway = page.getByRole('button', { name: 'Друкувати без цих малюнків' });
  // Matching equal pictures makes no sense without them.
  await expect(page.locator('.hint.missing')).toContainText('не виконати');
  await expect(anyway).toHaveCount(0);

  await page.getByRole('button', { name: 'Послідовність', exact: true }).click();
  await expect(anyway).toBeVisible();
  await page.getByLabel('Підписи під малюнками').uncheck();
  await expect(anyway).toHaveCount(0);
  await expect(page.locator('.hint.missing')).toContainText('Підписи під малюнками');
  await page.getByLabel('Підписи під малюнками').check();
  expect(await printed()).toBe(0);
  await anyway.click();
  expect(await printed()).toBe(1);
  // No broken-image icons on the printed cards.
  await expect(page.locator('.sequence-card img').first()).toHaveCSS('visibility', 'hidden');
});

test('missing pictures: sorting takes others from the same topics', async ({ page }) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Сортування', exact: true }).click();
  const url = await page.locator('.strip img').first().getAttribute('src');
  const gone = await page.locator('.strip .cut span').first().textContent();
  await page.route(url!, (route) => route.abort());
  await page.reload();
  await expect(page.locator('.hint.missing')).toContainText('Не завантажився малюнок «' + gone);
  await page.getByRole('button', { name: 'Узяти інші малюнки' }).click();
  await expect(page.getByRole('button', { name: 'Друкувати', exact: true })).toBeEnabled();
  await expect(page.locator('.strip .cut')).toHaveCount(6);
  expect(await page.locator('.strip .cut span').allTextContents()).not.toContain(gone);
});

test('missing pictures: the message fits narrow screens', async ({ page }) => {
  await page.route('https://*.arasaac.org/**', (route) => route.abort());
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Сортування', exact: true }).click();
  await page.getByLabel('Кількість карток').selectOption({ label: '8' });
  await expect(page.getByRole('button', { name: 'Друкувати без цих малюнків' })).toBeVisible();
  for (const width of [320, 390, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  }
});

test('connect: prevent printing a custom label across adjacent rows', async ({ page }) => {
  await page.goto('/activities');
  await page.getByRole('button', { name: 'З’єднай лінією', exact: true }).click();
  await page.getByLabel('Кількість малюнків').selectOption({ label: '6' });
  await page.getByRole('button', { name: 'Додати малюнок' }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByLabel('Підпис під символом').fill('Дуже довгий підпис '.repeat(8));
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await expect(page.locator('.hint')).toContainText('Підпис не вміщується');
  const print = page.getByRole('button', { name: 'Друкувати' });
  await expect(print).toBeDisabled();
  await page.locator('.pictures .thumb').first().click();
  await expect(print).toBeEnabled();
});

test('on a phone the kind of worksheet comes before the actions; a wide screen has them on top', async ({
  page,
}) => {
  const kinds = page.getByRole('group', { name: 'Вид завдання' });
  const print = page.getByRole('button', { name: 'Друкувати', exact: true });
  /** The place on the screen and in the page agree, so the keyboard goes from top to bottom. */
  const expectOrder = async (first: Locator, second: Locator) => {
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    const later = await second.elementHandle();
    await expect
      .poll(() =>
        first.evaluate(
          (a, b) =>
            !!(a.compareDocumentPosition(b!) & Node.DOCUMENT_POSITION_FOLLOWING) &&
            a.getBoundingClientRect().bottom <= b!.getBoundingClientRect().top,
          later,
        ),
      )
      .toBe(true);
  };
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/activities');
    await expectOrder(kinds, print);
    // The first choice is there without scrolling.
    await expect(kinds.getByRole('button').first()).toBeInViewport({ ratio: 1 });
  }
  // The sheet is narrower than a wide screen: printing moves nothing and keeps the focus.
  await page.setViewportSize({ width: 1024, height: 768 });
  await expectOrder(print, kinds);
  await expect(print).toBeEnabled();
  await print.focus();
  await page.pdf({ format: 'A4' });
  await expect(print).toBeFocused();
  await expectOrder(print, kinds);

  // A turned tablet draws the row anew at its other place, and the focus goes along.
  await page.setViewportSize({ width: 768, height: 1024 });
  await expectOrder(kinds, print);
  await expect(print).toBeFocused();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expectOrder(print, kinds);
  await expect(print).toBeFocused();

  // Turned while the print preview is open: the row moves when the preview is closed.
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.emulateMedia({ media: 'screen' });
  await expectOrder(kinds, print);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectOrder(kinds, print);

  // A saved worksheet has no choice of the kind: its actions stay on top.
  await page.getByRole('button', { name: 'Зберегти завдання' }).click();
  await page.waitForURL(/\/activities\/[^/]+$/);
  await expectOrder(print, page.getByLabel('Назва завдання'));
  await expect(kinds).toHaveCount(0);
});
