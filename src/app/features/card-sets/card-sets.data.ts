import { LetterCase } from '../../core/models';
import { VOCABULARY_UK, VocabularyCategory, VocabularyEntry } from '../../data/vocabulary-uk';

export type CardSize = 'S' | 'M' | 'L';
export type CardFont = 'Nunito' | 'Andika';

export interface CardSetPreset {
  readonly id: string;
  readonly titleUk: string;
  readonly descriptionUk: string;
  /** Exact `uk` labels from `VOCABULARY_UK`, resolved to `arasaacId` at runtime. */
  readonly labels: readonly string[];
}

export interface CardSetItem {
  readonly id: string;
  readonly label: string;
  readonly arasaacId: number;
  readonly category: VocabularyCategory;
  readonly imageUrl: string;
  readonly enabled: boolean;
  readonly isCustom?: boolean;
}

/**
 * Fitzgerald-like AAC colour-coding key adapted for Ukrainian classroom card sets.
 *
 * Mapping of `VocabularyCategory` to Fitzgerald border colour groups:
 * - `people`   -> Yellow (`#d49b00`): people (`people`)
 * - `actions`  -> Green  (`#2b8a4e`): actions & verbs (`actions`)
 * - `nouns`    -> Orange (`#d96b1f`): objects, places, routines, food, play, hygiene, school, rewards
 *                                     (`food`, `play`, `places`, `routine`, `school`, `hygiene`, `rewards`)
 * - `emotions` -> Blue   (`#2563eb`): emotions & physical/sensory states (`emotions`)
 * - `requests` -> Pink   (`#d63d82`): requests, answers & social phrases (`requests`)
 */
export type FitzgeraldGroup = 'people' | 'actions' | 'nouns' | 'emotions' | 'requests';

export interface FitzgeraldColorSpec {
  readonly group: FitzgeraldGroup;
  readonly labelUk: string;
  readonly color: string;
  readonly categories: readonly VocabularyCategory[];
}

export const FITZGERALD_KEY: readonly FitzgeraldColorSpec[] = [
  {
    group: 'people',
    labelUk: 'Люди',
    color: '#d49b00',
    categories: ['people'],
  },
  {
    group: 'actions',
    labelUk: 'Дії',
    color: '#2b8a4e',
    categories: ['actions'],
  },
  {
    group: 'nouns',
    labelUk: 'Предмети, місця та події',
    color: '#d96b1f',
    categories: ['food', 'play', 'places', 'routine', 'school', 'hygiene', 'rewards'],
  },
  {
    group: 'emotions',
    labelUk: 'Емоції та стани',
    color: '#2563eb',
    categories: ['emotions'],
  },
  {
    group: 'requests',
    labelUk: 'Прохання і відповіді',
    color: '#d63d82',
    categories: ['requests'],
  },
];

const FITZGERALD_BY_CATEGORY: Record<VocabularyCategory, FitzgeraldColorSpec> = {
  people: FITZGERALD_KEY[0],
  actions: FITZGERALD_KEY[1],
  food: FITZGERALD_KEY[2],
  play: FITZGERALD_KEY[2],
  places: FITZGERALD_KEY[2],
  routine: FITZGERALD_KEY[2],
  school: FITZGERALD_KEY[2],
  hygiene: FITZGERALD_KEY[2],
  rewards: FITZGERALD_KEY[2],
  emotions: FITZGERALD_KEY[3],
  requests: FITZGERALD_KEY[4],
};

export function getFitzgeraldSpec(category: VocabularyCategory): FitzgeraldColorSpec {
  return FITZGERALD_BY_CATEGORY[category];
}

export const CARD_FONT_OPTIONS: readonly { value: CardFont; labelUk: string }[] = [
  { value: 'Nunito', labelUk: 'Nunito (м’який)' },
  { value: 'Andika', labelUk: 'Andika (чіткий)' },
];

const CARD_FONT_STACKS: Record<CardFont, string> = {
  Nunito: "'Nunito', system-ui, -apple-system, sans-serif",
  Andika: "'Andika', system-ui, -apple-system, sans-serif",
};

