import type { Page } from '@playwright/test';

interface SeedBoard {
  id: string;
  title: string;
  type?: string;
  child?: string;
  words?: string[];
  /** Picture ids; their words come from `pictures`. */
  symbols?: string[];
}

/** Puts children, boards and pictures straight into the database of an opened page, then reloads. */
export async function seedChildren(
  page: Page,
  data: {
    children?: Record<string, string>;
    boards?: SeedBoard[];
    pictures?: Record<string, string>;
  },
): Promise<void> {
  await page.goto('/');
  await page.getByRole('heading', { name: 'Мої дошки' }).waitFor();
  await page.evaluate(async ({ children = {}, boards = [], pictures = {} }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('visual-supports-ua');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(['childProfiles', 'boards', 'symbols'], 'readwrite');
    for (const [id, displayName] of Object.entries(children)) {
      tx.objectStore('childProfiles').put({
        id,
        displayName,
        favouriteRewardSymbolIds: [],
        preferredSymbolSize: 'M',
        boardColor: '#ffffff',
      });
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    canvas.getContext('2d')!.fillRect(16, 16, 32, 32);
    const imageBlob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!)));
    // The canvas took a while: the first transaction may have ended.
    const next = db.transaction(['boards', 'symbols'], 'readwrite');
    for (const [id, labelUk] of Object.entries(pictures)) {
      next.objectStore('symbols').put({
        id,
        labelUk,
        source: 'photo',
        sourceId: '',
        keywords: [],
        attribution: '',
        imageBlob,
      });
    }
    boards.forEach(({ id, title, type = 'schedule', child, words = [], symbols = [] }, i) => {
      next.objectStore('boards').put({
        id,
        title,
        type,
        items: [
          ...symbols.map((symbolId) => ({ symbolId, done: true })),
          ...words.map((label) => ({ symbolId: null, label, done: false })),
          { symbolId: null, done: false },
        ],
        ...(type === 'choice' ? { header: 'Я хочу...' } : {}),
        style: {
          fontFamily: 'Nunito',
          letterCase: 'asTyped',
          labelPosition: 'below',
          symbolSize: 'M',
          boardColor: '#ffffff',
          highContrast: false,
        },
        ...(child ? { childProfileId: child } : {}),
        createdAt: i + 1,
        updatedAt: i + 1,
      });
    });
    await new Promise<void>((resolve, reject) => {
      next.oncomplete = () => resolve();
      next.onerror = () => reject(next.error);
    });
    db.close();
  }, data);
  await page.reload();
}
