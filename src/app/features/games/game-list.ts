import { APP_LOCAL_STORAGE_KEYS } from '../../core/app-storage';

export const GAMES = [
  { id: 'pairs', title: 'Знайди пару', quantity: 'Кількість пар', counts: [2, 3, 4, 5, 6, 7, 8] },
  { id: 'odd', title: 'Що зайве?', quantity: 'Кількість малюнків', counts: [3, 4] },
  { id: 'sort', title: 'Розклади по групах', quantity: 'Кількість груп', counts: [2, 3] },
  { id: 'show', title: 'Покажи…', quantity: 'Кількість малюнків', counts: [2, 3, 4, 5, 6] },
  // 0 shows every step of a sequence; 3 is the gentle start.
  { id: 'sequence', title: 'Що спочатку?', quantity: 'Кількість кроків', counts: [0, 3] },
] as const;
export type Game = (typeof GAMES)[number]['id'];

export const STORAGE_KEY = APP_LOCAL_STORAGE_KEYS.games;
export const DEFAULT_GAME: Game = 'pairs';

/**
 * The name of the game that `/games` would open with. For pages that only name it: `loadGames`
 * needs the whole picture index.
 */
export function chosenGameTitle(storage: () => Storage | null | undefined): string {
  let chosen: unknown;
  try {
    chosen = JSON.parse(storage()?.getItem(STORAGE_KEY) ?? 'null')?.game;
  } catch {
    // Storage can be blocked or hold something else: the games page starts with the default too.
  }
  return (GAMES.find(({ id }) => id === chosen) ?? GAMES.find(({ id }) => id === DEFAULT_GAME)!)
    .title;
}
