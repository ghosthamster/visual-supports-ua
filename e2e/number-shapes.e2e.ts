import { expect, expectInsideViewport, horizontalOverflow, test } from './fixtures';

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
  await page.getByRole('button', { name: 'Грати на екрані' }).click();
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
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Грати на екрані' })).toBeFocused();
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
    await expect(page.getByRole('button', { name: 'Грати на екрані' })).toBeDisabled();
    await simultaneous.uncheck();
    await page.getByRole('button', { name: 'Грати на екрані' }).tap();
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

test('a wrong answer stays marked and a right one shows ✓, with a switchable sound', async ({
  page,
}) => {
  await page.goto('/number-shapes');
  await page.getByLabel('Тип завдання').selectOption('number');
  await page.getByRole('combobox', { name: 'Кількість' }).selectOption({ label: '6' });
  const answer = await page
    .locator('.problem svg')
    .first()
    .evaluate((el) => String(el.querySelectorAll('circle').length));
  await page.getByRole('button', { name: 'Грати на екрані' }).click();
  const group = page.getByRole('group', { name: 'Вибери відповідь' });
  const wrong = String((Number(answer) + 1) % 21);
  const sound = page.getByRole('button', { name: 'Звукові сигнали' });
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  await group.getByRole('button', { name: wrong, exact: true }).click();
  const missed = group.getByRole('button', { name: `${wrong}, спробуй ще раз` });
  await expect(missed).toBeVisible();
  await expect(missed.locator('.badge--try')).toBeVisible();
  await expect(missed).not.toHaveCSS('box-shadow', 'none');
  await expect(page.getByText('Спробуй ще раз.')).toBeVisible();
  await group.getByRole('button', { name: answer, exact: true }).click();
  await expect(group.locator('.missed')).toHaveCount(0);
  const right = group.getByRole('button', { name: `${answer}, правильно` });
  await expect(right.locator('.badge--right')).toHaveText('✓');
  await expect(right).toHaveClass(/right/);
  // The choice of sound is kept on this device.
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await page.getByRole('button', { name: 'Грати на екрані' }).click();
  await expect(page.getByRole('button', { name: 'Звукові сигнали' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

test('sign answers are marked with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/number-shapes');
  await page.getByLabel('Тип завдання').selectOption('compare');
  await page.getByRole('button', { name: 'Грати на екрані' }).click();
  const group = page.getByRole('group', { name: 'Вибери відповідь' });
  const [a, b] = await page
    .locator('app-number-shape-problem svg')
    .evaluateAll((els) => els.map((el) => el.querySelectorAll('circle').length));
  const rightSign = a === b ? 'дорівнює' : a < b ? 'менше' : 'більше';
  const wrongSign = rightSign === 'дорівнює' ? 'менше' : 'дорівнює';
  await group.getByRole('button', { name: wrongSign, exact: true }).click();
  const wrong = group.getByRole('button', { name: `${wrongSign}, спробуй ще раз` });
  await expect(wrong.locator('.badge--try')).toBeVisible();
  await expect(wrong).toHaveCSS('animation-name', 'none');
  await expect(wrong).not.toHaveCSS('box-shadow', 'none');
  await group.getByRole('button', { name: rightSign, exact: true }).click();
  await expect(group.getByRole('button', { name: `${rightSign}, правильно` })).toHaveClass(/right/);
});

for (const width of [320, 390]) {
  test(`number marks leave the digits readable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/number-shapes');
    await page.getByLabel('Тип завдання').selectOption('number');
    await page.getByRole('button', { name: 'Грати на екрані' }).click();
    // The default worksheet only uses values up to 10, so 20 is always a wrong answer.
    await page.getByRole('button', { name: '20', exact: true }).click();
    const missed = page.getByRole('button', { name: '20, спробуй ще раз', exact: true });
    await expect(missed.locator('.badge--try')).toBeVisible();
    const { badgeBottom, digitTop, scroll, client } = await missed.evaluate((button) => ({
      badgeBottom: button.querySelector('.badge')!.getBoundingClientRect().bottom,
      digitTop: button.querySelector('.number-value')!.getBoundingClientRect().top,
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(badgeBottom).toBeLessThanOrEqual(digitTop);
    expect(scroll).toBeLessThanOrEqual(client);
  });
}

// A child screen: nothing around the game, the task and every answer in view, no jump after a tap.
for (const [width, height] of [
  [320, 568],
  [360, 740],
  [740, 360],
  [768, 1024],
  [1024, 768],
]) {
  test(`the task and all its answers fit a ${width}x${height} screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/number-shapes');
    await page.getByLabel('Показати числа на фігурах').check();
    for (const kind of ['number', 'find', 'add', 'compose', 'compare']) {
      await page.getByLabel('Тип завдання').selectOption(kind);
      await page.getByRole('button', { name: 'Грати на екрані' }).click();
      const dialog = page.getByRole('dialog', { name: /Числові фігури/ });
      const answers = dialog.locator('.choices button');
      await expect(answers.first()).toBeVisible();
      // «Яке число?» must not give the number away, the other tasks show it.
      const labels = dialog.locator('app-number-shape-problem svg text');
      if (kind === 'number') await expect(labels).toHaveCount(0);
      if (kind === 'add') await expect(labels).toHaveCount(2);
      const measure = () =>
        dialog.evaluate((el) => {
          const box = (node: Element) => {
            const { x, y, width: w, height: h } = node.getBoundingClientRect();
            return { x, y, w, h };
          };
          const all = (selector: string) => Array.from(el.querySelectorAll(selector), box);
          const stage = el.querySelector('.stage')!;
          return {
            answers: all('.choices button'),
            parts: all('h1, #progress, header button, .problem svg, .problem .box'),
            corner: all('.corner-btn'),
            scrolls: stage.scrollHeight - stage.clientHeight,
          };
        });
      const before = await measure();
      expect(before.scrolls).toBeLessThanOrEqual(0);
      for (const { x, y, w, h } of [...before.answers, ...before.parts]) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(width + 0.5);
        expect(y + h).toBeLessThanOrEqual(height + 0.5);
        for (const c of before.corner) {
          const apart = x + w <= c.x || c.x + c.w <= x || y + h <= c.y || c.y + c.h <= y;
          expect(apart, 'a corner control covers the task').toBe(true);
        }
      }
      for (const { w, h } of before.answers) expect(Math.min(w, h)).toBeGreaterThanOrEqual(44);
      // Tap answers until the right one: nothing moves, not even when «Далі» appears.
      for (let i = 0; i < before.answers.length; i++) {
        await answers.nth(i).click();
        await expect(answers.nth(i)).toHaveClass(/missed|right/);
        if (await answers.nth(i).isDisabled()) break;
      }
      await expect(dialog.getByRole('button', { name: 'Далі' })).toBeInViewport({ ratio: 1 });
      const after = await measure();
      expect(after.answers).toEqual(before.answers);
      expect(after.parts).toEqual(before.parts);
      await page.keyboard.press('Escape');
    }
  });
}

for (const [width, height] of [
  [320, 640],
  [390, 844],
  [740, 360],
  [820, 1180],
  [1280, 800],
]) {
  test(`a beginner chooses from two near answers, numbers up to 5, ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/number-shapes');
    await page.getByRole('combobox', { name: 'Числа' }).selectOption({ label: '1–5' });
    const few = page.getByLabel('Скільки відповідей на вибір у грі');
    await expect(few.locator('option:checked')).toHaveText('Усі');
    await few.selectOption({ label: '2' });
    expect(await horizontalOverflow(page)).toBe(0);
    for (const kind of ['number', 'find']) {
      await page.getByLabel('Тип завдання').selectOption(kind);
      await page.getByRole('button', { name: 'Грати на екрані' }).click();
      const answers = page.getByRole('group', { name: 'Вибери відповідь' }).getByRole('button');
      const plate = page.locator('app-number-shape-problem svg');
      await expect(answers).toHaveCount(2);
      const right = await plate.evaluate((svg) => svg.querySelectorAll('circle').length);
      expect(right).toBeLessThanOrEqual(5);
      const offered = (
        await answers.evaluateAll((all) =>
          all.map((button) => (button.ariaLabel ?? button.textContent!).replace(/\D/g, '')),
        )
      ).map(Number);
      expect(offered).toContain(right);
      expect(offered[1] - offered[0]).toBe(1);
      for (const answer of await answers.all()) {
        await expectInsideViewport(page, answer);
        expect((await answer.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      if (kind === 'number') {
        await expect(plate).toHaveAccessibleName('Фігура з отворами, полічи їх');
      }
      await answers.nth(offered[0] === right ? 1 : 0).click();
      await expect(page.getByText('Спробуй ще раз.')).toBeVisible();
      if (process.env['SHOTS']) {
        await page.screenshot({ path: `${process.env['SHOTS']}/num-${kind}-${width}.png` });
      }
      await answers.nth(offered.indexOf(right)).click();
      await expect(page.getByText('Правильно!')).toBeVisible();
      await page.keyboard.press('Escape');
    }
  });
}

test('four plates to choose from fit the narrowest phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/number-shapes');
  await page.getByLabel('Тип завдання').selectOption('find');
  await page.getByLabel('Скільки відповідей на вибір у грі').selectOption({ label: '4' });
  await page.getByRole('button', { name: 'Грати на екрані' }).click();
  const plates = page.locator('.pieces button');
  await expect(plates).toHaveCount(4);
  for (const plate of await plates.all()) await expectInsideViewport(page, plate);
});
