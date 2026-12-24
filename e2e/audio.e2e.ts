import type { Page } from '@playwright/test';
import { expect, horizontalOverflow, test } from './fixtures';

/** A short silent mono 8-bit WAV, so Chromium really decodes and plays it. */
function silentWav(): Buffer {
  const samples = 1600;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples, 40);
  return Buffer.concat([header, Buffer.alloc(samples, 128)]);
}

/** Records every Web Speech utterance and every audio file the page starts playing. */
async function mockOutputs(page: Page) {
  const spoken: string[] = [];
  const played: string[] = [];
  await page.exposeFunction('recordSpoken', (text: string) => spoken.push(text));
  await page.exposeFunction('recordPlayed', (src: string) => played.push(src));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: Object.assign(new EventTarget(), {
        getVoices: () => [{ lang: 'uk-UA' }],
        cancel: () => undefined,
        speak: (u: SpeechSynthesisUtterance) => {
          Reflect.get(window, 'recordSpoken')(u.text);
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
    const play = HTMLMediaElement.prototype.play;
    const watched = new WeakSet<HTMLMediaElement>();
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      // The silent unlock is paused immediately. Observe each reused element just once.
      if (!watched.has(this)) {
        watched.add(this);
        this.addEventListener('playing', () => Reflect.get(window, 'recordPlayed')(this.src));
      }
      return play.call(this);
    };
  });
  return { spoken, played };
}

async function openShow(page: Page) {
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Базові слова' }).click();
  await expect(page.getByLabel('Назва дошки')).toBeVisible();
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  return page.getByRole('dialog', { name: /Режим показу/ });
}

test('dictionary words play their voice file; other words and broken files use the device voice', async ({
  page,
}) => {
  const { spoken, played } = await mockOutputs(page);
  const requested: { path: string; range?: string }[] = [];
  await page.route('**/audio/manifest.json', (route) =>
    route.fulfill({ json: { я: 'aaaa.mp3', хочу: 'bbbb.mp3' } }),
  );
  await page.route('**/audio/uk/*.mp3', (route) => {
    const file = new URL(route.request().url()).pathname;
    requested.push({ path: file, range: route.request().headers()['range'] });
    if (file.endsWith('bbbb.mp3')) return route.fulfill({ status: 404 });
    return route.fulfill({ body: silentWav(), contentType: 'audio/wav' });
  });
  const show = await openShow(page);

  // The very first tap: no retries, and the file is played.
  await show.getByRole('button', { name: 'я', exact: true }).click();
  await expect.poll(() => played[0]).toMatch(/^blob:/);
  expect(played).toHaveLength(1);
  const spokenSoFar = spoken.length;

  await show.getByRole('button', { name: 'хочу', exact: true }).click();
  // The file is missing: the word is read by the device voice instead.
  await expect.poll(() => spoken.slice(spokenSoFar)).toContain('хочу');

  // Not in the manifest: device voice, no file.
  const before = played.length;
  await show.getByRole('button', { name: 'ще', exact: true }).click();
  await expect.poll(() => spoken).toContain('ще');
  expect(played.length).toBe(before);
  expect(requested).toEqual([
    { path: '/audio/uk/aaaa.mp3', range: undefined },
    { path: '/audio/uk/bbbb.mp3', range: undefined },
  ]);
});

test('«Сказати» speaks every word of the sentence with its own voice: voice file, else device', async ({
  page,
}) => {
  const { spoken, played } = await mockOutputs(page);
  await page.route('**/audio/manifest.json', (route) =>
    route.fulfill({ json: { я: 'aaaa.mp3', хочу: 'bbbb.mp3' } }),
  );
  await page.route('**/audio/uk/*.mp3', (route) =>
    route.fulfill({ body: silentWav(), contentType: 'audio/wav' }),
  );
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Базові слова' }).click();
  await page.getByLabel('Складати речення').check();
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  const show = page.getByRole('dialog', { name: /Режим показу/ });
  for (const [word, count] of [
    ['я', 1],
    ['хочу', 2],
  ] as const) {
    await show.getByRole('button', { name: word, exact: true }).click();
    await expect.poll(() => played.length).toBe(count);
  }
  await show.getByRole('button', { name: 'ще', exact: true }).click();
  await expect.poll(() => spoken).toEqual(['ще']);
  await expect(show.locator('output')).toHaveText('я хочу ще');

  await show.getByRole('button', { name: 'Сказати' }).click();
  // Both dictionary words play their file, in order, and only «ще» is read by the device.
  await expect.poll(() => played.length).toBe(4);
  await expect.poll(() => spoken).toEqual(['ще', 'ще']);
  expect(played.every((src) => src.startsWith('blob:'))).toBe(true);
});

