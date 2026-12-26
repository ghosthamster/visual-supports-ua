import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * In WebKit a Blob read from IndexedDB is a file, and storing that same Blob again can lose the
 * file for good. A picture must survive every write of its own record: being used again, renamed
 * or starred. Only the `webkit` project, on its profile on disk, can fail here.
 */

/** At least `count` pictures come from the database, and all of them show. */
async function expectPictures(page: Page, scope: string, count: number): Promise<void> {
  const pictures = page.locator(`${scope} img[src^="blob:"]`);
  await expect
    .poll(
      () =>
        pictures.evaluateAll((images, least) => {
          // Off-screen pictures load only when they come near.
          for (const image of images as HTMLImageElement[]) image.loading = 'eager';
          const shown = (images as HTMLImageElement[]).map((image) =>
            image.complete ? image.naturalWidth > 0 : 'loading',
          );
          return shown.length >= least ? [...new Set(shown)] : shown.length;
        }, count),
      { message: `stored pictures in ${scope} are shown` },
    )
    .toEqual([true]);
}

test('a ready board made again shows its stored pictures in the editor and the show mode', async ({
  page,
}) => {
  const title = 'Мити руки крок за кроком';
  for (let round = 0; round < 3; round++) {
    await page.goto('/templates');
    await page.locator('.template-tile').filter({ hasText: title }).click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    await expectPictures(page, 'main', 7);
  }
  await page.getByRole('link', { name: 'Показати дитині' }).click();
  await expectPictures(page, 'dialog', 7);
});

test('a ready story shows its stored pictures in the editor and the reader', async ({ page }) => {
  for (const title of ['Я мию руки', 'Я мию руки']) {
    await page.goto('/stories');
    await page.getByRole('button', { name: `Створити копію історії «${title}»` }).click();
    await page.waitForURL(/\/stories\/[^/]+\/edit$/);
    await expectPictures(page, 'main', 4);
  }
  await page.getByRole('link', { name: 'Читати' }).click();
  await expectPictures(page, 'body', 1);
});

test('a picture is still stored after its record was starred and renamed', async ({ page }) => {
  await page.goto('/templates');
  await page.locator('.template-tile').filter({ hasText: 'Мити руки крок за кроком' }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await expectPictures(page, 'main', 7);

  await page.goto('/symbols');
  await expectPictures(page, '.grid', 7);
  for (let left = 7; left; left--) {
    const star = page.getByRole('button', { name: /^Додати в улюблені/ });
    await expect(star).toHaveCount(left);
    await star.first().click();
  }
  await expect(page.getByRole('button', { name: 'Улюблені (7)' })).toBeVisible();
  await page
    .getByRole('button', { name: /^Змінити підпис/ })
    .first()
    .click();
  await page.getByLabel('Новий підпис').fill('Новий підпис картинки');
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByText('Новий підпис картинки')).toBeVisible();
  await expectPictures(page, '.grid', 7);
  await page.reload();
  await expect(page.getByText('Новий підпис картинки')).toBeVisible();
  await expectPictures(page, '.grid', 7);
});
