import type { PictureUsage } from '../../core/services/symbol-library.service';
import {
  SYMBOL_USAGE_KEYS,
  type SymbolUsage,
  type SymbolUsageKey,
} from '../../core/services/symbol-owners';
import { plural } from '../timer/timer-clock';

const isOne = (count: number) => count % 10 === 1 && count % 100 !== 11;

/** «в 1 історії», «у 2 історіях», «у 21 історії». */
const inside = (count: number, one: string, many: string) =>
  `${count === 1 ? 'в' : 'у'} ${count} ${isOne(count) ? one : many}`;

/** «на 1 дошці», «на 2 дошках», «на 21 дошці». */
const on = (count: number) => `на ${count} ${isOne(count) ? 'дошці' : 'дошках'}`;

interface KindWords {
  /** Where the picture is, with the count. */
  place: (count: number) => string;
  /** «прибрати з …» */
  from: string;
  heading: string;
  /** One place of the picture in an item, for {@link plural}. */
  part: readonly [one: string, few: string, many: string];
}

const CARD = ['картка', 'картки', 'карток'] as const;

const KIND_WORDS: Readonly<Record<SymbolUsageKey, KindWords>> = {
  boardIds: { place: on, from: 'дошок', heading: 'Дошки', part: CARD },
  storyIds: {
    place: (count) => inside(count, 'історії', 'історіях'),
    from: 'історій',
    heading: 'Історії',
    part: ['сторінка', 'сторінки', 'сторінок'],
  },
  talkBoardIds: {
    place: (count) => `${on(count)} спілкування`,
    from: 'дошок спілкування',
    heading: 'Дошки спілкування',
    part: CARD,
  },
  scaleIds: {
    place: (count) => inside(count, 'шкалі', 'шкалах'),
    from: 'шкал',
    heading: 'Шкали',
    part: ['рівень', 'рівні', 'рівнів'],
  },
  passportIds: {
    place: (count) => inside(count, 'паспорті', 'паспортах'),
    from: 'паспортів',
    heading: 'Паспорти',
    part: ['місце', 'місця', 'місць'],
  },
  keyringSetIds: {
    place: (count) => `${inside(count, 'наборі', 'наборах')} карток на брелок`,
    from: 'наборів карток на брелок',
    heading: 'Набори карток на брелок',
    part: CARD,
  },
  worksheetIds: {
    place: (count) => inside(count, 'завданні', 'завданнях'),
    from: 'завдань',
    heading: 'Завдання',
    part: ['місце', 'місця', 'місць'],
  },
};

export function joinList(items: readonly string[]): string {
  if (items.length < 2) return items.join('');
  return items.slice(0, -1).join(', ') + ' та ' + items.at(-1);
}

/** Where a picture is used, in words; null when nowhere. */
export function usageText(usage: SymbolUsage): { places: string; sources: string } | null {
  const used = SYMBOL_USAGE_KEYS.filter((key) => usage[key].length);
  if (!used.length) return null;
  return {
    places: joinList(used.map((key) => KIND_WORDS[key].place(usage[key].length))),
    sources: joinList(used.map((key) => KIND_WORDS[key].from)),
  };
}

const MAX_NAMES = 3;

/**
 * One line for each kind: «Дошки (5)» and the names of the last changed items; with `places` also
 * how many cards there are: «Дошки (5), 7 карток».
 */
export function usageLines(
  titles: Record<SymbolUsageKey, readonly string[]>,
  places?: Readonly<Record<SymbolUsageKey, number>>,
) {
  return SYMBOL_USAGE_KEYS.filter((key) => titles[key].length).map((key) => {
    const all = titles[key];
    // Never «та ще 1»: that name fits in its place.
    const shown = all.length <= MAX_NAMES + 1 ? all : all.slice(0, MAX_NAMES);
    const names = shown.map((title) => `«${title}»`).join(', ');
    const rest = all.length - shown.length;
    const { heading, part } = KIND_WORDS[key];
    // None on a board that has the picture only as its token.
    const parts = places?.[key] ? `, ${places[key]} ${plural(places[key], ...part)}` : '';
    return {
      heading: `${heading} (${all.length})${parts}`,
      names: rest ? `${names} та ще ${rest}` : names,
    };
  });
}

/** What a delete of the picture changes besides the picture, and what stays. */
export function lossLines({ usage, places, loss }: PictureUsage): string[] {
  const lines: string[] = [];
  const add = (count: number, text: string) => count && lines.push(`${text}: ${count}.`);
  add(loss.blankCards, 'Карток без підпису, які стануть порожніми');
  add(loss.voices, 'Записів голосу, які зникнуть разом із ними');
  add(loss.blankPages, 'Сторінок історій без тексту, які залишаться й без картинки');
  add(loss.passportItems, 'Пунктів паспорта без тексту, які зникнуть');
  add(loss.worksheetSteps, 'Кроків у завданнях «Послідовність», які зникнуть');
  add(loss.tokenBoards, 'Дошок, де жетони стануть зірочками');
  if (usage.worksheetIds.length) lines.push('У завданнях картинка зникне разом із підписом.');
  // A worksheet has no words or voice of its own that could stay.
  if (SYMBOL_USAGE_KEYS.some((key) => key !== 'worksheetIds' && usage[key].length)) {
    // A page without text has no words to lose, and its recording stays.
    const loses = lines.length > (loss.blankPages ? 1 : 0);
    lines.push(
      loses
        ? 'Решта слів і записів голосу залишиться.'
        : 'Слова на картках і записи голосу залишаться.',
    );
  }
  // The words stay in the editor, but a board shows no card without a picture to the child.
  const unseen = places.boardIds - loss.blankCards;
  if (unseen) {
    lines.unshift(
      `Карток із підписом, яких дитина не побачить, доки ви не виберете іншу картинку: ${unseen}.`,
    );
  }
  return lines;
}
