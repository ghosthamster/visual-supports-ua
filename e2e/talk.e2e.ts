import type { Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';

async function start(page: Page, title = 'Базові слова') {
  await page.goto('/talk');
  await page.getByRole('button', { name: title }).click();
  await expect(page.getByLabel('Назва дошки')).toBeVisible();
}

async function mockSpeech(page: Page, language = 'uk-UA') {
  const spoken: string[] = [];
  await page.exposeFunction('recordSpeech', (message: string) => spoken.push(message));
  await page.addInitScript((lang) => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [{ lang: 'en-US' }, { lang }],
        cancel: () => undefined,
        speak: (u: SpeechSynthesisUtterance) =>
          Reflect.get(window, 'recordSpeech')([u.text, u.lang, u.voice?.lang].join('/')),
      },
    });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        constructor(public text: string) {}
      },
    });
  }, language);
  return spoken;
}

test.describe('tablet', () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 768 } });

  test('edit a starter, speak words by keyboard and touch, replay and clear a sentence', async ({
    page,
  }) => {
    const spoken = await mockSpeech(page);
    await start(page);
    await page.getByRole('button', { name: 'Клітинка 3, ще' }).click();
    const edit = page.getByRole('dialog', { name: 'Клітинка 3' });
    await edit.getByLabel('Підпис').fill('ще раз');
    await edit.getByLabel('Колір').selectOption({ label: 'Дії' });
    await edit.getByRole('button', { name: 'Зберегти' }).click();
    await page.getByLabel('Складати речення').check();
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Показати дитині' }).click();
    const show = page.getByRole('dialog', { name: /Режим показу/ });
    const first = show.getByRole('button', { name: 'я', exact: true });
    await first.press('Enter');
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await show.getByRole('button', { name: 'хочу', exact: true }).tap();
    await expect(first).toHaveAttribute('aria-pressed', 'false');
    const last = show.getByRole('button', { name: 'ще раз', exact: true });
    await expect(last).toHaveCSS('border-color', 'rgb(43, 138, 78)');
    await last.tap();
    await expect(show.locator('output')).toHaveText('я хочу ще раз');
    await show.getByRole('button', { name: 'Сказати' }).click();
    await expect
      .poll(() => spoken)
      .toEqual(['я', 'хочу', 'ще раз', 'я хочу ще раз'].map((text) => text + '/uk-UA/uk-UA'));
    await show.getByRole('button', { name: 'Стерти' }).press('Space');
    await expect(show.locator('output')).toBeEmpty();
    await expect(last).toHaveAttribute('aria-pressed', 'false');
    const exit = show.getByRole('button', { name: /Вийти з режиму показу/ });
    await exit.press('Enter');
    await expect(show).toBeVisible();
    await exit.press('Enter');
    await expect(show).toBeHidden();
    await page.getByLabel('Озвучувати слова').uncheck();
    await page.getByRole('button', { name: 'Показати дитині' }).click();
    await last.tap();
    await expect(show.locator('output')).toHaveText('ще раз');
    await page.keyboard.press('Escape');
    await expect(show).toBeHidden();
    expect(spoken).toHaveLength(4);
  });
});

test('no Ukrainian voice shows one large word and never uses the default language', async ({
  page,
}) => {
  const spoken = await mockSpeech(page, 'de-DE');
  await start(page, 'Їдальня');
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  const show = page.getByRole('dialog');
  await show.getByRole('button', { name: 'пити', exact: true }).click();
  await show.getByRole('button', { name: 'вода', exact: true }).click();
  await expect(show.locator('output')).toHaveText('вода');
  expect(
    await show.locator('output').evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(30);
  await expect(show.getByText('Сказати')).toHaveCount(0);
  expect(spoken).toEqual([]);
});

test('pick, move, shrink with confirmation and recover hidden cells after reload', async ({
  page,
}) => {
  await start(page, 'Порожня дошка');
  await page.getByRole('button', { name: /^Клітинка 4,/ }).click();
  await page.getByRole('button', { name: 'Обрати символ', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Зберегти' }).click();
  await page.getByRole('button', { name: 'Перемістити клітинку 4 вперед' }).press('Enter');
  const cell = page.getByRole('button', { name: /^Клітинка 5, пити/ });
  await expect(cell).toBeFocused();
  const size = page.getByLabel('Сітка');
  page.once('dialog', (dialog) => dialog.dismiss());
  await size.selectOption('2×2');
  await expect(size).toHaveValue('3×4');
  page.once('dialog', (dialog) => dialog.accept());
  await size.selectOption('2×2');
  await expect(cell).toHaveCount(0);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.reload();
  await expect(size).toHaveValue('2×2');
  await size.selectOption('2×3');
  await expect(cell).toBeVisible();
});

test('largest board previews and prints on white A4 in either orientation with cut lines', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('vs-ua-theme', 'contrast'));
  await start(page, 'Туалет і гігієна');
  await page.getByLabel('Сітка').selectOption('4×6');
  await page.getByRole('button', { name: 'Друк на A4' }).click();
  const sheet = page.locator('.print-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.crop-mark')).toHaveCount(0);
  await page.getByLabel('Лінії розрізу').check();
  for (const landscape of [false, true]) {
    if (landscape) await page.getByLabel('Орієнтація').selectOption({ label: 'Альбомна' });
    await expect(sheet.locator('.cuts .paper-cell')).toHaveCount(24);
    await expect(sheet.locator('.crop-mark')).toHaveCount(4);
    await expect(sheet.locator('img')).toHaveCount(12);
    await expect(sheet.locator('footer')).toContainText('ARASAAC');
    await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.app-header')).toBeHidden();
    const box = (await sheet.boundingBox())!;
    expect(box.width > box.height).toBe(landscape);
    expect(
      await sheet.evaluate((el) => {
        const footer = el.querySelector('footer')!.getBoundingClientRect();
        return (
          [...el.querySelectorAll('.paper-slot')].every((item) => {
            const rect = item.getBoundingClientRect();
            return (
              rect.width >= 113 &&
              rect.height >= 135 &&
              rect.bottom <= footer.top &&
              item.scrollWidth <= item.clientWidth + 1 &&
              item.scrollHeight <= item.clientHeight + 1
            );
          }) &&
          [...el.querySelectorAll('img')].every((img) => img.height > 30 && img.naturalWidth > 0)
        );
      }),
    ).toBe(true);
    await page.emulateMedia({ media: 'screen' });
  }
});

for (const theme of ['day', 'night', 'calm', 'contrast']) {
  test('talk navigation fits phones and tablets in ' + theme, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('vs-ua-theme', value), theme);
    await page.goto('/');
    await page.getByRole('link', { name: 'Спілкування' }).click();
    await expect(page.getByRole('heading', { name: 'Дошки спілкування' })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 640, 781, 900, 1024, 1180, 1220, 1300]) {
      await page.setViewportSize({ width, height: 760 });
      expect(await horizontalOverflow(page), String(width)).toBe(0);
      const bad = await page.locator('.app-header a:visible, .theme-trigger').evaluateAll((els) =>
        els
          .filter((el) => {
            const box = el.getBoundingClientRect();
            return box.left < 0 || box.right > innerWidth || el.scrollWidth > el.clientWidth + 1;
          })
          .map((el) => el.textContent?.trim()),
      );
      expect(bad, String(width)).toEqual([]);
    }
  });
}
