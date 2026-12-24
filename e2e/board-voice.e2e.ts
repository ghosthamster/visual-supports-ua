import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { BackupFile, Board } from '../src/app/core/models';
import { mockMedia } from './fake-media';
import { brokenWords, expect, horizontalOverflow, test } from './fixtures';
import { type ScheduleStep, storeSchedule } from './own-schedule';

// The teacher's own voice on the cards of a board.

const STEPS = [
  { label: 'Одягаємо синю куртку', photo: true },
  { label: 'Взуваємо чоботи', photo: true },
  { label: 'Йдемо гуляти', photo: true },
];

async function openSchedule(page: Page, steps: ScheduleStep[] = STEPS) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
  await storeSchedule(page, 'walk', 'Прогулянка', steps);
  await page.goto('/board/walk/edit');
}

const card = (page: Page, number: number) =>
  page.getByRole('button', { name: new RegExp(`^Картка ${number}\\b`) });

async function record(page: Page, number: number, label: string) {
  await card(page, number).click();
  const dialog = page.getByRole('dialog', { name: `Картка ${number}` });
  await dialog.getByRole('button', { name: `Записати голос: ${label}` }).click();
  await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
  await expect(dialog.getByRole('button', { name: 'Прослухати' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(dialog).toBeHidden();
  await expect(card(page, number)).toBeFocused();
  await expect(card(page, number)).toHaveAccessibleName(/є запис голосу/);
}

/** Changes how a stored board looks, as «Налаштування дошки» would. */
async function setStyle(page: Page, id: string, style: Partial<Board['style']>) {
  await page.evaluate(
    ([id, style]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('boards', 'readwrite');
          const boards = tx.objectStore('boards');
          const get = boards.get(id);
          get.onsuccess = () =>
            boards.put({ ...get.result, style: { ...get.result.style, ...style } });
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    [id, style] as const,
  );
}

async function download(page: Page, name: string): Promise<{ path: string; text: string }> {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name }).click(),
  ]);
  const path = (await file.path())!;
  return { path, text: await readFile(path, 'utf8') };
}

test('a step speaks with the teacher’s voice in show mode and in the game, and survives a backup', async ({
  page,
}) => {
  test.slow();
  const { spoken, played } = await mockMedia(page);
  const voice = () => played.filter((src) => src === 'blob:').length;
  await openSchedule(page);
  await record(page, 1, 'Одягаємо синю куртку');
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  // Nothing about it leaves with a link or a file.
  await page.getByRole('button', { name: 'Поділитися' }).click();
  const share = page.getByRole('dialog', { name: 'Поділитися дошкою' });
  await expect(share.getByText('Ваші записи голосу на картках не передаються.')).toBeVisible();
  const shared = await download(page, 'Завантажити файл');
  expect(shared.text).toContain('Одягаємо синю куртку');
  expect(shared.text).not.toMatch(/recording|audio/i);
  await share.getByRole('button', { name: 'Закрити' }).click();

  // The backup has it, and brings it back after everything was deleted.
  await page.goto('/settings');
  const backup = await download(page, 'Зберегти резервну копію');
  const saved: BackupFile = JSON.parse(backup.text);
  expect(saved.schemaVersion).toBe(11);
  expect(saved.recordings).toHaveLength(1);
  expect(saved.boards[0].items[0].recordingId).toBe(saved.recordings![0].id);
  await page.getByRole('button', { name: 'Видалити всі дані' }).click();
  const erase = page.getByRole('dialog', { name: 'Видалити всі дані?' });
  await erase.getByLabel('Введіть ВИДАЛИТИ для підтвердження').fill('ВИДАЛИТИ');
  await erase.getByRole('button', { name: 'Видалити всі дані' }).click();
  await expect(page.getByText('Усі локальні дані видалено.')).toBeVisible();
  await page
    .locator('input[type="file"][aria-label="Файл резервної копії"]')
    .setInputFiles(backup.path);
  const restore = page.getByRole('dialog', { name: 'Відновити дані' });
  await restore.getByRole('button', { name: 'Об’єднати' }).click();
  await expect(page.getByText('Дані відновлено.')).toBeVisible();

  // The child hears it on a tap, and only then.
  await page.goto('/board/walk/show');
  const steps = page.locator('app-board-view button.symbol-card');
  await expect(steps).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Вимкнути озвучення' })).toBeVisible();
  expect(voice()).toBe(0);
  await steps.nth(1).click();
  await expect(steps.nth(1)).toHaveAttribute('aria-pressed', 'true');
  expect(voice()).toBe(0);
  await steps.nth(0).click();
  await expect.poll(voice).toBe(1);
  await page.getByRole('button', { name: 'Вимкнути озвучення' }).click();
  await steps.nth(0).click();
  await steps.nth(0).click();
  await expect(steps.nth(0)).toHaveAttribute('aria-pressed', 'true');
  expect(voice()).toBe(1);

  // «Що спочатку?» with this schedule.
  await page.goto('/games');
  await page.getByRole('button', { name: 'Що спочатку?', exact: true }).click();
  await page.getByRole('group', { name: 'Мої розклади' }).getByLabel('Прогулянка').check();
  await page.getByLabel('Усі по черзі').uncheck();
  await page.getByLabel('Озвучувати після натискання').check();
  await page.getByRole('button', { name: 'Почати гру' }).click();
  const game = page.getByRole('dialog');
  await game.getByRole('button', { name: 'Одягаємо синю куртку', exact: true }).click();
  await expect.poll(voice).toBe(2);
  expect(spoken).not.toContain('Одягаємо синю куртку');
  await game.getByRole('button', { name: 'Одягаємо синю куртку', exact: true }).click();
  await game.getByRole('button', { name: 'Взуваємо чоботи', exact: true }).click();
  await expect.poll(() => spoken).toContain('Взуваємо чоботи');
  expect(voice()).toBe(2);
});

