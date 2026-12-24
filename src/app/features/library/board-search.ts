import type { Board } from '../../core/models';
import { hasTerm, searchKey, searchTerms } from '../../core/text-match';

/** A board with its texts ready to compare, so typing does not prepare them again. */
export interface SearchableBoard {
  board: Board;
  /** The title and the child's name: what the teacher sees on the card in the list. */
  shown: string;
  cards: readonly { word: string; key: string }[];
}

export interface FoundBoard {
  board: Board;
  /** The card words that brought the board here, when its title and child do not explain it. */
  words: string;
}

/** How many card words are named as the reason. */
const MAX_WORDS = 3;

export function searchableBoards(
  boards: readonly Board[],
  childNames: ReadonlyMap<string, string>,
  pictureWords: ReadonlyMap<string, string>,
): SearchableBoard[] {
  return boards.map((board) => {
    const words = [...board.items, board.reward]
      .map((item) => item?.label?.trim() || pictureWords.get(item?.symbolId ?? '') || '')
      .filter(Boolean);
    return {
      board,
      shown: searchKey(`${board.title} ${childNames.get(board.childProfileId ?? '') ?? ''}`),
      cards: [...new Set(words)].map((word) => ({ word, key: searchKey(word) })),
    };
  });
}

/** The boards that have every typed word, in any order; an empty query keeps them all. */
export function findBoards(boards: readonly SearchableBoard[], query: string): FoundBoard[] {
  const terms = searchTerms(query);
  const found: FoundBoard[] = [];
  for (const { board, shown, cards } of boards) {
    const reasons = new Set<string>();
    const matches = terms.every((term) => {
      if (hasTerm(shown, term)) return true;
      const words = cards.filter(({ key }) => hasTerm(key, term));
      for (const { word } of words) reasons.add(word);
      return words.length > 0;
    });
    if (matches) found.push({ board, words: [...reasons].slice(0, MAX_WORDS).join(', ') });
  }
  return found;
}
