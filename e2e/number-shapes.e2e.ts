import { expect, test } from './fixtures';

test('generate tasks and print at actual size with a separate answer key', async ({ page }) => {
  await page.goto('/number-shapes');
  await expect(page).toHaveTitle(/Числові фігури/);
  await page.getByLabel('Тип завдання').selectOption('find');
  const problems = page.locator('.problem');
  await expect(problems).toHaveCount(8);
  await expect(problems.locator('strong')).toHaveCount(8);
  const values = await problems.locator('strong').allTextContents();
  await page.getByRole('button', { name: 'Нові завдання' }).click();
  await expect(problems.locator('strong')).not.toHaveText(values);
  await page.getByLabel(/Реальний розмір/).check();
  await page.getByLabel('Аркуш із відповідями').check();
  await expect(page.locator('.answers li')).toHaveCount(8);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.toolbar')).toBeHidden();
  const svg = problems.first().locator('svg');
  const n = Number(await problems.first().locator('strong').innerText());
  expect((await svg.boundingBox())!.height).toBeCloseTo((Math.ceil(n / 2) * 20 * 96) / 25.4, 0);
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(
    await page.locator('.sheet').count(),
  );
});

test('play the same worksheet using the keyboard, retry and finish', async ({ page }) => {
  await page.goto('/number-shapes');
  await page.getByLabel('Тип завдання').selectOption('number');
  await page.getByRole('combobox', { name: 'Кількість' }).selectOption({ label: '6' });
  await expect(page.locator('.problem svg')).toHaveCount(6);
  const answers = await page
    .locator('.problem svg')
    .evaluateAll((els) => els.map((el) => String(el.querySelectorAll('circle').length)));
  expect(answers).toHaveLength(6);
  await page.getByRole('button', { name: 'Грати онлайн' }).click();
  const group = page.getByRole('group', { name: 'Вибери відповідь' });
  await group.getByRole('button', { name: '0', exact: true }).press('Enter');
  await expect(page.getByText('Спробуй ще раз.')).toBeVisible();
  for (const [index, answer] of answers.entries()) {
    await expect(page.getByText(`${index + 1} із 6`, { exact: true })).toBeVisible();
    await expect(group.getByRole('button', { name: answer, exact: true })).toBeEnabled();
    await group.getByRole('button', { name: answer, exact: true }).press('Space');
    await expect(page.getByText('Правильно!')).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Далі|Завершити)$/ })).toBeFocused();
    await page.keyboard.press('Enter');
  }
  await expect(page.getByRole('heading', { name: 'Готово!' })).toBeFocused();
  await page.getByRole('button', { name: 'До завдань' }).click();
  await expect(page.getByRole('button', { name: 'Грати онлайн' })).toBeFocused();
});

test('cut-out quantities are per print, with outlines for colouring', async ({ page }) => {
  await page.goto('/number-shapes');
  await page.getByRole('button', { name: 'Фігури для вирізання' }).click();
  await expect(page.locator('.cutout app-number-shape-piece')).toHaveCount(37);
  await expect(page.locator('.cutout app-number-shape-sign')).toHaveCount(3);
  await page.getByRole('button', { name: 'Обнулити' }).click();
  await expect(page.getByRole('button', { name: 'Друкувати' })).toBeDisabled();
  await page.getByLabel('Для друку, фігура 10').fill('2');
  await page.getByLabel('Вигляд').selectOption({ label: 'Контур' });
  await expect(page.locator('.cutout')).toHaveCount(2);
  await expect(page.locator('.cutout path').first()).toHaveAttribute('fill', '#ffffff');
  await page.emulateMedia({ media: 'print' });
  const box = (await page.locator('.cutout svg').first().boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeCloseTo((40 * 96) / 25.4, 0);
  expect(Math.max(box.width, box.height)).toBeCloseTo((100 * 96) / 25.4, 0);
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'Мій набір' }).click();
  await expect(page.locator('.cutout')).toHaveCount(40);
});

test('settings persist across reload and colour the printed plates', async ({ page }) => {
  await page.goto('/number-shapes');
  await page.getByRole('link', { name: 'Набір числових фігур' }).click();
  const color = page.getByLabel('Колір фігури 1', { exact: true });
  await color.fill('#114466');
  await page.getByLabel('Кількість фігур 1', { exact: true }).fill('3');
  await page.getByRole('button', { name: 'Зберегти набір' }).click();
  await expect(page.getByText('Набір збережено.')).toBeVisible();
  await page.reload();
  await expect(color).toHaveValue('#114466');
  await page.goto('/number-shapes');
  await page.getByRole('button', { name: 'Фігури для вирізання' }).click();
  const ones = page.locator('.cutout svg[aria-label="Фігура 1"]');
  await expect(ones).toHaveCount(3);
  await expect(ones.first().locator('path')).toHaveAttribute('fill', '#114466');
});

test.describe('touch controls', () => {
  test.use({ hasTouch: true });
  test('comparison needs enough signs for the whole sheet and supports a touch answer', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/number-shapes');
    await page.getByLabel('Тип завдання').selectOption('compare');
    const simultaneous = page.getByLabel('Усі завдання аркуша одночасно');
    await simultaneous.check();
    await expect(page.getByText(/Бракує фігур/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Грати онлайн' })).toBeDisabled();
    await simultaneous.uncheck();
    await page.getByRole('button', { name: 'Грати онлайн' }).tap();
    await expect(page.locator('app-number-shape-problem svg')).toHaveCount(2);
    const [a, b] = await page
      .locator('app-number-shape-problem svg')
      .evaluateAll((els) => els.map((el) => el.querySelectorAll('circle').length));
    await page
      .getByRole('button', { name: a === b ? 'дорівнює' : a < b ? 'менше' : 'більше', exact: true })
      .tap();
    await expect(page.getByText('Правильно!')).toBeVisible();
  });
});
