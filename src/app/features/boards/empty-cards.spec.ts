import type { Board, BoardType } from '../../core/models';
import { emptyCardsNote } from './empty-cards';

const board = (type: BoardType, filled: boolean[], reward?: string): Board =>
  ({
    type,
    items: filled.map((full) => ({ symbolId: full ? 'a' : null, done: false })),
    ...(reward ? { reward: { symbolId: reward, done: false } } : {}),
  }) as unknown as Board;

describe('emptyCardsNote', () => {
  it('names the empty cards of a first-then or a choice board', () => {
    expect(emptyCardsNote(board('firstThen', [true, true]))).toBe('');
    expect(emptyCardsNote(board('firstThen', [true, false]))).toContain('Картка 2 порожня');
    expect(emptyCardsNote(board('choice', [false, true, false, false]))).toContain(
      'Картки 1, 3 і 4 порожні',
    );
  });

  it('speaks of a schedule or a week only when all of it is empty: single cards are skipped', () => {
    for (const type of ['schedule', 'week'] as const) {
      expect(emptyCardsNote(board(type, [true, false, false]))).toBe('');
      expect(emptyCardsNote(board(type, [false, false]))).toContain('порожній екран');
    }
    expect(emptyCardsNote(board('week', []))).toContain('порожній екран');
  });

  it('asks for a reward, never for tokens', () => {
    expect(emptyCardsNote(board('token', [false, false, false]))).toContain('Нагороду ще не');
    expect(emptyCardsNote(board('token', [false, false, false], 'a'))).toBe('');
  });
});
