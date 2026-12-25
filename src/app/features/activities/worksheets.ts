import { LetterCase, SymbolRecord } from '../../core/models';
import { findCardSetPreset, normalizeUkSearch } from '../card-sets/card-sets.data';
import {
  ActivityConfig,
  ColouringLabel,
  CONNECT_MIN,
  picturesOf,
  SEQUENCING_MIN_STEPS,
  SequencingSize,
  TracingStyle,
  vocabularyPicture,
  type WorkConfig,
} from './activity-config';
import { canColour, chunk } from './colouring';
import {
  connectLines,
  findSame,
  lotto,
  lottoHandsCanDiffer,
  matchingPairs,
  shuffled,
  shuffleSequence,
} from './generator';
import { findBuiltinSequence, freeOrderNotes, isRightOrder } from './sequences';
import { misfits, SortColumn, topicSorting } from './sorting';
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

export interface SequenceCard {
  /** 1-based position in the correct sequence. */
  step: number;
  symbol: SymbolRecord;
  label: string;
  /** Steps of one group are interchangeable; a teacher's own steps have none. */
  group?: string;
}

export type Sheet =
  | { kind: 'pairs'; rows: { target: SymbolRecord; match: SymbolRecord }[]; words: boolean }
  | { kind: 'same'; rows: { target: SymbolRecord; choices: SymbolRecord[] }[] }
  | { kind: 'sort'; cards: SymbolRecord[]; categories: SortColumn[] }
  | { kind: 'lotto'; cards: SymbolRecord[]; side: number; number: number }
  | { kind: 'calls'; cards: SymbolRecord[] }
  | { kind: 'colour'; cards: SymbolRecord[]; perPage: number; label: ColouringLabel }
  | ({ kind: 'trace'; style: TracingStyle } & TracePage<SymbolRecord>)
  | {
      kind: 'sequence';
      cards: SequenceCard[];
      steps: number;
      cardNumbers: boolean;
      size: SequencingSize;
    }
  | {
      kind: 'sequence-key';
      cards: SequenceCard[];
      size: SequencingSize;
      /** Which steps may change places, in plain words. */
      notes: string[];
    }
  | {
      kind: 'connect';
      /** Pictures of the left column, top to bottom. */
      pictures: SymbolRecord[];
      /** Words of the right column, top to bottom, in the case the sheet shows them. */
      words: string[];
      /** `answers[i]` is the row of the right column that belongs to the picture in row `i`. */
      answers: number[];
      /** The answer-key page: the correct lines are drawn. */
      key: boolean;
    }
  | {
      kind: 'work';
      /** The signs of the tasks, in the order of the strip. */
      cards: SymbolRecord[];
      then: SymbolRecord;
      direction: WorkConfig['direction'];
      /** Side of a card and of its place on the strip, in mm. */
      cell: number;
      /** False beside signs that are numbers themselves. */
      numbered: boolean;
    }
  | { kind: 'work-labels'; cards: SymbolRecord[] };

/** How to use the strip «Моя робота»: on the page and on the sheet, which the assistant gets. */
export const WORK_NOTES: readonly string[] = [
  'Давайте лише ті завдання, які дитина вже вміє робити сама. Нового вчіть окремо.',
  'Прикріпіть картки на смужку, а великі знаки — на лотки чи папки із завданнями.',
  'Спершу покажіть: візьміть картку, знайдіть лоток із таким самим знаком, покладіть картку на нього, виконайте завдання й віднесіть його в коробку «Готово».',
  'Далі допомагайте мовчки, стоячи позаду, і поволі відходьте.',
  'Карток на смужці немає — робота закінчена. Одразу дайте те, що намальовано біля «Потім», і не додавайте нових завдань.',
  'Будьте поруч і поглядайте на дитину: смужка не для того, щоб надовго лишати її саму.',
];

/** The largest card (36 mm at most) with which the strip fits the 180 × 248 mm of a sheet. */
export function workCell(count: number, direction: WorkConfig['direction']): number {
  const room = direction === 'down' ? 186 : 150;
  return Math.min(36, Math.floor(room / (count + 1)));
}

export interface Worksheets {
  pages: Sheet[];
  /** Replaces the preview: nothing can be printed. */
  hint?: string;
  /** Shown beside the preview: the sheets are fine, but something was left out. */
  note?: string;
}

/** Pictures a worksheet can use: line art exists only for ARASAAC pictograms. */
export function usablePictures(config: ActivityConfig, symbols: Map<string, SymbolRecord>) {
  const pictures = picturesOf(config).flatMap((key) => symbols.get(key) ?? []);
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
    case 'sequence':
      return SEQUENCING_MIN_STEPS;
    case 'connect':
      return CONNECT_MIN;
    case 'work':
      return 2;
  }
}

