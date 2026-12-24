import { describe, expect, it } from 'vitest';
import { VOCABULARY_PINS } from '../../data/vocabulary-pins';
import { vocabularyPicture } from '../activities/activity-config';
import { cardsConflict, LISTED_WORDS } from './fair-cards';
import { CATEGORIES, DEFAULT_CONFIG, poolKeys, SETS } from './game-config';
import { GAME_TOPICS } from './game-topics';
import { canAskFrom, type Pool, receptiveRound } from './rounds';

const pool = (labels: readonly string[]): Pool => ({
  name: 'Набір',
  pictures: labels.map((label) => vocabularyPicture('word:' + label)!),
});

describe('cards that may not meet in «Покажи…»', () => {
  it.each([
    ['сік', 'яблучний сік'],
    ['птах', 'качка'],
    ['птах', 'сова'],
    ['лікар', 'сімейний лікар'],
    ['лікар', 'стоматолог'],
    ['педіатр', 'сімейний лікар'],
    ['мама', 'мама і тато'],
    ['сім’я', 'тато'],
    ['дитина', 'немовля'],
    ['брат', 'син'],
    ['фрукти', 'банан'],
    ['печиво', 'вівсяне печиво'],
    ['машина', 'таксі'],
    ['склянка', 'вода'],
    ['людина', 'кухар'],
    ['погода', 'дощ'],
    ['йти', 'крокувати'],
    ['касир', 'продавець'],
    ['розмовляти', 'говорити'],
    ['розмовляти', 'спілкуватися'],
    ['розмовляти', 'розмовляти по телефону'],
    ['куртка', 'одягати куртку'],
    ['троянда', 'трояндовий кущ'],
    ['ковзани', 'кататися на ковзанах'],
  ])('keeps «%s» away from «%s», both ways round', (a, b) => {
    expect(cardsConflict(a, b)).toBe(true);
    expect(cardsConflict(b, a)).toBe(true);
  });

  it.each([
    ['яблуко', 'банан'],
    ['яблучний сік', 'апельсиновий сік'],
    ['качка', 'сова'],
    ['мама', 'тато'],
    ['чоловік', 'жінка'],
    ['стоматолог', 'хірург'],
    ['людина', 'яблуко'],
    ['', 'яблуко'],
  ])('lets «%s» meet «%s»', (a, b) => {
    expect(cardsConflict(a, b)).toBe(false);
  });

  it('ignores case, spaces and the kind of apostrophe', () => {
    expect(cardsConflict(' Сім’я ', 'мама')).toBe(true);
    expect(cardsConflict('СІК', 'яблучний сік')).toBe(true);
  });

  it('lists only dictionary words', () => {
    const known = new Set(VOCABULARY_PINS.map(({ uk }) => uk.toLowerCase()));
    expect(LISTED_WORDS.filter((word) => !known.has(word))).toEqual([]);
  });

  it('never asks about two right cards, in any ready set or category, over many rounds', () => {
    const unfair: string[] = [];
    const asked = (labels: readonly string[], seeds: number, where: string) => {
      const source = pool(labels);
      for (const count of [2, 3, 4, 5, 6]) {
        if (!canAskFrom(source, count)) {
          // Only a set without enough pictures may refuse; the setup page then says why.
          expect(new Set(source.pictures.map(({ id }) => id)).size, where).toBeLessThan(count);
          continue;
        }
        for (let seed = 0; seed < seeds; seed++) {
          const { cards, answer } = receptiveRound(source, count, seed * 7919 + count);
          const right = cards.filter(
            (card, i) => i === answer || cardsConflict(card.labelUk, cards[answer!].labelUk),
          );
          // Thousands of rounds: one plain comparison each.
          if (right.length !== 1 || cards.length !== count) {
            unfair.push(`${where}, seed ${seed}: ${right.map((card) => card.labelUk).join(', ')}`);
          }
        }
      }
    };
    for (const { id, labels } of [...GAME_TOPICS, ...SETS]) asked(labels, 40, id);
    for (const { id } of CATEGORIES) {
      for (let seed = 0; seed < 6; seed++) {
        const keys = poolKeys({ ...DEFAULT_CONFIG.groups[0], source: id, seed });
        asked(
          keys.map((key) => key.slice('word:'.length)),
          10,
          id,
        );
      }
    }
    expect(unfair).toEqual([]);
  }, 20_000);

  it('refuses a set in which every word has a second right picture', () => {
    const juices = pool(['сік', 'яблучний сік']);
    expect(canAskFrom(juices, 2)).toBe(false);
    expect(() => receptiveRound(juices, 2, 1)).toThrow(RangeError);
    expect(canAskFrom(pool(['сік', 'яблучний сік', 'хліб']), 2)).toBe(true);
    expect(canAskFrom(pool(['сік', 'яблучний сік', 'хліб']), 3)).toBe(true);
  });

  it('asks about every card that can be asked about, in every position', () => {
    const labels = ['яблуко', 'сік', 'яблучний сік', 'хліб'];
    const words = new Map<string, number>();
    const places = [0, 0, 0];
    for (let seed = 0; seed < 3000; seed++) {
      const { cards, answer } = receptiveRound(pool(labels), 3, seed);
      words.set(cards[answer!].labelUk, (words.get(cards[answer!].labelUk) ?? 0) + 1);
      places[answer!]++;
    }
    for (const label of labels) expect(words.get(label), label).toBeGreaterThan(600);
    for (const count of places) expect(count).toBeGreaterThan(850);
  });

  it('has no word that fits two ready topics, so odd-one-out and sorting stay fair', () => {
    GAME_TOPICS.forEach((topic, i) => {
      for (const other of GAME_TOPICS.slice(i + 1)) {
        const both = topic.labels.filter((a) => other.labels.some((b) => cardsConflict(a, b)));
        expect(both, topic.id + ' / ' + other.id).toEqual([]);
      }
    });
  });
});
