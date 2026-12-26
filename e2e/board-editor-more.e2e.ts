import { expect, horizontalOverflow, test } from './fixtures';

async function openEditor(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await page.evaluate(() => document.fonts.ready);
}

test.describe('board editor: «Ще дії» on a phone', () => {
  for (const width of [320, 330, 360, 390]) {
    test(`${width}px: the open menu does not scroll sideways and every action fits`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await openEditor(page);
      await page.getByRole('button', { name: 'Ще дії' }).click();
      const actions = page.locator('#board-more-actions');
      await expect(actions).toBeVisible();
      expect(await horizontalOverflow(page)).toBe(0);
      for (const name of ['Дублювати', 'Поділитися']) {
        const box = (await actions.getByText(name, { exact: true }).boundingBox())!;
        expect(box.x, name).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, name).toBeLessThanOrEqual(width);
        expect(box.height, name).toBeGreaterThanOrEqual(44);
      }
    });
  }

  test('Escape closes the menu and returns focus to the toggle', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openEditor(page);
    const toggle = page.getByRole('button', { name: 'Ще дії' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Поділитися' }).focus();
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#board-more-actions')).toBeHidden();
    await expect(toggle).toBeFocused();
  });

  test('clicking outside the menu closes it, and a click inside keeps it open', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openEditor(page);
    const toggle = page.getByRole('button', { name: 'Ще дії' });
    await toggle.click();
    await page.locator('#board-more-actions').click({ position: { x: 2, y: 2 } });
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Поділитися' }).focus();
    await page.locator('.editor-bar .status').click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();

    await toggle.click();
    const title = page.getByLabel('Назва дошки');
    await title.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(title).toBeFocused();
  });

  test('Escape dismisses the share dialog before closing «Ще дії»', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openEditor(page);
    const toggle = page.getByRole('button', { name: 'Ще дії' });
    await toggle.click();
    const share = page.getByRole('button', { name: 'Поділитися' });
    await share.click();
    const dialog = page.getByRole('dialog', { name: 'Поділитися дошкою' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(share).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(toggle).toBeFocused();
  });

  test('the first card is never under the settings bar with the menu open', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openEditor(page);
    const toggle = page.getByRole('button', { name: 'Ще дії' });
    const settings = page.getByRole('button', { name: 'Налаштування дошки' });
    const slot = page.getByRole('button', { name: /Спочатку.*Обрати символ/ });
    await expect(settings).toHaveCSS('position', 'sticky');

    await toggle.click();
    await expect(page.locator('#board-more-actions')).toBeVisible();
    // The bar scrolls with the page while the menu is open, so it cannot cover the cards.
    await expect(settings).toHaveCSS('position', 'static');
    const bar = (await settings.boundingBox())!;
    const card = (await slot.boundingBox())!;
    expect(card.y + card.height).toBeLessThanOrEqual(bar.y);

    // A card the keyboard moves to is scrolled clear of the bar either way.
    await page.getByRole('button', { name: /^Картка 1\W+Спочатку/ }).focus();
    const list = (await page.getByRole('button', { name: /^Картка 1\W+Спочатку/ }).boundingBox())!;
    expect(list.y + list.height).toBeLessThanOrEqual(844 - 80); // above the bottom navigation

    await page.keyboard.press('Escape');
    await expect(settings).toHaveCSS('position', 'sticky');
  });
});

test('closing the tab right after typing asks first, and staying keeps the edit', async ({
  page,
}) => {
  await openEditor(page);
  const asked: string[] = [];
  page.once('dialog', (dialog) => {
    asked.push(dialog.type());
    void dialog.dismiss();
  });
  const title = page.getByLabel('Назва дошки');
  await title.fill('Щойно введено');
  await page.evaluate(() => location.reload());
  await expect.poll(() => asked).toEqual(['beforeunload']);
  await expect(page.locator('.editor-bar .status')).toContainText('✓ Збережено');

  // Once it is stored nothing is asked.
  page.once('dialog', (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });
  await page.reload();
  await expect(title).toHaveValue('Щойно введено');
  expect(asked).toHaveLength(1);
});

