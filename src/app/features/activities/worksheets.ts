import { SymbolRecord } from '../../core/models';
import { normalizeUkSearch } from '../card-sets/card-sets.data';
import { ActivityConfig } from './activity-config';
import { findSame, lotto, lottoHandsCanDiffer, matchingPairs, shuffled } from './generator';

export type Sheet =
  | { kind: 'pairs'; rows: { target: SymbolRecord; match: SymbolRecord }[]; words: boolean }
  | { kind: 'same'; rows: { target: SymbolRecord; choices: SymbolRecord[] }[] }
  | { kind: 'sort'; cards: SymbolRecord[]; categories: { name: string; image?: SymbolRecord }[] }
  | { kind: 'lotto'; cards: SymbolRecord[]; side: number; number: number }
  | { kind: 'calls'; cards: SymbolRecord[] };

export function minimum(config: ActivityConfig) {
  switch (config.kind) {
    case 'pairs':
      return 3;
    case 'lotto':
      return config.side ** 2;
    case 'sort':
      return config.columns;
    case 'same':
      return config.choices;
  }
}

export function worksheets(
  config: ActivityConfig,
  symbols: Map<string, SymbolRecord>,
): { pages: Sheet[]; hint?: string } {
  const pool = config.pictures.map((key) => symbols.get(key)!);
  const required = minimum(config);
  if (pool.length < required) {
    return {
      pages: [],
      hint: 'Мінімальна кількість малюнків — ' + required + '. Додайте ще або виберіть набір.',
    };
  }
  const { seed, count } = config.options[config.kind];
  const chosen = pool.slice(0, count);
  if (chosen.length < required) {
    return { pages: [], hint: 'Мінімальна кількість малюнків — ' + required + '.' };
  }
  try {
    return build(config, symbols, pool, chosen, seed);
  } catch {
    return { pages: [], hint: 'Не вдалося скласти завдання. Змініть кількість малюнків.' };
  }
}

function build(
  config: ActivityConfig,
  symbols: Map<string, SymbolRecord>,
  pool: SymbolRecord[],
  chosen: SymbolRecord[],
  seed: number,
): { pages: Sheet[]; hint?: string } {
  switch (config.kind) {
    case 'pairs': {
      if (
        config.words &&
        new Set(chosen.map((record) => normalizeUkSearch(record.labelUk))).size < chosen.length
      ) {
        return { pages: [], hint: 'Для пар зі словами виберіть малюнки з різними підписами.' };
      }
      return { pages: [{ kind: 'pairs', words: config.words, rows: matchingPairs(chosen, seed) }] };
    }
    case 'same':
      return {
        pages: [{ kind: 'same', rows: findSame(pool, chosen.length, config.choices, seed) }],
      };
    case 'sort': {
      const categories = config.categories.slice(0, config.columns).map(({ name, image }) => ({
        name: name.trim(),
        image: image ? symbols.get(image) : undefined,
      }));
      if (
        categories.some((category) => !category.name) ||
        new Set(categories.map((category) => normalizeUkSearch(category.name))).size !==
          categories.length
      ) {
        return { pages: [], hint: 'Впишіть різні назви для всіх категорій.' };
      }
      return { pages: [{ kind: 'sort', categories, cards: shuffled(chosen, seed) }] };
    }
    case 'lotto': {
      if (!lottoHandsCanDiffer(chosen.length, config.side, config.boards)) {
        return {
          pages: [],
          hint:
            'Щоб ігрові поля відрізнялися, додайте більше малюнків, ніж ' +
            config.side ** 2 +
            ', або зменште кількість полів.',
        };
      }
      const { boards, calls } = lotto(chosen, config.side, config.boards, seed);
      const pages: Sheet[] = boards.map((cards, index) => ({
        kind: 'lotto',
        side: config.side,
        cards,
        number: index + 1,
      }));
      pages.push({ kind: 'calls', cards: calls });
      return { pages };
    }
  }
}
