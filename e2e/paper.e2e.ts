import { expect, horizontalOverflow, test } from './fixtures';

test('writing paper switches ruling, remembers edits and previews one sheet on a phone', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/paper');
  const sheet = page.locator('svg.sheet').first();
  await expect(sheet).toHaveAttribute('width', '210mm');
  await expect(sheet).toHaveAttribute('height', '297mm');
  await expect(sheet).toHaveAttribute('viewBox', '0 0 210 297');
  const choose = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await choose('10 мм');
  await choose('Крапки');
  await expect(page.getByLabel('Крок сітки')).toHaveValue('10');
  await expect(sheet.locator('[stroke-linecap="round"]')).toHaveAttribute('d', /h0/);
  await choose('Лінійка');
  await page.getByLabel('Відстань між лініями').fill('9');
  await choose('Коса лінія');
  await choose('Шкільна (вузька)');
  const row = page.getByLabel('Висота рядка');
  await expect(row).toHaveValue('4');
  await row.fill('5.5');
  await page.getByLabel('Поля (червона лінія)').check();
  await page.getByLabel('Рядок для імені').check();
  await page.reload();
  await expect(row).toHaveValue('5.5');
  await expect(sheet.getByText('Дата')).toBeAttached();
  expect(await horizontalOverflow(page)).toBe(0);
  await choose('Три лінії (без нахилу)');
  await expect(page.getByLabel('Кут до горизонталі')).toHaveCount(0);
  await expect(sheet.locator('[stroke-dasharray]')).toHaveAttribute('d', /^M/);
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-printed', 'yes');
  });
  await choose('Друкувати');
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes');
  expect(errors).toEqual([]);
});

test('printing uses the chosen paper size and page count without blank sheets', async ({
  page,
}) => {
  await page.goto('/paper');
  await page.getByLabel('Кількість сторінок').fill('3');
  await expect(page.locator('svg.sheet:visible')).toHaveCount(1);
  for (const [size, orientation, width, height] of [
    ['A4', 'portrait', 210, 297],
    ['A4', 'landscape', 297, 210],
    ['A5', 'portrait', 148, 210],
    ['A5', 'landscape', 210, 148],
  ] as const) {
    await page.getByLabel('Формат').selectOption(size);
    await page.getByLabel('Орієнтація').selectOption(orientation);
    await page.emulateMedia({ media: 'print' });
    const sheets = page.locator('svg.sheet:visible');
    await expect(sheets).toHaveCount(3);
    await expect(sheets.first()).toHaveAttribute('viewBox', `0 0 ${width} ${height}`);
    const box = await sheets.first().boundingBox();
    expect(box!.width).toBeCloseTo((width * 96) / 25.4, 1);
    expect(box!.height).toBeCloseTo((height * 96) / 25.4, 1);
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(3);
    const media = /\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)/.exec(pdf)!;
    expect((Number(media[1]) * 25.4) / 72).toBeCloseTo(width, 0);
    expect((Number(media[2]) * 25.4) / 72).toBeCloseTo(height, 0);
    await page.emulateMedia({ media: 'screen' });
  }
});
