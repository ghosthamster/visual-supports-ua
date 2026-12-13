import type { VocabularyCategory, VocabularyEntry } from './vocabulary-uk';
import { VOCABULARY_PIN_LINES } from './vocabulary-pins.generated';

/**
 * The part of a dictionary entry that fixed datasets need: the label, the pinned ARASAAC picture
 * and the category. A `VocabularyEntry` is assignable to it. The aliases and English search terms
 * live only in the full dictionary (`vocabulary-uk.ts`), which is loaded lazily for search
 * (see `core/services/vocabulary.service.ts`), so card sets, stories, games, scales and board
 * templates no longer download it.
 */
export type VocabularyPin = Pick<VocabularyEntry, 'uk' | 'arasaacId' | 'category'>;

function parse(): VocabularyPin[] {
  const pins: VocabularyPin[] = [];
  for (const [category, lines] of Object.entries(VOCABULARY_PIN_LINES)) {
    for (const line of lines) {
      const bar = line.lastIndexOf('|');
      pins.push(
        bar === -1
          ? { uk: line, category: category as VocabularyCategory }
          : {
              uk: line.slice(0, bar),
              arasaacId: Number(line.slice(bar + 1)),
              category: category as VocabularyCategory,
            },
      );
    }
  }
  return pins;
}

/** Every dictionary word, grouped by category in dictionary order. */
export const VOCABULARY_PINS: readonly VocabularyPin[] = parse();

const PIN_BY_UK = new Map<string, VocabularyPin>(VOCABULARY_PINS.map((pin) => [pin.uk, pin]));

/** The pin of an exact Ukrainian label (aliases are not resolved here). */
export function findPin(uk: string): VocabularyPin | undefined {
  return PIN_BY_UK.get(uk);
}
