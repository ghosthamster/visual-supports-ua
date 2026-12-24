import {
  SYMBOL_USAGE_KEYS,
  type SymbolUsage,
  type SymbolUsageKey,
} from '../../core/services/symbol-owners';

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
}

const KIND_WORDS: Readonly<Record<SymbolUsageKey, KindWords>> = {
  boardIds: { place: on, from: 'дошок', heading: 'Дошки' },
  storyIds: {
    place: (count) => inside(count, 'історії', 'історіях'),
    from: 'історій',
    heading: 'Історії',
  },
  talkBoardIds: {
    place: (count) => `${on(count)} спілкування`,
    from: 'дошок спілкування',
    heading: 'Дошки спілкування',
  },
  scaleIds: {
    place: (count) => inside(count, 'шкалі', 'шкалах'),
    from: 'шкал',
    heading: 'Шкали',
  },
  passportIds: {
    place: (count) => inside(count, 'паспорті', 'паспортах'),
    from: 'паспортів',
    heading: 'Паспорти',
  },
  keyringSetIds: {
    place: (count) => `${inside(count, 'наборі', 'наборах')} карток на брелок`,
    from: 'наборів карток на брелок',
    heading: 'Набори карток на брелок',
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

/** One line for each kind: «Дошки (5)» and the names of the last changed items. */
export function usageLines(titles: Record<SymbolUsageKey, readonly string[]>) {
  return SYMBOL_USAGE_KEYS.filter((key) => titles[key].length).map((key) => {
    const all = titles[key];
    // Never «та ще 1»: that name fits in its place.
    const shown = all.length <= MAX_NAMES + 1 ? all : all.slice(0, MAX_NAMES);
    const names = shown.map((title) => `«${title}»`).join(', ');
    const rest = all.length - shown.length;
    return {
      heading: `${KIND_WORDS[key].heading} (${all.length})`,
      names: rest ? `${names} та ще ${rest}` : names,
    };
  });
}