export function worksheets(
  config: ActivityConfig,
  symbols: Map<string, SymbolRecord>,
  appCase: LetterCase = 'asTyped',
  /** Ids of topic pictures the teacher has swapped out. */
  skip: ReadonlySet<string> = new Set(),
): Worksheets {
  if (config.kind === 'trace') return tracing(config, symbols, appCase);
  if (config.kind === 'sequence') return sequencing(config, symbols);
  if (config.kind === 'sort' && config.sorting.source === 'topics') return topics(config, skip);
  const pool = usablePictures(config, symbols);
  const required = minimum(config);
  if (pool.length < required) {
    return {
      pages: [],
      hint:
        config.kind === 'colour' && picturesOf(config).length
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
    return build(config, symbols, pool, chosen, seed, appCase);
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
  appCase: LetterCase,
): Worksheets {
  switch (config.kind) {
    case 'trace':
    case 'sequence':
      // Handled by tracing() / sequencing() before picture-pool slicing.
      return { pages: [] };
    case 'connect': {
      const { letterCase, answerKey } = config.connect;
      const words = chosen.map((record) =>
        tracingText(cleanLabel(record.labelUk), letterCase, appCase),
      );
      if (words.some((word) => !word)) {
        return { pages: [], hint: 'Для цього завдання виберіть малюнки з підписами.' };
      }
      if (new Set(words.map(normalizeUkSearch)).size < chosen.length) {
        return { pages: [], hint: 'Для цього завдання виберіть малюнки з різними підписами.' };
      }
      const lines = connectLines(words, seed);
      const page = {
        kind: 'connect' as const,
        pictures: chosen,
        words: lines.right,
        answers: lines.answers,
      };
      const pages: Sheet[] = [{ ...page, key: false }];
      if (answerKey) pages.push({ ...page, key: true });
      return { pages };
    }
    case 'work': {
      const { then: key, direction } = config.work;
      // The dictionary too: a worksheet that was sent brings only the pictures of its list.
      const then = key ? (symbols.get(key) ?? vocabularyPicture(key)) : undefined;
      if (!then) {
        return {
          pages: [],
          hint: 'Виберіть малюнок «Потім»: дитина має бачити, що буде після роботи.',
        };
      }
      if (chosen.some(({ id }) => id === then.id)) {
        return {
          pages: [],
          hint: 'Малюнок «Потім» такий самий, як один зі знаків. Виберіть інший, щоб дитина їх не плутала.',
        };
      }
      const cell = workCell(chosen.length, direction);
      const numbers = findCardSetPreset('numbers')!.labels;
      const numbered = !chosen.some(
        ({ labelUk }) => /\d/.test(labelUk) || numbers.includes(normalizeUkSearch(labelUk)),
      );
      return {
        pages: [
          { kind: 'work', cards: chosen, then, direction, cell, numbered },
          { kind: 'work-labels', cards: chosen },
        ],
      };
    }
    case 'colour': {
      const { perPage, label } = config.colouring;
      const skipped = picturesOf(config).length - pool.length;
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
      const wrong = misfits(
        chosen,
        categories.map(({ name }) => name),
      );
      if (wrong.length) {
        return {
          pages: [],
          hint:
            'Ці малюнки не підходять до жодної категорії: ' +
            wrong.map(({ labelUk }) => labelUk).join(', ') +
            '. Дитина не зможе виконати таке завдання. Змініть назви категорій, замініть малюнки ' +
            'або виберіть «Готові теми».',
        };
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

function topics(config: ActivityConfig, skip: ReadonlySet<string>): Worksheets {
  const { count, seed } = config.options.sort;
  const ids = config.sorting.topics.slice(0, config.columns);
  const sheet = topicSorting(ids, Math.max(count, config.columns), seed, skip);
  return { pages: [{ kind: 'sort', ...sheet }] };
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
    notes.push('Для довших слів копій менше, ніж вибрано, щоб літери лишалися великими.');
  }
  return {
    pages: layout.pages.map((page) => ({ kind: 'trace', style, ...page })),
    note: notes.join(' ') || undefined,
  };
}

function sequencing(config: ActivityConfig, symbols: Map<string, SymbolRecord>): Worksheets {
  const { source, presetId, customSteps, cardNumbers, answerKey, size } = config.sequencing;
  const resolve = (key: string) => symbols.get(key) ?? vocabularyPicture(key);
  let ordered: SequenceCard[];
  if (source === 'preset') {
    const preset = findBuiltinSequence(presetId);
    if (!preset) {
      return { pages: [], hint: 'Виберіть послідовність зі списку.' };
    }
    ordered = preset.steps.flatMap((item, index) => {
      const symbol = resolve('word:' + item.word);
      if (!symbol) return [];
      return [{ step: index + 1, symbol, label: item.label || symbol.labelUk, group: item.group }];
    });
  } else {
    ordered = customSteps.flatMap((item) => {
      const symbol = resolve(item.key);
      return symbol ? [{ step: 0, symbol, label: item.label.trim() || symbol.labelUk }] : [];
    });
    ordered = ordered.map((card, index) => ({ ...card, step: index + 1 }));
  }
  if (ordered.length < SEQUENCING_MIN_STEPS) {
    return {
      pages: [],
      hint: 'Додайте щонайменше ' + SEQUENCING_MIN_STEPS + ' кроки, щоб скласти послідовність.',
    };
  }
  const cards = shuffleSequence(ordered, config.options.sequence.seed, (order) =>
    isRightOrder(ordered, order),
  );
  const pages: Sheet[] = [{ kind: 'sequence', cards, steps: ordered.length, cardNumbers, size }];
  if (answerKey) {
    pages.push({ kind: 'sequence-key', cards: ordered, size, notes: freeOrderNotes(ordered) });
  }
  return { pages };
}
