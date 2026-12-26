import { seedChildren } from './children-helpers';
import { brokenWords, expect, horizontalOverflow, test } from './fixtures';

/** The pages a teacher works on. Those of a child's screen have their own layout tests. */
const PAGES = [
  '/',
  '/start',
  '/templates',
  '/templates/morning',
  '/board/one/edit',
  '/board/one/print',
  '/board/choice/edit',
  '/import',
  '/sets',
  '/sets/requests',
  '/sets/who-is-here',
  '/sets/check-schedule',
  '/talk',
  '/talk/ready/canteen',
  '/scales',
  '/scales/ready/emotions',
  '/shelter',
  '/shelter/print',
  '/passports',
  '/number-shapes',
  '/paper',
  '/syllables',
  '/keyrings',
  '/games',
  '/activities',
  '/stories',
  '/stories/ready/haircut',
  '/stories/ready/haircut/read',
  '/symbols',
  '/vocabulary',
  '/timer',
  '/kid/setup',
  '/settings',
  '/themes',
  '/about',
];
const GROUPS = 4;

test.use({ viewport: { width: 320, height: 640 } });

for (let group = 0; group < GROUPS; group++) {
  test(`320 px with 200 % text: no page scrolls sideways (${group + 1} of ${GROUPS})`, async ({
    page,
  }) => {
    test.slow();
    await seedChildren(page, {
      children: { m: 'Максим', s: 'Соня', t: 'Тимко' },
      pictures: { p1: 'чистити зуби' },
      boards: [
        { id: 'one', title: 'Ранок', child: 'm', symbols: ['p1'] },
        { id: 'choice', title: 'Вибір', type: 'choice', symbols: ['p1'] },
      ],
    });
    for (const url of PAGES.filter((_, i) => i % GROUPS === group)) {
      await page.goto(url);
      await expect(
        page.locator('main :is(h1, .board-title, app-print-sheet)').first(),
      ).toBeAttached();
      await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
      // Lists and pictures arrive a little later and can be what is too wide.
      await page.waitForLoadState('networkidle');
      await expect.poll(() => horizontalOverflow(page), { message: url }).toBe(0);
    }
  });
}

test('320 px with 200 % text: the number shapes and the timer keep their touch targets', async ({
  page,
}) => {
  await page.goto('/settings');
  const piece = page.locator('app-number-shape-panel .piece').first();
  await expect(piece).toBeVisible();
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  await expect.poll(() => horizontalOverflow(page)).toBe(0);
  for (const control of await piece.locator('input, button').all()) {
    const box = (await control.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(56);
  }
  await page.goto('/timer');
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  const minutes = page.getByRole('group', { name: 'Хвилини' });
  await expect.poll(() => horizontalOverflow(page)).toBe(0);
  const [less, value, more] = await Promise.all(
    [
      minutes.getByRole('button').first(),
      minutes.locator('output'),
      minutes.getByRole('button').last(),
    ].map(async (part) => (await part.boundingBox())!),
  );
  expect(Math.min(less.width, less.height, more.width, more.height)).toBeGreaterThanOrEqual(56);
  expect(value.x).toBeGreaterThanOrEqual(less.x + less.width);
  expect(value.x + value.width).toBeLessThanOrEqual(more.x);
});

test('320 px with 200 % text: the choices of the countdown and its paper strips fit', async ({
  page,
}) => {
  await page.goto('/timer');
  await page.getByRole('button', { name: 'Відлік без хвилин' }).click();
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  await expect(page.locator('app-count-strip')).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBe(0);
});

test('320 px with 200 % text: the sheet «Скільки днів до…» and its choices fit', async ({
  page,
}) => {
  await page.goto('/timer');
  await page.getByRole('button', { name: 'Скільки днів до…' }).click();
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  await expect(page.locator('app-days-until app-print-sheet')).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBe(0);
});

test('320 px with 200 % text: the words of the ready stories stay whole', async ({ page }) => {
  await page.goto('/stories');
  const tiles = page.locator('.template-tile .copy');
  await expect(tiles.first()).toBeVisible();
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  await expect.poll(() => brokenWords(tiles)).toEqual([]);
  await expect.poll(() => horizontalOverflow(page)).toBe(0);
});

test('a resized window fits the sheets again without an error of the observer', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const errors: string[] = ((window as unknown as { errors: string[] }).errors = []);
    window.addEventListener('error', ({ message }) => errors.push(message));
  });
  for (const [url, sheet] of [
    ['/sets/who-is-here', 'app-print-sheet, .print-sheet, .sheet'],
    ['/timer', 'app-count-strip'],
  ]) {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(url);
    if (url === '/timer') await page.getByRole('button', { name: 'Відлік без хвилин' }).click();
    await expect(page.locator(sheet).first()).toBeVisible();
    const fitted = () =>
      page.evaluate(() => {
        const root = document.documentElement;
        const gutter = 2.5 * parseFloat(getComputedStyle(root).fontSize);
        const room = ((root.clientWidth - gutter) * 25.4) / 96;
        return Math.abs(parseFloat(root.style.getPropertyValue('--screen-mm')) - room) < 0.1;
      });
    for (const width of [700, 500, 390, 320, 600, 900]) {
      await page.setViewportSize({ width, height: 768 });
      await expect.poll(fitted, { message: `${url} ${width}` }).toBe(true);
    }
    const errors = await page.evaluate(() => (window as unknown as { errors: string[] }).errors);
    expect(errors, url).toEqual([]);
  }
});

test('320 px with 200 % text: a long title hides neither the child in the undo bar nor itself on the child screen', async ({
  page,
}) => {
  const title = 'Дуже довга назва дошки про ранкові справи вдома перед школою';
  await seedChildren(page, {
    children: { m: 'Максим' },
    boards: [{ id: 'one', title, child: 'm', words: ['а'] }],
  });
  const enlarge = () => page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  await enlarge();
  await page.getByRole('button', { name: /^Інші дії/ }).click();
  await page.getByRole('button', { name: 'Видалити', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Видалити/ })
    .click();
  const note = page.locator('.has-undo .status-note');
  await expect(note).toHaveText(`Дошку «${title} — Максим» видалено.`);
  const whose = note.locator('.whose');
  expect(await whose.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  const [bar, part] = [(await note.boundingBox())!, (await whose.boundingBox())!];
  expect(part.y + part.height).toBeLessThanOrEqual(bar.y + bar.height + 1);

  await page.getByRole('button', { name: /^Повернути/ }).click();
  await expect(page.getByText('Дошку повернуто.')).toBeVisible();
  await page.goto('/kid/setup');
  await page.getByRole('button', { name: /^Додати дошку/ }).click();
  await enlarge();
  const texts = page.locator('.item-title, .option-title, .pick-btn');
  await expect.poll(() => brokenWords(texts)).toEqual([]);
  const spilled = () =>
    page
      .locator('.pick-btn')
      .evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth).length);
  await expect.poll(spilled).toBe(0);
  await expect.poll(() => horizontalOverflow(page)).toBe(0);
});
