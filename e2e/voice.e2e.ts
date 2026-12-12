import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

interface FakeVoice {
  name: string;
  lang: string;
  voiceURI: string;
  localService: boolean;
  default: boolean;
}

const COMPACT: FakeVoice = {
  name: 'Lesya',
  lang: 'uk-UA',
  voiceURI: 'compact-lesya',
  localService: true,
  default: true,
};
const NATURAL: FakeVoice = {
  name: 'Microsoft Polina Online (Natural) - Ukrainian (Ukraine)',
  lang: 'uk-UA',
  voiceURI: 'polina',
  localService: false,
  default: false,
};

async function mockSpeech(page: Page, voices: FakeVoice[]) {
  const spoken: string[] = [];
  await page.exposeFunction('recordSpeech', (line: string) => spoken.push(line));
  await page.addInitScript((list) => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: Object.assign(new EventTarget(), {
        getVoices: () => [{ name: 'Samantha', lang: 'en-US', voiceURI: 'sam' }, ...list],
        cancel: () => undefined,
        speak: (u: SpeechSynthesisUtterance) =>
          Reflect.get(window, 'recordSpeech')([u.text, u.voice?.voiceURI, u.rate].join('|')),
      }),
    });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        rate = 1;
        constructor(public text: string) {}
      },
    });
  }, voices);
  return spoken;
}

async function axeBlocking(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual(
    [],
  );
}

test('settings: auto voice is the best one, choice and speed are remembered and used', async ({
  page,
}) => {
  const spoken = await mockSpeech(page, [COMPACT, NATURAL]);
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Голос для читання вголос' });
  await expect(section).toBeVisible();
  const select = section.getByRole('combobox');
  await expect(select).toHaveValue('');
  await expect(select.locator('option')).toHaveText([
    'Автоматично (найкращий)',
    NATURAL.name,
    COMPACT.name,
  ]);
  await expect(section.getByText('Як отримати кращий український голос')).toHaveCount(0);

  await section.getByRole('button', { name: 'Прослухати' }).click();
  await expect.poll(() => spoken).toEqual(['Привіт! Я читатиму картки вголос.|polina|0.9']);

  await select.selectOption({ label: COMPACT.name });
  await section.getByLabel(/^Швидкість/).fill('0.7');
  await section.getByRole('button', { name: 'Прослухати' }).click();
  await expect
    .poll(() => spoken.at(-1))
    .toBe('Привіт! Я читатиму картки вголос.|compact-lesya|0.7');

  await page.reload();
  await expect(select).toHaveValue('compact-lesya');
  await expect(section.getByLabel(/^Швидкість/)).toHaveValue('0.7');
});

test('settings: a forgotten voice falls back to automatic', async ({ page }) => {
  await mockSpeech(page, [COMPACT]);
  await page.addInitScript(() =>
    localStorage.setItem('vs-ua-voice', JSON.stringify({ voiceURI: 'gone', rate: 1.2 })),
  );
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Голос для читання вголос' });
  await expect(section.getByRole('combobox')).toHaveValue('');
  await expect(section.getByLabel(/^Швидкість/)).toHaveValue('1.2');
});

for (const theme of ['day', 'night']) {
  test(`settings: help for basic voices is shown and accessible (${theme})`, async ({ page }) => {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      ['vs-ua-theme', theme],
    );
    await mockSpeech(page, [COMPACT]);
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Голос для читання вголос' });
    await section.getByText('Як отримати кращий український голос').click();
    await expect(section.getByText('Polina і Ostap')).toBeVisible();
    await expect(section.getByText('Lesya (покращений)')).toBeVisible();
    await expect(section.getByText('Синтез мовлення Google')).toBeVisible();
    await axeBlocking(page);
  });
}

test('settings: explains when no Ukrainian voice exists', async ({ page }) => {
  await mockSpeech(page, []);
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Голос для читання вголос' });
  await expect(
    section.getByText('Українського голосу на цьому пристрої не знайдено'),
  ).toBeVisible();
  await expect(section.getByRole('button', { name: 'Прослухати' })).toBeDisabled();
  await axeBlocking(page);
});

test('kid screens read aloud with the saved voice and speed', async ({ page }) => {
  const spoken = await mockSpeech(page, [COMPACT, NATURAL]);
  await page.addInitScript(() =>
    localStorage.setItem('vs-ua-voice', JSON.stringify({ voiceURI: 'compact-lesya', rate: 1 })),
  );
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Базові слова' }).click();
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'я', exact: true }).click();
  await expect.poll(() => spoken).toEqual(['я|compact-lesya|1']);
});
