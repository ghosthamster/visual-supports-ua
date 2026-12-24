import { DEFAULT_CONFIG, loadGames } from './game-config';
import { chosenGameTitle, GAMES, STORAGE_KEY } from './game-list';

describe('chosenGameTitle', () => {
  const store = (value: string | null) =>
    ({ getItem: (key: string) => (key === STORAGE_KEY ? value : null) }) as Storage;

  it('names the game that /games opens with', () => {
    for (const { id, title } of GAMES) {
      const storage = store(JSON.stringify({ ...DEFAULT_CONFIG, game: id }));
      expect(chosenGameTitle(() => storage)).toBe(title);
      expect(loadGames(storage).game).toBe(id);
    }
  });

  it('falls back to the first game, as /games does', () => {
    for (const value of [null, 'broken{', '{"game":"gone"}', '7']) {
      expect(chosenGameTitle(() => store(value))).toBe('Знайди пару');
      expect(loadGames(store(value)).game).toBe('pairs');
    }
    expect(
      chosenGameTitle(() => {
        throw new Error('blocked');
      }),
    ).toBe('Знайди пару');
  });
});