test('«Зараз і далі» and «По одному кроку» have a button to listen', async ({ page }) => {
  const { played } = await mockMedia(page);
  const voice = () => played.filter((src) => src === 'blob:').length;
  await openSchedule(page);
  await record(page, 1, 'Одягаємо синю куртку');
  await page.getByRole('link', { name: 'Показати дитині' }).click();
  const listen = page.getByRole('button', { name: 'Прослухати: Одягаємо синю куртку' });
  let heard = 0;
  for (const view of ['Зараз і далі', 'По одному кроку']) {
    await page.locator('app-schedule-view-switch .trigger').click();
    await page
      .locator('app-schedule-view-switch')
      .getByRole('group', { name: 'Вигляд розкладу' })
      .getByRole('button', { name: view })
      .click();
    await expect(listen).toBeVisible();
    expect(voice()).toBe(heard);
    await listen.click();
    await expect.poll(voice).toBe(++heard);
    for (const width of [320, 1024]) {
      await page.setViewportSize({ width, height: 720 });
      await expect(listen).toBeInViewport({ ratio: 1 });
      const box = (await listen.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
  }
  // An arrow key moves on from the listen button too, which goes away with its step.
  await listen.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('Крок 2 з 3')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Готово, далі' })).toBeFocused();
  await expect(listen).toHaveCount(0);
  expect(voice()).toBe(heard);
});

test('the editor keeps a recording through Undo and «Повернути дошку»', async ({ page }) => {
  const { played } = await mockMedia(page);
  await openSchedule(page);
  await record(page, 2, 'Взуваємо чоботи');
  await card(page, 2).click();
  const dialog = page.getByRole('dialog', { name: 'Картка 2' });
  await dialog.getByRole('button', { name: 'Видалити запис' }).click();
  await expect(
    dialog.getByRole('button', { name: 'Записати голос: Взуваємо чоботи' }),
  ).toBeFocused();
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(card(page, 2)).not.toHaveAccessibleName(/є запис голосу/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();
  await page.locator('.undo').click();
  await expect(card(page, 2)).toHaveAccessibleName(/є запис голосу/);
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  await page.goto('/');
  await page.getByRole('button', { name: /^Інші дії/ }).click();
  await page.getByRole('button', { name: 'Видалити', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Видалити дошку' })
    .getByRole('button', { name: 'Видалити', exact: true })
    .click();
  await page.getByRole('button', { name: 'Повернути дошку' }).click();
  await expect(page.getByRole('heading', { name: 'Прогулянка' })).toBeVisible();
  await page.goto('/board/walk/show');
  await page.locator('app-board-view button.symbol-card').nth(1).click();
  await expect.poll(() => played.filter((src) => src === 'blob:').length).toBe(1);
});

test('a refused or missing microphone is explained in the card', async ({ page }) => {
  await mockMedia(page, 'denied');
  await openSchedule(page);
  await card(page, 1).click();
  const dialog = page.getByRole('dialog', { name: 'Картка 1' });
  await dialog.getByRole('button', { name: /^Записати голос/ }).click();
  await expect(dialog.getByRole('alert')).toContainText(/мікрофон/i);
  await expect(dialog.getByRole('button', { name: 'Готово' })).toBeEnabled();
});

for (const width of [320, 390]) {
  test(`the card dialog with a recording fits a phone, ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await mockMedia(page);
    await openSchedule(page);
    await record(page, 1, 'Одягаємо синю куртку');
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await card(page, 1).click();
    const dialog = page.getByRole('dialog', { name: 'Картка 1' });
    expect(
      await dialog.evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(0);
  });
}

const EIGHT = [
  'Прокидаємося',
  'Одягаємо синю куртку',
  'Чистимо зуби',
  'Снідаємо',
  'Взуваємо чоботи',
  'Йдемо до школи',
  'Привітаємося',
  'Сідаємо за парту',
].map((label) => ({ label, photo: true }));

for (const [width, height] of [
  [320, 640],
  [844, 390],
]) {
  for (const orientation of ['vertical', 'horizontal'] as const) {
    test(`the full list: a recorded step has a button to listen, ${orientation}, ${width}×${height}`, async ({
      page,
    }) => {
      const { played } = await mockMedia(page);
      const voice = () => played.filter((src) => src === 'blob:').length;
      await openSchedule(page, EIGHT);
      await record(page, 2, 'Одягаємо синю куртку');
      await record(page, 7, 'Привітаємося');
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await setStyle(page, 'walk', { orientation, showDoneColumn: width > 640 });
      await page.setViewportSize({ width, height });
      await page.goto('/board/walk/show');

      const steps = page.locator('app-board-view button.symbol-card');
      await expect(steps).toHaveCount(8);
      const listen = page.getByRole('button', { name: /^Прослухати: / });
      await expect(listen).toHaveCount(2);
      expect(voice()).toBe(0);
      for (const [i, step] of [1, 6].entries()) {
        const button = listen.nth(i);
        await button.scrollIntoViewIfNeeded();
        await expect(button).toBeInViewport({ ratio: 1 });
        const box = (await button.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        // It lies over no card, no number and no other button.
        const covered = await button.evaluate((element) => {
          const a = element.getBoundingClientRect();
          return [...document.querySelectorAll('.symbol-card, .step-index, .step-listen')].filter(
            (other) => {
              const b = other.getBoundingClientRect();
              return (
                other !== element &&
                a.left < b.right - 1 &&
                b.left < a.right - 1 &&
                a.top < b.bottom - 1 &&
                b.top < a.bottom - 1
              );
            },
          ).length;
        });
        expect(covered).toBe(0);
        await button.click();
        await expect.poll(voice).toBe(i + 1);
        await expect(steps.nth(step)).toHaveAttribute('aria-pressed', 'false');
      }
      await expect(page.getByText('Готово: 0 / 8')).toBeVisible();
      await listen.first().press('Enter');
      await expect.poll(voice).toBe(3);
      await expect(page.getByText('Готово: 0 / 8')).toBeVisible();
      expect(await horizontalOverflow(page)).toBe(0);
      expect(await brokenWords(page.locator('.schedule-row .card-label'))).toEqual([]);
      const { violations } = await new AxeBuilder({ page }).include('.schedule-board').analyze();
      expect(violations.filter(({ impact }) => /serious|critical/.test(impact ?? ''))).toEqual([]);
    });
  }
}

test('844×390: without recordings «Зараз» stays beside the number, so the card keeps its height', async ({
  page,
}) => {
  await openSchedule(page, EIGHT);
  await expect(card(page, 1)).toBeVisible();
  await setStyle(page, 'walk', { orientation: 'horizontal' });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/board/walk/show');
  const current = page.locator('.schedule-col.is-current');
  await expect(current).toBeVisible();
  await expect(page.locator('.step-listen')).toHaveCount(0);
  const number = (await current.locator('.step-index').boundingBox())!;
  const tag = (await current.locator('.step-now-tag').boundingBox())!;
  expect(tag.y).toBeLessThan(number.y + number.height);
  expect(tag.x).toBeGreaterThan(number.x + number.width);
});

test('an empty schedule shows the child no words for the teacher', async ({ page }) => {
  await openSchedule(page, [{}, {}]);
  await expect(page.locator('#empty-note')).toContainText('дитина побачить порожній екран');
  for (const showMode of ['all', 'nowNext', 'step'] as const) {
    await setStyle(page, 'walk', { showMode });
    await page.goto('/board/walk/show');
    const board = page.locator('.schedule-board');
    await expect(board).toBeVisible();
    await expect(board).not.toContainText(/редактор|символ|кроків/);
    await expect(board.getByRole('button')).toHaveCount(0);
  }
});