const show = (page: import('@playwright/test').Page) =>
  page.getByRole('link', { name: 'Показати дитині' });

test('the picker finds a visit to the dentist by the words of a parent', async ({ page }) => {
  await openEditor(page);
  await page.getByRole('button', { name: /^Картка 1\b/ }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  for (const [typed, word] of [
    ['відкрити рот', 'рот'],
    ['лікувати зуби', 'стоматологічний огляд'],
    ['крісло стоматолога', 'стоматологічне крісло'],
  ]) {
    await picker.getByRole('searchbox', { name: 'Що шукати' }).fill(typed);
    await expect(
      picker.getByRole('list', { name: 'Знайдені символи' }).getByRole('button').first(),
    ).toHaveAccessibleName(new RegExp(word));
  }
});

for (const width of [320, 390]) {
  test(`${width}px: an empty card opens the pictures at once, and the note names the empty ones`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openEditor(page);
    const note = page.locator('#empty-note');
    await expect(note).toHaveText('Картки 1 і 2 порожні: дитина побачить порожні місця.');
    await expect(note).toBeInViewport({ ratio: 1 });
    await expect(show(page)).toHaveAccessibleDescription(/Картки 1 і 2 порожні/);
    expect(await horizontalOverflow(page)).toBe(0);

    // By keyboard: Escape gives the focus back, and so does a chosen picture.
    const first = page.getByRole('button', { name: /^Картка 1\b/ });
    const picker = page.getByRole('dialog', { name: 'Вибір символу' });
    await expect(first).toHaveAccessibleName(/^Картка 1\W+Спочатку\W+Додати символ$/);
    await first.press('Enter');
    await expect(picker.getByRole('searchbox', { name: 'Що шукати' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(first).toBeFocused();
    await first.press('Enter');
    await picker.getByRole('searchbox', { name: 'Що шукати' }).fill('пити');
    await picker.locator('[data-tile^="search:"]').first().click();
    await picker.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(first).toBeFocused();
    await expect(note).toHaveText('Картка 2 порожня: дитина побачить порожнє місце.');

    // The same button now leads to the caption and the voice.
    await first.press('Enter');
    const tools = page.getByRole('dialog', { name: 'Картка 1' });
    await expect(tools.getByLabel('Підпис на цій дошці')).toBeVisible();
    await expect(tools.getByRole('button', { name: /^Записати голос/ })).toBeVisible();
    await page.keyboard.press('Escape');

    // Moving an empty card has a button of its own.
    const more = page.getByRole('button', { name: 'Перемістити або видалити картку 2' });
    const box = (await more.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    await more.press('Enter');
    await page
      .getByRole('dialog', { name: 'Картка 2' })
      .getByRole('button', { name: /Раніше/ })
      .click();
    await page.keyboard.press('Escape');
    await expect(note).toHaveText('Картка 1 порожня: дитина побачить порожнє місце.');
    // The button that opened the dialog has gone with the empty card.
    await expect(first).toBeFocused();
    await page.getByRole('button', { name: 'Перемістити або видалити картку 1' }).press('Enter');
    await page
      .getByRole('dialog', { name: 'Картка 1' })
      .getByRole('button', { name: 'Обрати символ' })
      .press('Enter');
    await picker.getByRole('searchbox', { name: 'Що шукати' }).fill('їсти');
    await picker.locator('[data-tile^="search:"]').last().click();
    await picker.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(first).toBeFocused();
    await expect(note).toBeHidden();
    await page.getByRole('button', { name: 'Скасувати останню зміну' }).click();
    await expect(note).toHaveText('Картка 1 порожня: дитина побачить порожнє місце.');
    expect(await horizontalOverflow(page)).toBe(0);

    // The adult is told in the editor only.
    await show(page).click();
    const child = page.getByRole('dialog', { name: /^Режим показу/ });
    await expect(child).toBeVisible();
    await expect(child).not.toContainText(/порожн/i);
  });
}