test('muting stops the voice files', async ({ page }) => {
  const { spoken, played } = await mockOutputs(page);
  await page.route('**/audio/manifest.json', (route) => route.fulfill({ json: { я: 'aaaa.mp3' } }));
  await page.route('**/audio/uk/*.mp3', (route) =>
    route.fulfill({ body: silentWav(), contentType: 'audio/wav' }),
  );
  await page.goto('/talk');
  await page.getByRole('button', { name: 'Базові слова' }).click();
  await page.getByLabel('Озвучувати слова').uncheck();
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  const show = page.getByRole('dialog', { name: /Режим показу/ });
  await show.getByRole('button', { name: 'я', exact: true }).click();
  await page.waitForTimeout(300);
  expect(played).toEqual([]);
  expect(spoken).toEqual([]);
});

test('a first tap that beats the manifest is held and then plays the voice file', async ({
  page,
}) => {
  const { spoken, played } = await mockOutputs(page);
  await page.route('**/audio/manifest.json', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.fulfill({ json: { я: 'aaaa.mp3' } });
  });
  await page.route('**/audio/uk/*.mp3', (route) =>
    route.fulfill({ body: silentWav(), contentType: 'audio/wav' }),
  );
  const show = await openShow(page);
  await show.getByRole('button', { name: 'я', exact: true }).click();
  await expect.poll(() => played[0]).toMatch(/^blob:/);
  expect(spoken).not.toContain('я');
});

test('a manifest that never arrives does not block the first tap for long', async ({ page }) => {
  const { spoken, played } = await mockOutputs(page);
  await page.route('**/audio/manifest.json', () => new Promise(() => undefined));
  const show = await openShow(page);
  await show.getByRole('button', { name: 'я', exact: true }).click();
  await expect.poll(() => spoken, { timeout: 5000 }).toContain('я');
  expect(played).toEqual([]);
});

test('a failed manifest is retried when the next show mode opens', async ({ page }) => {
  const { spoken, played } = await mockOutputs(page);
  let healthy = false;
  await page.route('**/audio/manifest.json', (route) =>
    healthy ? route.fulfill({ json: { я: 'aaaa.mp3' } }) : route.fulfill({ status: 500 }),
  );
  await page.route('**/audio/uk/*.mp3', (route) =>
    route.fulfill({ body: silentWav(), contentType: 'audio/wav' }),
  );
  const show = await openShow(page);
  await show.getByRole('button', { name: 'я', exact: true }).click();
  await expect.poll(() => spoken).toContain('я');
  expect(played).toEqual([]);
  await page.keyboard.press('Escape');
  healthy = true;
  await page.getByRole('button', { name: 'Показати дитині' }).click();
  await show.getByRole('button', { name: 'я', exact: true }).click();
  await expect.poll(() => played[0]).toMatch(/^blob:/);
});

test.describe('a device without a Ukrainian voice', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('names only the words that nothing can say, and follows files that do not load', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'speechSynthesis', { value: undefined });
    });
    let words: Record<string, string> = {};
    let broken = false;
    await page.route('**/audio/manifest.json', (route) => route.fulfill({ json: words }));
    await page.route('**/audio/uk/*.mp3', (route) =>
      broken ? route.abort() : route.fulfill({ body: silentWav(), contentType: 'audio/wav' }),
    );
    await page.goto('/talk');
    await page.getByRole('button', { name: 'Базові слова' }).click();
    await expect(page.getByRole('button', { name: /^Клітинка 1,/ })).toBeVisible();
    const labels = (
      await page
        .getByRole('button', { name: /^Клітинка \d+, / })
        .evaluateAll((cells) => cells.map((cell) => cell.getAttribute('aria-label')!))
    ).map((name) => name.replace(/^Клітинка \d+, /, ''));
    const note = page.getByRole('dialog').getByText(/Без звуку/);
    const reopen = async (files: string[]) => {
      words = Object.fromEntries(files.map((label, i) => [label.toLowerCase(), `file${i}.mp3`]));
      await page.reload();
      const manifest = page.waitForResponse('**/audio/manifest.json');
      await page.getByRole('button', { name: 'Показати дитині' }).click();
      await manifest;
    };

    await reopen(labels.slice(2));
    await expect(note).toHaveText(`Без звуку: «${labels[0]}», «${labels[1]}»`);
    await expect.poll(() => horizontalOverflow(page)).toBe(0);

    await reopen([]);
    await expect(note).toHaveText(new RegExp(`Без звуку: ${labels.length} підпис`));

    // Every word has its file: nothing to warn about, until one cannot be loaded.
    broken = true;
    await reopen(labels);
    const show = page.getByRole('dialog');
    await expect(show.getByRole('button', { name: labels[0], exact: true })).toBeVisible();
    await expect(note).toHaveCount(0);
    await show.getByRole('button', { name: labels[0], exact: true }).click();
    await expect(note).toHaveText(`Без звуку: «${labels[0]}»`);
    broken = false;
    // A second tap within half a second counts as the first one's echo.
    await page.waitForTimeout(600);
    await show.getByRole('button', { name: labels[0], exact: true }).click();
    await expect(note).toHaveCount(0);
  });
});
