import type { Page } from '@playwright/test';
import type { TalkBoard, TalkCell } from '../src/app/core/talk-board';

/** Stores communication boards as they are. Open a page of the app first. */
export async function storeTalkBoards(page: Page, ...boards: TalkBoard[]): Promise<void> {
  await page.evaluate(
    (boards) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('visual-supports-ua');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('talkBoards', 'readwrite');
          for (const board of boards) tx.objectStore('talkBoards').put(board);
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    boards,
  );
}

/** A board of words; a word can say which stored picture it has. */
export function talkBoard(
  id: string,
  title: string,
  words: (string | Pick<TalkCell, 'label' | 'symbolId'>)[],
  more: Partial<TalkBoard> = {},
): TalkBoard {
  const cells = words.map((word) =>
    typeof word === 'string' ? { label: word, symbolId: `photo:none-${word}` } : word,
  );
  return {
    id,
    title,
    size: '2×3',
    cells: Array.from({ length: 6 }, (_, i) => cells[i] ?? null),
    sound: true,
    sentence: true,
    createdAt: 1,
    updatedAt: 1,
    ...more,
  };
}
