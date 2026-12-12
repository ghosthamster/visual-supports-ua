import { LetterCase, SymbolRecord } from '../../core/models';
import { normalizeUkSearch } from '../card-sets/card-sets.data';
import { ActivityConfig, ColouringLabel, TracingStyle } from './activity-config';
import { canColour, chunk } from './colouring';
import { findSame, lotto, lottoHandsCanDiffer, matchingPairs, shuffled } from './generator';
import {
  cleanLabel,
  layoutTracing,
  MAX_WORD_LENGTH,
  MAX_WORDS,
  parseWords,
  TraceEntry,
  TracePage,
  tracingText,
} from './tracing';

export type Sheet =
  | { kind: 'pairs'; rows: { target: SymbolRecord; match: SymbolRecord }[]; words: boolean }
  | { kind: 'same'; rows: { target: SymbolRecord; choices: SymbolRecord[] }[] }
  | { kind: 'sort'; cards: SymbolRecord[]; categories: { name: string; image?: SymbolRecord }[] }
  | { kind: 'lotto'; cards: SymbolRecord[]; side: number; number: number }
  | { kind: 'calls'; cards: SymbolRecord[] }
  | { kind: 'colour'; cards: SymbolRecord[]; perPage: number; label: ColouringLabel }
  | ({ kind: 'trace'; style: TracingStyle } & TracePage<SymbolRecord>);

export interface Worksheets {
  pages: Sheet[];
  /** Replaces the preview: nothing can be printed. */
  hint?: string;
  /** Shown beside the preview: the sheets are fine, but something was left out. */
  note?: string;
}

/** Pictures a worksheet can use: line art exists only for ARASAAC pictograms. */
export function usablePictures(config: ActivityConfig, symbols: Map<string, SymbolRecord>) {
  const pictures = config.pictures.flatMap((key) => symbols.get(key) ?? []);
  return config.kind === 'colour' ? pictures.filter(canColour) : pictures;
}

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
    case 'colour':
    case 'trace':
      return 1;
  }
}

export function worksheets(
  config: ActivityConfig,
  symbols: Map<string, SymbolRecord>,
  appCase: LetterCase = 'asTyped',
): Worksheets {
  if (config.kind === 'trace') return tracing(config, symbols, appCase);
  const pool = usablePictures(config, symbols);
  const required = minimum(config);
  if (pool.length < required) {
    return {
      pages: [],
      hint:
        config.kind === 'colour' && config.pictures.length
          ? 'Розмальовка працює лише з піктограмами ARASAAC, фото в ній не використовуються. Додайте піктограми або виберіть набір.'
          : 'Мінімальна кількість малюнків — ' + required + '. Додайте ще або виберіть набір.',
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
): Worksheets {
  switch (config.kind) {
    case 'trace':
      // Words, not pictures, make the sheets; see tracing().
      return { pages: [] };
    case 'colour': {
      const { perPage, label } = config.colouring;
      const skipped = config.pictures.length - pool.length;
      return {
        pages: chunk(chosen, perPage).map((cards) => ({ kind: 'colour', cards, perPage, label })),
        note: skipped
          ? 'Фото пропущено: розмальовку можна зробити лише з піктограм ARASAAC (' + skipped + ').'
          : undefined,
      };
    }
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

function tracing(
  config: ActivityConfig,
  symbols: Map<string, SymbolRecord>,
  appCase: LetterCase,
): Worksheets {
  const { source, text, copies, size, style, rows, picture, letterCase } = config.tracing;
  const pictures = usablePictures(config, symbols);
  let entries: TraceEntry<SymbolRecord>[];
  const notes: string[] = [];
  if (source === 'pictures') {
    entries = pictures.slice(0, config.options.trace.count).map((record) => ({
      text: tracingText(cleanLabel(record.labelUk), letterCase, appCase),
      picture: record,
    }));
  } else {
    // A typed word that is the label of a chosen picture brings that picture along.
    const byLabel = new Map<string, SymbolRecord>();
    for (const record of pictures) {
      const key = normalizeUkSearch(record.labelUk);
      if (!byLabel.has(key)) byLabel.set(key, record);
    }
    const parsed = parseWords(text);
    if (parsed.tooLong.length) {
      const more = parsed.tooLong.length - 1;
      return {
        pages: [],
        hint:
          'Запис «' +
          parsed.tooLong[0] +
          '» довший за ' +
          MAX_WORD_LENGTH +
          ' символи' +
          (more ? ' (і ще ' + more + ')' : '') +
          '. Скоротіть його або розділіть на кілька слів.',
      };
    }
    if (parsed.omitted) {
      notes.push(
        'У завдання потрапило перших ' +
          MAX_WORDS +
          ' слів, ще ' +
          parsed.omitted +
          ' не додано. Решту надрукуйте окремим завданням.',
      );
    }
    entries = parsed.words.map((word) => ({
      text: tracingText(word, letterCase, appCase),
      picture: byLabel.get(normalizeUkSearch(word)),
    }));
  }
  const layout = layoutTracing(entries, { size, rows, copies, showPicture: picture, source });
  if ('hint' in layout) return { pages: [], hint: layout.hint };
  if (layout.shortened) {
    notes.push('Для довгих слів копій менше, ніж вибрано: інакше вони не помістилися б у рядок.');
  }
  return {
    pages: layout.pages.map((page) => ({ kind: 'trace', style, ...page })),
    note: notes.join(' ') || undefined,
  };
}
