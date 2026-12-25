// The guide «Візуальний розклад: як почати» and the public pages of ready boards, scales and topics.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';
import { KID_SESSION_KEY } from './kid-helpers';

const TITLE = 'Візуальний розклад: як почати';
const guide = (page: Page) => page.getByRole('heading', { level: 1, name: TITLE });

test('the guide opens from «Більше», the welcome banner and /about', async ({ page }) => {
  await page.goto('/');
  await page.locator('app-welcome-hero').getByRole('link', { name: TITLE }).click();
  await expect(guide(page)).toBeVisible();
  await expect(page).toHaveTitle(`${TITLE} — Візуальні підтримки`);

  await page.goto('/about');
  await page.getByRole('main').getByRole('link', { name: TITLE }).click();
  await expect(guide(page)).toBeVisible();

  await page.goto('/settings');
  await page.getByRole('button', { name: 'Більше' }).click();
  const link = page.locator('#more-nav-popover').getByRole('link', { name: 'Як почати' });
  await link.click();
  await expect(guide(page)).toBeVisible();
  await page.getByRole('button', { name: 'Більше' }).click();
  await expect(link).toHaveAttribute('aria-current', 'page');
});

test('every button of the guide opens the thing it names', async ({ page }) => {
  await page.goto('/start');
  const links = page.locator('.links a');
  await expect(links).toHaveCount(9);
  const all = await links.evaluateAll((list) =>
    list.map((a) => [a.getAttribute('href')!, a.textContent!.trim()]),
  );
  const headings: Record<string, string> = {
    '/templates/lesson-break': 'Спочатку — потім: урок → перерва',
    '/passports': 'Паспорт дитини',
  };
  for (const [href, text] of all) {
    await links.filter({ hasText: text }).click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    const heading = headings[href] ?? /«(.+)»/.exec(text)?.[1] ?? text.split(': ').pop()!;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(new RegExp(heading, 'i'));
    await page.goBack();
    await expect(guide(page)).toBeVisible();
  }
});

for (const [width, text] of [
  [320, '100%'],
  [320, '200%'],
  [1280, '200%'],
] as const) {
  test(`${width} px, text at ${text}: nothing is wider than the page`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    for (const path of [
      '/start',
      '/templates/wash-hands',
      '/scales/ready/noise',
      '/talk/ready/shop',
    ]) {
      await page.goto(path);
      await page.addStyleTag({ content: `html { font-size: ${text} !important }` });
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await horizontalOverflow(page), path).toBe(0);
      // A page that hides its overflow could still cut words.
      const cut = await page
        .locator('main :is(h1, h2, h3, p, li, a, button, strong)')
        .evaluateAll((list) =>
          list
            .filter((el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
            .map((el) => el.textContent),
        );
      expect(cut, path).toEqual([]);
    }
  });
}

test('the guide prints on one A4 sheet, in every theme, without the buttons', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('vs-ua-theme', 'night'));
  await page.goto('/start');
  await expect(page.getByRole('button', { name: 'Надрукувати пам’ятку' })).toHaveAttribute(
    'aria-describedby',
    'print-hint',
  );
  await expect(page.locator('#print-hint')).toBeVisible();
  // The width between the margins, so the height is that of the real sheet.
  await page.setViewportSize({ width: Math.round((186 * 96) / 25.4), height: 900 });
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.links').first()).toBeHidden();
  await expect(page.locator('#print-hint')).toBeHidden();
  await expect(page.locator('app-start-page h3').first()).toHaveCSS('color', 'rgb(0, 0, 0)');
  const mm = await page
    .locator('app-start-page')
    .evaluate((el) => (el.getBoundingClientRect().height * 25.4) / 96);
  // 273 mm between the margins; Firefox may need up to 14 mm more at the bottom.
  expect(mm).toBeGreaterThan(150);
  expect(mm).toBeLessThan(255);
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  const boxes = [...pdf.matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)];
  expect(boxes.map(([, ...size]) => size.map((pt) => Math.round((+pt / 72) * 25.4)))).toEqual([
    [210, 297],
  ]);
});

for (const [path, title, cards, editor, field] of [
  [
    '/templates/wash-hands',
    'Алгоритм миття рук у картинках',
    7,
    /\/board\/[^/]+\/edit$/,
    'Мити руки крок за кроком',
  ],
  [
    '/scales/ready/voice',
    'Шкала для дітей «Мій голос»',
    5,
    /\/scales\/(?!ready)[^/]+$/,
    'Мій голос',
  ],
  ['/talk/ready/canteen', 'Дошка спілкування «Їдальня»', 12, /\/talk\/(?!ready)[^/]+$/, 'Їдальня'],
] as const) {
  test(`${path} opens at the ready item, and «Створити» makes a copy`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveTitle(`${title} — Візуальні підтримки`);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
      'href',
      `https://visualhelp.party${path}`,
    );
    await expect(page.getByRole('heading', { level: 1, name: field })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Картки' }).getByRole('listitem')).toHaveCount(
      cards,
    );
    await page.getByRole('button', { name: 'Створити свою копію' }).click();
    await page.waitForURL(editor);
    await expect
      .poll(() =>
        page
          .locator('input')
          .evaluateAll((list) => list.map((input) => (input as HTMLInputElement).value)),
      )
      .toContain(field);
    // The pressed button is gone: the keyboard and the screen reader go on at the start of the
    // editor. Not in a field: a phone would open its keyboard over the copy.
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveText(path.startsWith('/templates') ? 'Редактор дошки' : field);
    await expect(heading).toBeFocused();
    await expect(heading).toHaveCSS('outline-style', 'none');
  });
}

test('a wrong address says so and offers the ready ones', async ({ page }) => {
  for (const path of ['/templates/nothing', '/scales/ready/nothing', '/talk/ready/nothing']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Сторінку не знайдено' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Створити свою копію' })).toHaveCount(0);
    await expect(page.locator('.others a')).toHaveCount(6);
  }
});

test('a child session keeps the child away from the guide and the ready pages', async ({
  page,
}) => {
  await page.addInitScript((key) => sessionStorage.setItem(key, '1'), KID_SESSION_KEY);
  for (const path of ['/start', '/templates/tokens', '/scales/ready/voice', '/talk/ready/shop']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/kid$/);
  }
});

// «День» and «Ніч» are in a11y.e2e.ts.
test('axe, contrast theme', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('vs-ua-theme', 'contrast'));
  for (const path of [
    '/start',
    '/templates/wash-hands',
    '/scales/ready/noise',
    '/talk/ready/shop',
  ]) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations.filter(({ impact }) => impact === 'serious' || impact === 'critical'),
      path,
    ).toEqual([]);
  }
});
