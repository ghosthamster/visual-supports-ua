import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';

export const KID_SESSION_KEY = 'vs-ua-kid-session';

export async function solveAdultGateQuestion(dialog: Locator): Promise<number> {
  const text = (await dialog.locator('.adult-gate__question').textContent()) ?? '';
  const match = /(\d+)\s*\+\s*(\d+)/.exec(text);
  if (!match) {
    throw new Error(`Could not parse adult gate question: ${text}`);
  }
  return Number(match[1]) + Number(match[2]);
}

/** Opens the adult gate with the keyboard (focus + Enter) and answers it correctly. */
export async function exitAsAdult(page: Page): Promise<void> {
  await page.locator('.kid-exit-btn').focus();
  await page.keyboard.press('Enter');
  const gateDialog = page.getByRole('dialog', { name: 'Вихід для дорослого' });
  await expect(gateDialog).toBeVisible();
  const answer = await solveAdultGateQuestion(gateDialog);
  await page.keyboard.type(String(answer));
  await page.keyboard.press('Enter');
  await page.waitForURL(/\/kid\/setup$/);
}

/** Creates a saved board, a social story, and a talk board using the built-in templates. */
export async function seedThreeSupports(page: Page): Promise<{
  boardId: string;
  boardTitle: string;
  storyId: string;
  storyTitle: string;
  talkId: string;
  talkTitle: string;
}> {
  // 1. Create a board from a ready template so it has pictograms.
  await page.goto('/');
  await page
    .getByRole('button', { name: /Спочатку → Потім/ })
    .first()
    .click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  const boardId = /\/board\/([^/]+)\/edit$/.exec(page.url())![1];
  const boardTitle = await page.getByLabel('Назва дошки').inputValue();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  // 2. Create a social story from a template.
  await page.goto('/stories');
  await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
  await page.waitForURL(/\/stories\/[^/]+\/edit$/);
  const storyId = /\/stories\/([^/]+)\/edit$/.exec(page.url())![1];
  const storyTitle = await page.getByLabel('Назва історії').inputValue();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  // 3. Create a talk board from a topic.
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Урок' }).click();
  await page.waitForURL(/\/talk\/[^/]+$/);
  const talkId = /\/talk\/([^/]+)$/.exec(page.url())![1];
  const talkTitle = await page.getByLabel('Назва дошки').inputValue();
  await expect(page.getByText('✓ Збережено')).toBeVisible();

  return { boardId, boardTitle, storyId, storyTitle, talkId, talkTitle };
}

/** On /kid/setup: adds one tile of each type (board, story, talk board, 1-minute timer). */
export async function addAllTiles(
  page: Page,
  titles: { boardTitle: string; storyTitle: string; talkTitle: string },
): Promise<void> {
  await page.getByRole('button', { name: `Додати дошку «${titles.boardTitle}»` }).click();
  await page.getByRole('button', { name: `Додати історію «${titles.storyTitle}»` }).click();
  await page
    .getByRole('button', { name: `Додати дошку спілкування «${titles.talkTitle}»` })
    .click();
  await page.getByRole('button', { name: '1 хв', exact: true }).click();
  await page.getByRole('button', { name: /Додати таймер · 1 хв/ }).click();
  await expect(page.locator('.selected-item')).toHaveCount(4);
}

/** Starts a child session from /kid/setup and waits for the tile screen. */
export async function launchKidScreen(page: Page, tiles: number): Promise<void> {
  await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
  await page.waitForURL(/\/kid$/);
  await expect(page.locator('.kid-tile')).toHaveCount(tiles);
}

/** Nothing of the adult shell is in the DOM or reachable by link. */
export async function expectNoAdultShell(page: Page): Promise<void> {
  for (const selector of [
    'header.app-header',
    'footer.app-footer',
    'nav[aria-label="Основна навігація"]',
    'app-update',
    '.update-banner',
    '#more-nav-popover',
    'a[href]',
  ]) {
    await expect(page.locator(selector), selector).toHaveCount(0);
  }
}

/** Tabs through the page and checks that focus never lands on a link. */
export async function expectNoLinkReachableByKeyboard(page: Page): Promise<void> {
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const tag = await page.evaluate(() => document.activeElement?.tagName ?? '');
    expect(tag, `focus after Tab #${i + 1}`).not.toBe('A');
  }
}
