import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addAllTiles, launchKidScreen, seedThreeSupports } from './kid-helpers';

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
const COMPACT_ID = 'compact-lesya|Lesya|uk-UA';
const NATURAL: FakeVoice = {
  name: 'Microsoft Polina Online (Natural) - Ukrainian (Ukraine)',
  lang: 'uk-UA',
  voiceURI: 'polina',
  localService: false,
  default: false,
};

interface SpeechMockOptions {
  /** Online voices fire an utterance error instead of speaking. */
  failRemote?: boolean;
  /**
   * Ukrainian voices only show up once the test calls `releaseVoices(page)` (English ones are
   * there at once). Waiting for a timer instead would make the "no voice yet" state depend on how
   * fast the page loads.
   */
  late?: boolean;
}

async function mockSpeech(page: Page, voices: FakeVoice[], options: SpeechMockOptions = {}) {
  const spoken: string[] = [];
  await page.exposeFunction('recordSpeech', (line: string) => spoken.push(line));
  await page.addInitScript(
    ([list, opts]) => {
      const english = { name: 'Samantha', lang: 'en-US', voiceURI: 'sam' };
      Object.defineProperty(window, 'speechSynthesis', {
        value: Object.assign(new EventTarget(), {
          getVoices: () =>
            !opts.late || Reflect.get(window, 'ukrainianVoicesReady')
              ? [english, ...list]
              : [english],
          cancel: () => undefined,
          speak: (u: SpeechSynthesisUtterance) => {
            Reflect.get(window, 'recordSpeech')([u.text, u.voice?.voiceURI, u.rate].join('|'));
            if (opts.failRemote && u.voice?.localService === false) {
              setTimeout(() => u.onerror?.({ error: 'network' } as SpeechSynthesisErrorEvent));
            }
          },
        }),
      });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: class {
          rate = 1;
          constructor(public text: string) {}
        },
      });
    },
    [voices, options] as const,
  );
  return spoken;
}

/** Lets the Ukrainian voices of a `late` mock appear, without any `voiceschanged` event. */
function releaseVoices(page: Page) {
  return page.evaluate(() => Reflect.set(window, 'ukrainianVoicesReady', true));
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
    `${NATURAL.name} (онлайн)`,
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
  await expect(select).toHaveValue(COMPACT_ID);
  await expect(section.getByLabel(/^Швидкість/)).toHaveValue('0.7');
  await expect(section.getByText('Швидкість: 0,7×')).toBeVisible();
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
    await expect(section.getByText('Системний голос → Керувати голосами')).toBeVisible();
    await expect(section.getByText('Налаштування → Синтез мовлення → Google')).toBeVisible();
    await expect(section.getByText('Озвучений вміст → Голоси → Українська')).toBeVisible();
    await expect(section.getByText('у Microsoft Edge є природні українські голоси')).toBeVisible();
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

test('settings: shows the online-voice note and finds voices that load late', async ({
  page,
}) => {
  const spoken = await mockSpeech(page, [COMPACT], { late: true });
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Голос для читання вголос' });
  await expect(section.getByText('можуть надсилати текст')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Прослухати' })).toBeDisabled();
  await releaseVoices(page);
  await expect(section.getByRole('button', { name: 'Прослухати' })).toBeEnabled();
  await section.getByRole('button', { name: 'Прослухати' }).click();
  await expect.poll(() => spoken).toEqual(['Привіт! Я читатиму картки вголос.|compact-lesya|0.9']);
});

test('settings: a failing online voice falls back to a local one; preview reports errors', async ({
  page,
}) => {
  const spoken = await mockSpeech(page, [COMPACT, NATURAL], { failRemote: true });
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Голос для читання вголос' });
  await section.getByRole('button', { name: 'Прослухати' }).click();
  await expect
    .poll(() => spoken.map((line) => line.split('|')[1]))
    .toEqual(['polina', 'compact-lesya']);
  await expect(section.getByRole('alert')).toHaveCount(0);

  // Only an online voice exists and it fails: the preview says so.
  const page2 = await page.context().newPage();
  const spoken2 = await mockSpeech(page2, [NATURAL], { failRemote: true });
  await page2.goto('/settings');
  const section2 = page2.getByRole('region', { name: 'Голос для читання вголос' });
  await section2.getByRole('button', { name: 'Прослухати' }).click();
  await expect(section2.getByRole('alert')).toContainText('Не вдалося озвучити');
  expect(spoken2).toHaveLength(1);
});

test('kid talk screen reads aloud with the saved voice and speed', async ({ page }) => {
  const spoken = await mockSpeech(page, [COMPACT, NATURAL]);
  await page.addInitScript(
    (voiceURI) => localStorage.setItem('vs-ua-voice', JSON.stringify({ voiceURI, rate: 1 })),
    COMPACT_ID,
  );
  const supports = await seedThreeSupports(page);
  await page.goto('/kid/setup');
  await addAllTiles(page, supports);
  await launchKidScreen(page, 4);
  await page.getByRole('button', { name: supports.talkTitle }).click();
  await page.waitForURL(/\/talk\/[^/]+\/show\?from=kid$/);
  const dialog = page.getByRole('dialog', { name: new RegExp(supports.talkTitle) });
  await expect(dialog).toBeVisible();
  await dialog.locator('app-symbol-card').first().click();
  await expect.poll(() => spoken.length).toBe(1);
  expect(spoken[0]).toMatch(/\|compact-lesya\|1$/);
});
