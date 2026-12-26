import { readFile, writeFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { TOPICS } from '../src/app/features/talk/topics';
import { mockMedia } from './fake-media';
import {
  brokenWords,
  damagedLabels,
  expect,
  expectInsideViewport,
  horizontalOverflow,
  openTalkSettings,
  test,
} from './fixtures';

async function start(page: Page, title = 'Базові слова') {
  await page.goto('/talk');
  await page.getByRole('button', { name: title }).click();
  await expect(page.getByRole('button', { name: 'Показати дитині' })).toBeVisible();
}

async function mockSpeech(page: Page, language = 'uk-UA') {
  const spoken: string[] = [];
  await page.exposeFunction('recordSpeech', (message: string) => spoken.push(message));
  await page.addInitScript((lang) => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: Object.assign(new EventTarget(), {
        getVoices: () => (lang ? [{ lang: 'en-US' }, { lang }] : []),
        cancel: () => undefined,
        speak: (u: SpeechSynthesisUtterance) => {
          Reflect.get(window, 'recordSpeech')([u.text, u.lang, u.voice?.lang].join('/'));
          // Like a real voice, report the end of each word (a sentence waits for it).
          setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent));
        },
      }),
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
    await page.getByLabel('Складати речення').check();
    await page.getByRole('button', { name: 'Клітинка 3, ще' }).click();
    const edit = page.getByRole('dialog', { name: 'Клітинка 3' });
    await edit.getByLabel('Підпис').fill('ще раз');
    await edit.getByLabel('Колір').selectOption({ label: 'Дії' });
    await edit.getByRole('button', { name: 'Зберегти' }).click();
    // The previous save can still be visible until Angular renders the edited cell.
    await expect(page.getByRole('button', { name: 'Клітинка 3, ще раз' })).toBeVisible();
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Складати речення')).toBeChecked();
    await page.getByRole('button', { name: 'Показати дитині' }).click();
    const show = page.getByRole('dialog', { name: /Режим показу/ });
    const first = show.getByRole('button', { name: 'я', exact: true });
    const said = (...texts: string[]) => texts.map((text) => text + '/uk-UA/uk-UA');
    // A tap that is still waiting for the voice files is replaced by the next tap, so let each
    // word be spoken before the next one: how soon the files are ready depends on the machine.
    await first.press('Enter');
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => spoken).toEqual(said('я'));
    await show.getByRole('button', { name: 'хочу', exact: true }).tap();
    await expect(first).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => spoken).toEqual(said('я', 'хочу'));
    const last = show.getByRole('button', { name: 'ще раз', exact: true });
    await expect(last).toHaveCSS('border-color', 'rgb(43, 138, 78)');
    await last.tap();
    await expect(show.locator('output')).toHaveText('я хочу ще раз');
    await expect.poll(() => spoken).toEqual(said('я', 'хочу', 'ще раз'));
    await show.getByRole('button', { name: 'Сказати' }).click();
    // «Сказати» speaks the words one by one, each with its own voice.
    await expect.poll(() => spoken).toEqual(said('я', 'хочу', 'ще раз', 'я', 'хочу', 'ще раз'));
    await show.getByRole('button', { name: 'Стерти останнє' }).tap();
    await expect(show.locator('output')).toHaveText('я хочу');
    await expect(show.getByRole('button', { name: 'хочу', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await show.getByRole('button', { name: 'Стерти', exact: true }).press('Space');
    await expect(show.locator('output')).toBeEmpty();
    await expect(last).toHaveAttribute('aria-pressed', 'false');
    const exit = show.getByRole('button', { name: /Вийти з режиму показу/ });
    // Keep both presses inside the 450 ms exit window even on a busy runner.
    const firstPress = Date.now();
    await page.clock.setFixedTime(firstPress);
    await exit.press('Enter');
    await expect(show).toBeVisible();
    await page.clock.setFixedTime(firstPress + 150);
    await exit.press('Enter');
    await expect(show).toBeHidden();
    await page.getByLabel('Озвучувати слова').uncheck();
    await page.getByRole('button', { name: 'Показати дитині' }).click();
    await last.tap();
    await expect(show.locator('output')).toHaveText('ще раз');
    await page.keyboard.press('Escape');
    await expect(show).toBeHidden();
    expect(spoken).toHaveLength(6);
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
  await expect(show.getByText('без звуку')).toBeVisible();
  await expect(show.getByText('Сказати')).toHaveCount(0);
  expect(spoken).toEqual([]);
});

// Safari does not focus a clicked button, so the app does (`core/click-focus.ts`). WebKit on Linux
// and Chromium do focus it: take that focus away again, as on a Mac.
test('the focus returns to the button that opened a cell, the picker, sharing or the show', async ({
  page,
}) => {
  await page.addInitScript(() =>
    document.addEventListener(
      'mouseup',
      () => (document.activeElement as HTMLElement)?.blur(),
      true,
    ),
  );
  await start(page);
  const cell = page.getByRole('button', { name: /^Клітинка 1,/ });
  await cell.click();
  const edit = page.getByRole('dialog', { name: 'Клітинка 1' });
  const choose = edit.getByRole('button', { name: /символ/ }).first();
  await choose.click();
  await expect(page.getByRole('dialog', { name: 'Вибір символу' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(choose).toBeFocused();
  await edit.getByRole('button', { name: 'Скасувати' }).click();
  await expect(cell).toBeFocused();

  const share = page.getByRole('button', { name: /^Поділитися/ });
  await share.click();
  await expect(page.getByRole('dialog', { name: /Поділитися/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(share).toBeFocused();

  const show = page.getByRole('button', { name: 'Показати дитині' });
  await show.click();
  await expect(page.getByRole('dialog', { name: /Режим показу/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(show).toBeFocused();
});

test('pick, move, shrink with confirmation and recover hidden cells after reload', async ({
  page,
}) => {
  await start(page, 'Порожня дошка');
  await page.getByRole('button', { name: /^Клітинка 3,/ }).click();
  await page.getByRole('button', { name: 'Обрати символ', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Вибір символу' });
  await picker.getByRole('searchbox').fill('пити');
  await picker.locator('[data-tile^="search:"]').first().click();
  await picker.getByRole('button', { name: 'Додати', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Зберегти' }).click();
  await page.getByRole('button', { name: 'Перемістити клітинку 3 вперед' }).press('Enter');
  const cell = page.getByRole('button', { name: /^Клітинка 4, пити/ });
  await expect(cell).toBeFocused();
  const size = page.getByLabel('Сітка');
  await size.selectOption('2×2');
  const confirm = page.getByRole('dialog', { name: 'Зменшити сітку?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Скасувати' }).click();
  await expect(confirm).toBeHidden();
  await expect(size).toHaveValue('3×4');
  await size.selectOption('2×2');
  await confirm.getByRole('button', { name: 'Зменшити' }).click();
  await expect(cell).toHaveCount(0);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.reload();
  await expect(size).toHaveValue('2×2');
  await size.selectOption('3×4');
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
    await page
      .getByLabel('Орієнтація')
      .selectOption({ label: landscape ? 'Альбомна' : 'Книжкова' });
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

test('a wide grid starts in landscape, the choice wins, and no printed word is broken', async ({
  page,
}) => {
  await start(page, 'Лікар');
  const orientation = page.getByLabel('Орієнтація');
  await page.getByRole('button', { name: 'Друк на A4' }).click();
  await expect(orientation.locator('option:checked')).toHaveText('Альбомна');
  await expect(page.locator('app-print-hint')).toContainText('альбомну орієнтацію');
  const labels = 'app-talk-print .paper-cell span';
  for (const choice of ['Альбомна', 'Книжкова']) {
    await orientation.selectOption({ label: choice });
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator(labels)).toHaveCount(24);
    expect(await damagedLabels(page, labels), choice).toEqual([]);
    await page.emulateMedia({ media: 'screen' });
  }
  await expect(page.locator('app-print-hint')).toContainText('книжкову орієнтацію');
  // The teacher's choice stays, whatever the grid is.
  await page.getByRole('button', { name: '← До редагування' }).click();
  await page.getByRole('button', { name: 'Друк на A4' }).click();
  await expect(orientation.locator('option:checked')).toHaveText('Книжкова');
});

test('a small grid starts in portrait', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Друк на A4' }).click();
  await expect(page.getByLabel('Орієнтація').locator('option:checked')).toHaveText('Книжкова');
});

for (const [title, size, count] of [
  ['Сенсорна перерва', '4×4', 16],
  ['Лікар', '4×6', 24],
] as const) {
  test(`${title} opens with all ${count} cells in the editor and child view`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await start(page, title);
    await expect(page.getByLabel('Сітка')).toHaveValue(size);
    await expect(page.getByRole('button', { name: /^Клітинка / })).toHaveCount(count);
    await expect(page.getByText(/Прихованих клітинок/)).toHaveCount(0);
    await page.getByRole('button', { name: 'Показати дитині' }).click();
    const grid = page.locator('app-talk-show .grid');
    await expect(grid.getByRole('button')).toHaveCount(count);
    expect(await grid.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
}

for (const theme of ['day', 'night', 'calm', 'contrast']) {
  test('talk navigation fits phones and tablets in ' + theme, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('vs-ua-theme', value), theme);
    await page.goto('/');
    await page.getByRole('link', { name: 'Спілкування' }).click();
    await expect(page.getByRole('heading', { name: 'Дошки спілкування' })).toBeVisible();
    await expect(page.locator('.topics button')).toHaveCount(TOPICS.length);
    await expect(page.locator('.topics button').first()).toHaveAccessibleName(
      'Базові слова Почніть звідси',
    );
    await expect(page.getByText('Почніть звідси')).toHaveCount(1);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 640, 781, 900, 1024, 1180, 1220, 1300]) {
      await page.setViewportSize({ width, height: 760 });
      expect(await horizontalOverflow(page), String(width)).toBe(0);
      await expect(page.getByRole('link', { name: 'Спілкування' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      const bad = await page
        .locator('.app-header a:visible, .theme-trigger, .topics button')
        .evaluateAll((els) =>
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

test('loads voices on open, speaks the first queued tap once, and saves mute without exiting', async ({
  page,
}) => {
  const spoken = await mockSpeech(page, '');
  await start(page);
  await page.evaluate(() => {
    window.speechSynthesis.getVoices = () => {
      document.body.dataset['voicesRequested'] = 'yes';
      return [];
    };
  });
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  const show = page.getByRole('dialog');
  await expect(page.locator('body')).toHaveAttribute('data-voices-requested', 'yes');
  const word = show.getByRole('button', { name: 'я', exact: true });
  await word.click();
  expect(spoken).toEqual([]);
  await page.evaluate(() => {
    window.speechSynthesis.getVoices = () => [{ lang: 'uk' } as SpeechSynthesisVoice];
    window.speechSynthesis.dispatchEvent(new Event('voiceschanged'));
    window.speechSynthesis.dispatchEvent(new Event('voiceschanged'));
  });
  await expect.poll(() => spoken).toEqual(['я/uk-UA/uk']);
  await expect(show.getByText('без звуку')).toHaveCount(0);
  await show.getByRole('button', { name: 'Вимкнути озвучення' }).click();
  await expect(show.getByRole('button', { name: 'Увімкнути озвучення' })).toBeVisible();
  // Not an echo of the first tap, which would be silent anyway.
  await page.waitForTimeout(600);
  await word.click();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Озвучувати слова')).not.toBeChecked();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Озвучувати слова')).not.toBeChecked();
  expect(spoken).toEqual(['я/uk-UA/uk']);
});

test('expires silent taps and cancels queued speech on mute', async ({ page }) => {
  const spoken = await mockSpeech(page, '');
  await page.clock.install();
  await start(page);
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  const show = page.getByRole('dialog');
  await show.getByRole('button', { name: 'я', exact: true }).click();
  // Let the first-tap wait (up to 1.5 s) finish before expiring the 3 s voice poll.
  // A single fastForward can start the poll at the end of the jump on a slow load.
  await page.clock.runFor(5000);
  await expect(show.getByText('без звуку')).toBeVisible();
  const changeVoices = (available: boolean) =>
    page.evaluate((ready) => {
      window.speechSynthesis.getVoices = () =>
        ready ? [{ lang: 'uk-UA' } as SpeechSynthesisVoice] : [];
      window.speechSynthesis.dispatchEvent(new Event('voiceschanged'));
    }, available);
  await changeVoices(true);
  await changeVoices(false);
  await show.getByRole('button', { name: 'хочу', exact: true }).click();
  await show.getByRole('button', { name: 'Вимкнути озвучення' }).click();
  await changeVoices(true);
  await show.getByRole('button', { name: 'Увімкнути озвучення' }).click();
  await show.getByRole('button', { name: 'ще', exact: true }).click();
  await expect.poll(() => spoken).toEqual(['ще/uk-UA/uk-UA']);
});

test('the heading follows the title and picture changes preserve custom captions and colour', async ({
  page,
}) => {
  await start(page);
  await expect(page.locator('h1')).toHaveText('Базові слова');
  await page.getByLabel('Назва дошки').fill('Мої слова');
  await page.getByLabel('Назва дошки').press('Enter');
  await expect(page.locator('h1')).toHaveText('Мої слова');
  await page.getByRole('button', { name: 'Клітинка 3, ще' }).click();
  const edit = page.getByRole('dialog', { name: 'Клітинка 3' });
  await edit.getByLabel('Колір').selectOption({ label: 'Дії' });
  for (const query of ['пити', 'їсти']) {
    if (query === 'їсти') await edit.getByLabel('Підпис').fill('ще раз');
    await edit.getByRole('button', { name: 'Змінити символ' }).click();
    const picker = page.getByRole('dialog', { name: 'Вибір символу' });
    await picker.getByRole('searchbox').fill(query);
    await picker.locator('[data-tile^="search:"]').first().click();
    await picker.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(edit.getByLabel('Підпис')).toHaveValue(query === 'пити' ? 'пити' : 'ще раз');
    await expect(edit.locator('option:checked')).toHaveText('Дії');
  }
});

for (const size of ['3×4', '4×6']) {
  test('kid mode fits every column on phones at ' + size, async ({ page }) => {
    await start(page);
    await page.getByLabel('Сітка').selectOption(size);
    if (size === '4×6') {
      for (const position of [4, 5]) {
        await page
          .getByRole('button', { name: 'Перемістити клітинку ' + position + ' вперед' })
          .click();
      }
    }
    await page.getByLabel('Складати речення').check();
    await page.getByRole('button', { name: 'Показати дитині' }).click();
    const grid = page.locator('app-talk-show .grid');
    await expect(grid).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      const metrics = await grid.evaluate((el) => ({
        picturesFit: [...el.querySelectorAll('img')].every(
          (img) => img.width > 0 && img.height > 0,
        ),
        labelsFit: [...el.querySelectorAll('button')].every(
          (button) => button.scrollHeight <= button.clientHeight + 1,
        ),
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        right: el.getBoundingClientRect().right,
        columns: getComputedStyle(el).gridTemplateColumns.split(' ').length,
      }));
      expect(metrics.picturesFit, String(width)).toBe(true);
      expect(metrics.labelsFit, String(width)).toBe(true);
      expect(metrics.columns).toBe(Number(size.split('×')[1]));
      expect(metrics.scrollWidth, String(width)).toBeLessThanOrEqual(metrics.clientWidth);
      expect(metrics.right).toBeLessThanOrEqual(width);
    }
  });
}

test('a restored board whose pictures are missing keeps every word as a label-only tile', async ({
  page,
}, testInfo) => {
  const problems: string[] = [];
  const notFound: string[] = [];
  page.on('pageerror', (error) => problems.push(String(error)));
  page.on('response', (response) => {
    if (response.status() === 404) notFound.push(new URL(response.url()).pathname);
  });
  page.on('console', (message) => {
    // The browser words a 404 as a console error; the responses are checked separately.
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
      problems.push(message.text());
    }
  });
  await start(page);
  const editorUrl = new URL(page.url()).pathname;

  await page.goto('/settings');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Зберегти резервну копію' }).click(),
  ]);
  const file = JSON.parse(await readFile((await download.path())!, 'utf8'));
  const words = file.talkBoards[0].cells.filter(Boolean).length;
  expect(words).toBeGreaterThan(10);
  // The file arrives without any picture.
  file.symbols = [];
  const withoutPictures = testInfo.outputPath('without-pictures.json');
  await writeFile(withoutPictures, JSON.stringify(file));

  await page.getByRole('button', { name: 'Видалити всі дані' }).click();
  const erase = page.getByRole('dialog', { name: 'Видалити всі дані?' });
  await erase.getByLabel('Введіть ВИДАЛИТИ для підтвердження').fill('ВИДАЛИТИ');
  await erase.getByRole('button', { name: 'Видалити всі дані' }).click();
  await expect(page.getByText('Усі локальні дані видалено.')).toBeVisible();

  await page
    .locator('input[type="file"][aria-label="Файл резервної копії"]')
    .setInputFiles(withoutPictures);
  const restore = page.getByRole('dialog', { name: 'Відновити дані' });
  await restore.getByRole('button', { name: 'Об’єднати' }).click();
  await expect(page.getByText('Дані об’єднано.')).toBeVisible();

  // The editor lists every word, as text only.
  await page.goto(editorUrl);
  await expect(page.getByLabel('Назва дошки')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Клітинка 1, я' })).toBeVisible();
  const editor = page.locator('.grid app-symbol-card');
  await expect(editor.locator('button.is-label-only')).toHaveCount(words);
  await expect(editor.locator('img, .pictogram-placeholder')).toHaveCount(0);

  // The child's view too: tapping a word still puts it in the sentence strip.
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  const show = page.getByRole('dialog', { name: /Режим показу/ });
  await expect(show.locator('app-symbol-card button.is-label-only')).toHaveCount(words);
  await expect(show.locator('img, .pictogram-placeholder')).toHaveCount(0);
  await show.getByRole('button', { name: 'я', exact: true }).click();
  await expect(show.locator('output')).toHaveText('я');
  expect(await horizontalOverflow(page)).toBe(0);
  expect(problems).toEqual([]);
  // The only missing file is the voice list the test setup withholds: no picture was requested.
  expect([...new Set(notFound)]).toEqual(['/audio/manifest.json']);
});

test('a saved board in the list opens in the child view and in the print preview', async ({
  page,
}) => {
  await start(page, 'Порожня дошка');
  const title = (await page.getByLabel('Назва дошки').inputValue()).trim();
  await page.goto('/talk');
  const row = page.locator('.saved', { hasText: title });
  await row.getByRole('link', { name: `Показати дошку «${title}»` }).click();
  await expect(page).toHaveURL(/\/talk\/[^/]+\/show$/);
  await expect(page.getByRole('dialog')).toBeVisible();

  await page.goto('/talk');
  await page
    .locator('.saved', { hasText: title })
    .getByRole('link', { name: /^Друк дошки/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Друк на A4' })).toBeVisible();
  // The print flag leaves the URL, so reload and Back land on the editor, not the preview.
  await expect(page).toHaveURL(/\/talk\/[^/?]+$/);
  await page.getByRole('button', { name: '← До редагування' }).click();
  await expect(page.getByLabel('Назва дошки')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Назва дошки')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Друк на A4' })).toHaveCount(0);
  await page.goto('/talk');
  await page.goBack();
  await expect(page.getByLabel('Назва дошки')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Друк на A4' })).toHaveCount(0);
});

test('the sentence bar shows a picture with every word and stays inside the page at phone width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await mockSpeech(page);
  await start(page);
  await openTalkSettings(page);
  await page.getByLabel('Складати речення').check();
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  const show = page.getByRole('dialog', { name: /Режим показу/ });
  const bar = show.getByRole('status', { name: 'Слова' });
  const say = (word: string) =>
    show.getByRole('button', { name: word, exact: true }).first().click();
  for (const word of ['я', 'хочу', 'ще']) await say(word);
  // A quick second tap adds nothing; the same word again needs a short pause.
  await say('ще');
  await expect(bar).toHaveText('я хочу ще');
  await page.waitForTimeout(600);
  for (const word of ['ще', 'я', 'хочу']) await say(word);
  await expect(bar).toHaveText('я хочу ще ще я хочу');
  await expect(bar.locator('.word')).toHaveCount(6);
  await expect(bar.locator('.word img')).toHaveCount(6);
  // The words stay readable text for a screen reader: the pictures are decoration.
  await expect(bar.locator('img[alt=""]')).toHaveCount(6);
  expect(await horizontalOverflow(page)).toBe(0);
  const box = await bar.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);
});

test('the saved-board row keeps its actions inside the page at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await start(page, 'Порожня дошка');
  await page.goto('/talk');
  await expect(
    page
      .locator('.saved')
      .first()
      .getByRole('link', { name: /^Показати/ }),
  ).toBeVisible();
  expect(await horizontalOverflow(page)).toBe(0);
});

test('talk: a new title is stored without leaving the field', async ({ page }) => {
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Урок' }).click();
  const title = page.getByLabel('Назва дошки');
  await title.fill('');
  await title.pressSequentially('Мій новий клас', { delay: 20 });
  await expect(page.getByRole('heading', { level: 1, name: 'Мій новий клас' })).toBeVisible();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await expect(title).toBeFocused();
  await expect(title).toHaveValue('Мій новий клас');
  await page.reload();
  await expect(title).toHaveValue('Мій новий клас');

  // The browser's Back button takes no focus from the field, so there is no `change` event.
  await title.fill('Четвертий клас');
  await page.goBack();
  await expect(page.locator('.saved', { hasText: 'Четвертий клас' })).toBeVisible();
});

test('a picture of another word takes the old recording away and says so; Cancel brings it back', async ({
  page,
}) => {
  await mockMedia(page);
  await start(page, 'Їдальня');
  await page.getByRole('button', { name: 'Клітинка 8, вода' }).click();
  const dialog = page.getByRole('dialog', { name: 'Клітинка 8' });
  await dialog.getByRole('button', { name: 'Записати голос: вода' }).click();
  await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
  await expect(dialog.getByRole('button', { name: 'Прослухати' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  const pickAnother = async () => {
    await page.getByRole('button', { name: 'Клітинка 8, вода' }).click();
    await dialog.getByRole('button', { name: 'Змінити символ' }).click();
    const picker = page.getByRole('dialog', { name: 'Вибір символу' });
    await picker.getByRole('searchbox').fill('їсти');
    await picker.locator('[data-tile^="search:"]').first().click();
    await picker.getByRole('button', { name: 'Додати', exact: true }).click();
    await expect(dialog.getByLabel('Підпис')).toHaveValue('їсти');
    await expect(
      dialog.getByRole('status').filter({ hasText: 'тому запис голосу прибрано' }),
    ).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Прослухати' })).toHaveCount(0);
  };
  await pickAnother();
  await dialog.getByRole('button', { name: 'Скасувати' }).click();
  await page.getByRole('button', { name: 'Клітинка 8, вода' }).click();
  await expect(dialog.getByRole('button', { name: 'Прослухати' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Скасувати' }).click();

  await pickAnother();
  await dialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByRole('button', { name: 'Клітинка 8, їсти' })).toBeVisible();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Клітинка 8, їсти' }).click();
  await expect(dialog.getByRole('button', { name: 'Записати голос: їсти' })).toBeVisible();
});

test('the voice files of a board are fetched before the first tap, two at a time', async ({
  page,
}) => {
  // The dev server has no service worker: pretend that one controls the page.
  await page.addInitScript(() =>
    Object.defineProperty(navigator.serviceWorker, 'controller', { get: () => ({}) }),
  );
  const words = TOPICS.find((topic) => topic.title === 'Їдальня')!.words;
  const files = words.map((_, i) => `f${i}.mp3`);
  await page.route('**/audio/manifest.json', (route) =>
    route.fulfill({ json: Object.fromEntries(words.map((word, i) => [word, files[i]])) }),
  );
  const requested: string[] = [];
  let inFlight = 0;
  let peak = 0;
  await page.route('**/audio/uk/*.mp3', async (route) => {
    requested.push(new URL(route.request().url()).pathname.split('/').pop()!);
    peak = Math.max(peak, ++inFlight);
    await new Promise((resolve) => setTimeout(resolve, 40));
    inFlight--;
    await route.fulfill({ body: Buffer.alloc(300, 1), contentType: 'audio/mpeg' });
  });
  await start(page, 'Їдальня');
  await expect.poll(() => requested.length).toBe(files.length);
  expect([...requested].sort()).toEqual([...files].sort());
  expect(peak).toBe(2);

  // The child's view and another save ask for nothing twice.
  await page.getByLabel('Складати речення').check();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  await expect(page.getByRole('dialog', { name: /Режим показу/ })).toBeVisible();
  await page.waitForTimeout(500);
  expect(requested).toHaveLength(files.length);
});

for (const [width, height, scale, cellsBy] of [
  [320, 568, 100, 560],
  [390, 844, 100, 560],
  [320, 568, 200, 1400],
  [390, 844, 200, 1400],
]) {
  test(`editor at ${width}×${height}, text ${scale} %: cells near the top, a whole cell dialog`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await start(page, 'Урок');
    await page.addStyleTag({ content: `html { font-size: ${scale}% !important }` });
    await page.evaluate(() => document.fonts.ready);
    const cell = page.locator('#talk-cell-0');
    const top = await cell.evaluate((el) => el.getBoundingClientRect().top + scrollY);
    expect(top).toBeLessThan(cellsBy);
    expect(await horizontalOverflow(page)).toBe(0);

    // The settings are one key press away, and stay open over a change.
    const summary = page.locator('summary', { hasText: 'Налаштування дошки' });
    const title = page.getByLabel('Назва дошки');
    await expect(title).toBeHidden();
    await summary.press('Enter');
    await expect(title).toBeVisible();
    await page.getByLabel('Складати речення').check();
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await expect(title).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
    await summary.press('Enter');
    await expect(title).toBeHidden();

    await page.getByRole('button', { name: /^Клітинка 1,/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Клітинка 1' });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await brokenWords(dialog.getByRole('button'))).toEqual([]);
    const bar = dialog.locator('.dialog-end');
    const change = dialog.getByRole('button', { name: 'Змінити символ' });
    if (scale === 100) await expectInsideViewport(page, change);
    // Every control can be reached above the bar that stays in sight.
    for (const control of await dialog.locator(':is(input, select, button)').all()) {
      if (await control.evaluate((el) => !!el.closest('.dialog-end'))) continue;
      await control.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const box = (await control.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual((await dialog.boundingBox())!.y);
      expect(box.y + box.height).toBeLessThanOrEqual((await bar.boundingBox())!.y);
    }
    await expectInsideViewport(page, dialog.getByRole('button', { name: 'Зберегти' }));
  });
}

test('on a wide screen the board settings are always open', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  await expect(page.getByLabel('Сітка')).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByLabel('Сітка')).toBeVisible();
  await expect(page.locator('.settings summary')).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByLabel('Сітка')).toBeHidden();

  // The keyboard of a tablet makes the page low: the field being typed in stays.
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.getByLabel('Назва дошки').click();
  await page.setViewportSize({ width: 1180, height: 400 });
  await expect(page.locator('.settings summary')).toBeVisible();
  await expect(page.getByLabel('Назва дошки')).toBeFocused();
});
