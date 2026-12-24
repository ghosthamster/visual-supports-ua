import type { Board } from '../../core/models';

/**
 * What to tell the teacher about cards without a picture before the board is shown, or ''.
 *
 * A first-then or choice board shows such a card as a blank place, and a token board its missing
 * reward. A schedule (also of a week) skips empty cards, so only a wholly empty one is worth a word.
 * Places for tokens are empty on purpose.
 */
export function emptyCardsNote({ type, items, reward }: Board): string {
  const empty = items.flatMap((item, i) => (item.symbolId ? [] : [i + 1]));
  switch (type) {
    case 'token':
      return reward?.symbolId
        ? ''
        : 'Нагороду ще не вибрано: дитина побачить на її місці порожню картку.';
    case 'schedule':
    case 'week':
      return empty.length === items.length
        ? 'У розкладі ще немає картинок: дитина побачить порожній екран.'
        : '';
    case 'firstThen':
    case 'choice':
      if (!empty.length) return '';
      return empty.length === 1
        ? `Картка ${empty[0]} порожня: дитина побачить порожнє місце.`
        : `Картки ${empty.slice(0, -1).join(', ')} і ${empty.at(-1)} порожні: дитина побачить порожні місця.`;
  }
}