export function resolveCardFontStack(font: CardFont): string {
  return CARD_FONT_STACKS[font];
}

export function arasaacImageUrl(id: number): string {
  return `https://static.arasaac.org/pictograms/${id}/${id}_500.png`;
}

export function normalizeUkSearch(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’ʼ`‘´]/gu, "'")
    .trim();
}

export function formatCardLabel(text: string, letterCase: LetterCase): string {
  if (!text) {
    return '';
  }
  switch (letterCase) {
    case 'upper':
      return text.toLocaleUpperCase('uk-UA');
    case 'lower':
      return text.toLocaleLowerCase('uk-UA');
    case 'asTyped':
      return text;
  }
}

export function formatCardCountUk(count: number): string {
  const abs = Math.abs(count);
  const mod100 = abs % 100;
  const mod10 = abs % 10;
  if (mod100 >= 11 && mod100 <= 14) {
    return `${count} карток`;
  }
  if (mod10 === 1) {
    return `${count} картка`;
  }
  if (mod10 >= 2 && mod10 <= 4) {
    return `${count} картки`;
  }
  return `${count} карток`;
}

export function formatSheetCountUk(count: number): string {
  if (count === 0) {
    return '0 арк. A4';
  }
  return `${count} арк. A4`;
}

export const CARD_SETS_PRESETS: readonly CardSetPreset[] = [
  {
    id: 'requests',
    titleUk: 'Прохання',
    descriptionUk: 'Базові картки для прохань, відповідей і звернень у класі.',
    labels: [
      'допоможи',
      'ще',
      'мені потрібна перерва',
      'стоп',
      'так',
      'ні',
      'пити',
      'туалет',
      'я хочу',
      'не розумію',
      'занадто голосно',
      'вийти',
    ],
  },
  {
    id: 'emotions',
    titleUk: 'Емоції',
    descriptionUk: 'Картки для розпізнавання й вираження почуттів та фізичного стану.',
    labels: [
      'веселий',
      'сумний',
      'сердитий',
      'наляканий',
      'втомлений',
      'спокійний',
      'тривожно',
      'мені боляче',
      'здивований',
      'хворий',
      'соромно',
      'гордий',
      'нудно',
      'холодно',
      'жарко',
      'заспокоїтися',
    ],
  },
  {
    id: 'school-day',
    titleUk: 'Шкільний день',
    descriptionUk: 'Типова послідовність подій і занять протягом шкільного дня.',
    labels: [
      'йти до школи',
      'роздягнутися',
      'перевзутися',
      'ранкове коло',
      'урок',
      'читати',
      'писати',
      'рахувати',
      'малювати',
      'перерва',
      'сніданок',
      'фізкультура',
      'обід',
      'прогулянка',
      'зібрати речі',
      'одягнутися',
      'додому',
      'готово',
    ],
  },
  {
    id: 'hygiene',
    titleUk: 'Гігієна',
    descriptionUk: 'Покрокові картки для туалету, миття рук і щоденного догляду.',
    labels: [
      'піти в туалет',
      'туалетний папір',
      'змити воду',
      'мити руки',
      'мило',
      'витерти руки',
      'рушник',
      'умитися',
      'чистити зуби',
      'висякатися',
      'розчесатися',
      'прийняти душ',
    ],
  },
  {
    id: 'food',
    titleUk: 'Їжа',
    descriptionUk: 'Напої, страви, фрукти й перекуси для їдальні та вибору їжі.',
    labels: [
      'їсти',
      'пити',
      'вода',
      'сік',
      'чай',
      'молоко',
      'суп',
      'каша',
      'макарони',
      'картопля',
      'хліб',
      'канапка',
      'яблуко',
      'банан',
      'печиво',
      'йогурт',
    ],
  },
  {
    id: 'play-rewards',
    titleUk: 'Ігри та винагороди',
    descriptionUk: 'Улюблені ігри, відпочинок і заохочення для мотивації.',
    labels: [
      'гратися',
      'кубики',
      'пазл',
      'конструктор',
      "м'яч",
      'гойдалка',
      'гірка',
      'мильні бульбашки',
      'планшет',
      'музика',
      'мультфільм',
      'антистрес',
      'зірка',
      'наліпка',
      'молодець',
      'винагорода',
    ],
  },
  {
    id: 'safety',
    titleUk: 'Безпека',
    descriptionUk: 'Повітряна тривога, укриття, переходи й правила безпечної поведінки.',
    labels: [
      'повітряна тривога',
      'укриття',
      'навушники',
      'тримати за руку',
      'чекати',
      'стоп',
      'стати в чергу',
      'тихо',
      'подихати',
      'спокійні руки',
      'куточок спокою',
      'вчитель',
    ],
  },
];

const VOCABULARY_BY_UK = new Map<string, VocabularyEntry>(
  VOCABULARY_UK.map((entry) => [entry.uk, entry]),
);

export function resolveVocabularyEntry(
  ukLabel: string,
  vocabulary: readonly VocabularyEntry[] = VOCABULARY_UK,
): VocabularyEntry | undefined {
  if (vocabulary === VOCABULARY_UK) {
    return VOCABULARY_BY_UK.get(ukLabel);
  }
  return vocabulary.find((entry) => entry.uk === ukLabel);
}

export function createCardItemFromEntry(entry: VocabularyEntry, isCustom = false): CardSetItem | null {
  if (!entry.arasaacId) {
    return null;
  }
  return {
    id: `${entry.uk}:${entry.arasaacId}`,
    label: entry.uk,
    arasaacId: entry.arasaacId,
    category: entry.category,
    imageUrl: arasaacImageUrl(entry.arasaacId),
    enabled: true,
    isCustom,
  };
}

export function resolvePresetCards(
  preset: CardSetPreset,
  vocabulary: readonly VocabularyEntry[] = VOCABULARY_UK,
): CardSetItem[] {
  const cards: CardSetItem[] = [];
  for (const label of preset.labels) {
    const entry = resolveVocabularyEntry(label, vocabulary);
    if (!entry) {
      continue;
    }
    const item = createCardItemFromEntry(entry, false);
    if (item) {
      cards.push(item);
    }
  }
  return cards;
}

export function findCardSetPreset(id: string | null | undefined): CardSetPreset | undefined {
  if (!id) {
    return undefined;
  }
  return CARD_SETS_PRESETS.find((preset) => preset.id === id);
}

export function searchVocabularyForCards(
  query: string,
  vocabulary: readonly VocabularyEntry[] = VOCABULARY_UK,
  limit = 12,
): VocabularyEntry[] {
  const normalized = normalizeUkSearch(query);
  if (!normalized) {
    return [];
  }

  const scored: { entry: VocabularyEntry; rank: number }[] = [];
  for (const entry of vocabulary) {
    if (!entry.arasaacId) {
      continue;
    }
    const ukNorm = normalizeUkSearch(entry.uk);
    const aliasesNorm = (entry.aliases ?? []).map(normalizeUkSearch);

    let rank = Number.POSITIVE_INFINITY;
    if (ukNorm === normalized) {
      rank = 0;
    } else if (ukNorm.startsWith(normalized)) {
      rank = 1;
    } else if (aliasesNorm.some((alias) => alias === normalized)) {
      rank = 2;
    } else if (aliasesNorm.some((alias) => alias.startsWith(normalized))) {
      rank = 3;
    } else if (ukNorm.includes(normalized)) {
      rank = 4;
    } else if (aliasesNorm.some((alias) => alias.includes(normalized))) {
      rank = 5;
    }

    if (Number.isFinite(rank)) {
      scored.push({ entry, rank });
    }
  }

  scored.sort((a, b) => a.rank - b.rank || a.entry.uk.localeCompare(b.entry.uk, 'uk-UA'));
  return scored.slice(0, limit).map((item) => item.entry);
}
