import type { Page } from '@playwright/test';
import { seedChildren } from './children-helpers';
import { brokenWords, expect, horizontalOverflow, test } from './fixtures';

const note = (page: Page) => page.getByRole('note', { name: 'Нагадування про резервну копію' });
const cards = (page: Page) => page.locator('app-board-card');

/** Boards made long ago, none of them ever saved to a file. */
async function openWithBoards(page: Page, count = 6): Promise<void> {
  await seedChildren(page, {
    boards: Array.from({ length: count }, (_, i) => ({ id: `b${i}`, title: `Дошка ${i}` })),
  });
  await expect(cards(page)).toHaveCount(count);
}

test('a teacher without a copy is reminded, saves one, and the reminder is gone', async ({
  page,
}) => {
  await openWithBoards(page);
  await expect(note(page)).toBeVisible();
  // It takes no focus.
  await expect(page.locator('body')).toBeFocused();
  await note(page).getByRole('link', { name: 'Зберегти копію' }).click();
  await expect(page.locator('#backup')).toBeFocused();
  await expect(page.locator('#backup')).toBeInViewport();
  const last = page.getByTestId('last-copy');
  await expect(last).toHaveText('Остання копія: дата з’явиться тут, коли ви збережете копію.');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Зберегти резервну копію' }).click();
  await download;
  await expect(last).toHaveText(/^Остання копія: \d+ \S+ \d{4} р\.$/);

  await page.goto('/');
  await expect(cards(page)).toHaveCount(6);
  await expect(note(page)).toHaveCount(0);
});

test('«Нагадати пізніше» holds for two weeks', async ({ page }) => {
  await page.clock.install();
  await openWithBoards(page);
  await note(page).getByRole('button', { name: 'Нагадати пізніше' }).click();
  await expect(note(page)).toHaveCount(0);
  await expect(page.locator('#saved')).toBeFocused();
  await page.reload();
  await expect(cards(page)).toHaveCount(6);
  await expect(note(page)).toHaveCount(0);
  await page.clock.setSystemTime(Date.now() + 15 * 24 * 60 * 60 * 1000);
  await page.reload();
  await expect(note(page)).toBeVisible();
});

test('a few boards are no reason, and other pages never remind', async ({ page }) => {
  await openWithBoards(page, 4);
  await expect(note(page)).toHaveCount(0);
  await openWithBoards(page, 6);
  await expect(note(page)).toBeVisible();
  for (const url of ['/board/b1/show', '/board/b1/print', '/kid']) {
    await page.goto(url);
    await expect(page.locator('main')).toBeAttached();
    await page.waitForLoadState('networkidle');
    await expect(note(page), url).toHaveCount(0);
  }
});

test('the reminder does not push the list down after it is drawn', async ({ page }) => {
  await openWithBoards(page);
  await page.addInitScript(() => {
    const tops: number[] = [];
    Object.assign(window, { tops });
    const watch = () => {
      const card = document.querySelector('app-board-card');
      if (card) tops.push(Math.round(card.getBoundingClientRect().top + scrollY));
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  await page.reload();
  await expect(note(page)).toBeVisible();
  const seen = () => page.evaluate(() => (window as unknown as { tops: number[] }).tops);
  await expect.poll(async () => (await seen()).length).toBeGreaterThan(20);
  const tops = await seen();
  // The fonts may move it by a line at most; the reminder is much higher.
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(40);
});

test('320 px with 200 % text: the reminder fits', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openWithBoards(page);
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  await expect.poll(() => horizontalOverflow(page)).toBe(0);
  await expect(note(page)).toBeVisible();
  const box = (await note(page).boundingBox())!;
  for (const control of await note(page).locator('a, button').all()) {
    const { x, width, height } = (await control.boundingBox())!;
    expect(x).toBeGreaterThanOrEqual(box.x);
    expect(x + width).toBeLessThanOrEqual(box.x + box.width);
    expect(height).toBeGreaterThanOrEqual(56);
  }
  expect(await brokenWords(note(page))).toEqual([]);
});
