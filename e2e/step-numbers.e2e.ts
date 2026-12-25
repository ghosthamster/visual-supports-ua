// The numbers of a schedule count the steps to do: no empty place and no cancelled step.
import { expect, test } from './fixtures';
import { setStyle, storeSchedule } from './own-schedule';

test('the editor, the child and every print give a step the same number', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('heading', { name: 'Мої дошки' }).waitFor();
  const step = { photo: true };
  await storeSchedule(page, 'day', 'Ранок', [
    { ...step, label: 'вмитися' },
    {},
    { ...step, label: 'гуляти', cancelled: true },
    { ...step, label: 'малювати', replaces: true },
    {},
    { ...step, label: 'снідати' },
  ]);
  const numbers = page.locator('.step-index:visible');
  for (const orientation of ['vertical', 'horizontal'] as const) {
    await setStyle(page, 'day', { orientation });
    for (const view of ['edit', 'show', 'print']) {
      await page.goto(`/board/day/${view}`);
      await expect(numbers, `${orientation} ${view}`).toHaveText(['1', '–', '2', '3']);
    }
    // An empty place prints with its room for a card.
    await expect(page.locator('app-print-sheet app-symbol-card')).toHaveCount(6);
  }
  await setStyle(page, 'day', { printFormat: 'whiteboard' });
  await page.goto('/board/day/print');
  await expect(page.locator('.step-number')).toHaveText(['1', '–', '2', '3']);
});
