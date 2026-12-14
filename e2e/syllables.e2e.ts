import { expect, horizontalOverflow, test } from './fixtures';

test('text is split into syllable buttons, styles switch and the text survives a reload', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  // An empty voice manifest avoids the fixture's 404.
  await page.route('**/audio/manifest.json', (route) => route.fulfill({ json: {} }));
  await page.goto('/syllables');
  await expect(page.getByRole('heading', { level: 1, name: 'Читання по складах' })).toBeVisible();
  const reading = page.getByRole('group', { name: 'Розбиття на склади' });
  await expect(reading.getByRole('button', { name: 'сві', exact: true })).toBeVisible();

  await page.getByLabel('Текст', { exact: true }).fill('Корова пасе траву.\nДіти грають.');
  const syllables = reading.locator('button.syllable');
  await expect(syllables).toHaveText([
    'Ко',
    'ро',
    'ва',
    'па',
    'се',
    'тра',
    'ву',
    'Ді',
    'ти',
    'гра',
    'ють',
  ]);
  // Line breaks in the text are kept, and a word is never split across lines.
  await expect(reading).toContainText('траву.\nДіти');
  const lines = await reading
    .locator('.word')
    .evaluateAll((words) =>
      words.map(
        (word) =>
          new Set(
            Array.from(
              word.querySelectorAll('button.syllable'),
              (b) => b.getBoundingClientRect().top,
            ),
          ).size,
      ),
    );
  expect(lines.every((count) => count === 1)).toBe(true);

  const choose = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await choose('Дефіси');
  await expect(reading).toHaveAttribute('data-style', 'hyphens');
  await expect(reading.locator('.hyphen').first()).toHaveText('-');
  // The hyphens are not part of what a screen reader says for a syllable.
  await expect(reading.getByRole('button', { name: 'Ко', exact: true })).toBeVisible();
  await choose('Дуги');
  await expect(reading).toHaveAttribute('data-style', 'arcs');
  await expect(syllables.first()).toHaveCSS('border-bottom-style', 'solid');
  await choose('Кольори');
  await expect(reading).toHaveAttribute('data-style', 'colours');
  const first = await syllables.nth(0).evaluate((el) => getComputedStyle(el).color);
  const second = await syllables.nth(1).evaluate((el) => getComputedStyle(el).color);
  expect(first).not.toBe(second);

  await choose('Дуже великий');
  await page.getByLabel('Великі літери').check();
  await expect(syllables.first()).toHaveCSS('text-transform', 'uppercase');
  await expect(reading.getByRole('button', { name: 'Прочитати слово «Корова»' })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Текст', { exact: true })).toHaveValue(
    'Корова пасе траву.\nДіти грають.',
  );
  await expect(reading).toHaveAttribute('data-style', 'colours');
  await expect(reading).toHaveAttribute('data-size', 'xl');
  await expect(page.getByLabel('Великі літери')).toBeChecked();
  await expect(page.getByRole('button', { name: 'Дуже великий', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-printed', 'yes');
  });
  await choose('Друкувати');
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes');
  expect(errors).toEqual([]);
});

test('activating a syllable or the speaker button highlights what was selected', async ({
  page,
}) => {
  await page.goto('/syllables');
  const reading = page.getByRole('group', { name: 'Розбиття на склади' });
  await reading.getByRole('button', { name: 'ма', exact: true }).first().press('Enter');
  await expect(reading.locator('.syllable.active')).toHaveCount(1);
  await reading.getByRole('button', { name: 'Прочитати слово «Сонце»' }).click();
  await expect(reading.locator('.syllable.active')).toHaveCount(2);
  await expect(reading.locator('.syllable.active')).toHaveCount(0);
});

test('reports unavailable Ukrainian speech after a tap', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', { value: undefined });
  });
  await page.goto('/syllables');
  const status = page.getByRole('status').filter({ hasText: 'Український голос недоступний.' });
  await expect(status).toHaveCount(0);
  await page.getByRole('button', { name: 'Ма', exact: true }).click();
  await expect(status).toBeVisible();
});

test('long text fits a 320 px phone in every size, and print shows only the text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/syllables');
  await page
    .getByLabel('Текст', { exact: true })
    .fill(
      'Електроенцефалографія.\n\n  Українська мова дуже гарна, коли вчитися читати по складах.',
    );
  for (const size of ['Середній', 'Великий', 'Дуже великий']) {
    await page.getByRole('button', { name: size, exact: true }).click();
    expect(await horizontalOverflow(page)).toBe(0);
    expect(
      await page.locator('.reading').evaluate((panel) => panel.scrollWidth - panel.clientWidth),
    ).toBe(0);
  }
  const firstWord = page.locator('.word').first();
  const speaker = firstWord.getByRole('button', { name: /^Прочитати слово/ });
  await speaker.scrollIntoViewIfNeeded();
  await expect(speaker).toBeInViewport({ ratio: 1 });
  expect(
    await firstWord
      .locator('button.syllable')
      .evaluateAll((buttons) => new Set(buttons.map((b) => b.getBoundingClientRect().top)).size),
  ).toBeGreaterThan(1);
  const positions = await page.locator('.word').evaluateAll(([first, second]) => ({
    gap: second.getBoundingClientRect().top - first.getBoundingClientRect().bottom,
    lineHeight: parseFloat(getComputedStyle(first).lineHeight),
  }));
  expect(positions.gap).toBeGreaterThanOrEqual(positions.lineHeight);
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByLabel('Текст', { exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Друкувати' })).toBeHidden();
  await expect(page.locator('button.speak').first()).toBeHidden();
  await expect(page.locator('button.syllable').first()).toBeVisible();
  const colours = await page
    .locator('button.syllable')
    .evaluateAll((buttons) => [0, 1].map((i) => getComputedStyle(buttons[i]).color));
  expect(colours).toEqual(['rgb(184, 51, 42)', 'rgb(31, 92, 153)']);
});
