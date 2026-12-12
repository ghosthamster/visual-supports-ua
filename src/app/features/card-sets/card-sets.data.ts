import type { FitzgeraldGroup } from '../../core/talk-board';
import { LabelPosition, LetterCase } from '../../core/models';
import { VOCABULARY_UK, VocabularyCategory, VocabularyEntry } from '../../data/vocabulary-uk';

export type CardSize = 'S' | 'M' | 'L';
export type CardFont = 'Nunito' | 'Andika';

export interface CardSetsPrintSettings {
  readonly size: CardSize;
  readonly font: CardFont;
  readonly letterCase: LetterCase;
  readonly labelPosition: LabelPosition;
  readonly coloredBorder: boolean;
  readonly keyring: boolean;
}

export const CARD_SETS_PRINT_SETTINGS_KEY = 'vs.cardSets.printSettings';

export const DEFAULT_CARD_SETS_PRINT_SETTINGS: CardSetsPrintSettings = {
  size: 'M',
  font: 'Nunito',
  letterCase: 'upper',
  labelPosition: 'below',
  coloredBorder: false,
  keyring: false,
};

const VALID_CARD_SIZES: readonly CardSize[] = ['S', 'M', 'L'];
const VALID_CARD_FONTS: readonly CardFont[] = ['Nunito', 'Andika'];
const VALID_LETTER_CASES: readonly LetterCase[] = ['upper', 'lower', 'asTyped'];
const VALID_LABEL_POSITIONS: readonly LabelPosition[] = ['above', 'below', 'none'];

export function loadCardSetsPrintSettings(storage?: Storage | null): CardSetsPrintSettings {
  if (!storage) {
    return { ...DEFAULT_CARD_SETS_PRINT_SETTINGS };
  }
  try {
    const raw = storage.getItem(CARD_SETS_PRINT_SETTINGS_KEY);
    if (!raw) {
      return { ...DEFAULT_CARD_SETS_PRINT_SETTINGS };
    }
    const parsed = JSON.parse(raw) as Partial<Record<keyof CardSetsPrintSettings, unknown>>;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_CARD_SETS_PRINT_SETTINGS };
    }
    return {
      size: VALID_CARD_SIZES.includes(parsed.size as CardSize)
        ? (parsed.size as CardSize)
        : DEFAULT_CARD_SETS_PRINT_SETTINGS.size,
      font: VALID_CARD_FONTS.includes(parsed.font as CardFont)
        ? (parsed.font as CardFont)
        : DEFAULT_CARD_SETS_PRINT_SETTINGS.font,
      letterCase: VALID_LETTER_CASES.includes(parsed.letterCase as LetterCase)
        ? (parsed.letterCase as LetterCase)
        : DEFAULT_CARD_SETS_PRINT_SETTINGS.letterCase,
      labelPosition: VALID_LABEL_POSITIONS.includes(parsed.labelPosition as LabelPosition)
        ? (parsed.labelPosition as LabelPosition)
        : DEFAULT_CARD_SETS_PRINT_SETTINGS.labelPosition,
      coloredBorder:
        typeof parsed.coloredBorder === 'boolean'
          ? parsed.coloredBorder
          : DEFAULT_CARD_SETS_PRINT_SETTINGS.coloredBorder,
      keyring:
        typeof parsed.keyring === 'boolean'
          ? parsed.keyring
          : DEFAULT_CARD_SETS_PRINT_SETTINGS.keyring,
    };
  } catch {
    return { ...DEFAULT_CARD_SETS_PRINT_SETTINGS };
  }
}

export function saveCardSetsPrintSettings(
  settings: CardSetsPrintSettings,
  storage?: Storage | null,
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(CARD_SETS_PRINT_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-browsing failures.
  }
}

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
  readonly fitzgeraldGroup: FitzgeraldGroup;
  readonly imageUrl: string;
  readonly enabled: boolean;
  readonly isCustom?: boolean;
}

/**
 * Fitzgerald-like AAC colour-coding key adapted for Ukrainian classroom card sets.
 *
 * Colours follow the WORD TYPE of the card, not its vocabulary topic:
 * - `people`   -> Yellow (`#d49b00`): people
 * - `actions`  -> Green  (`#2b8a4e`): verbs and actions, wherever they live in the vocabulary
 *                                     (e.g. «пити», «мити руки», «гратися»)
 * - `nouns`    -> Orange (`#d96b1f`): objects, places, food, events and routines
 * - `emotions` -> Blue   (`#2563eb`): feelings and physical/sensory states
 * - `requests` -> Pink   (`#d63d82`): requests, answers and social phrases (так, ні, допоможи, стоп, ще…)
 *
 * The topic `VocabularyCategory` gives the default group; `FITZGERALD_GROUP_OVERRIDES` fixes the entries
 * whose word type differs from their topic.
 */
export type { FitzgeraldGroup } from '../../core/talk-board';

export interface FitzgeraldColorSpec {
  readonly group: FitzgeraldGroup;
  readonly labelUk: string;
  /** Compact label for the printed legend row. */
  readonly shortLabelUk: string;
  readonly color: string;
  readonly categories: readonly VocabularyCategory[];
}

export const FITZGERALD_KEY: readonly FitzgeraldColorSpec[] = [
  {
    group: 'people',
    labelUk: 'Люди',
    shortLabelUk: 'Люди',
    color: '#d49b00',
    categories: ['people'],
  },
  {
    group: 'actions',
    labelUk: 'Дії',
    shortLabelUk: 'Дії',
    color: '#2b8a4e',
    categories: ['actions'],
  },
  {
    group: 'nouns',
    labelUk: 'Предмети, місця та події',
    shortLabelUk: 'Предмети',
    color: '#d96b1f',
    categories: ['food', 'play', 'places', 'routine', 'school', 'hygiene', 'rewards'],
  },
  {
    group: 'emotions',
    labelUk: 'Емоції та стани',
    shortLabelUk: 'Емоції',
    color: '#2563eb',
    categories: ['emotions'],
  },
  {
    group: 'requests',
    labelUk: 'Прохання і відповіді',
    shortLabelUk: 'Прохання',
    color: '#d63d82',
    categories: ['requests'],
  },
];

const FITZGERALD_BY_GROUP: Record<FitzgeraldGroup, FitzgeraldColorSpec> = {
  people: FITZGERALD_KEY[0],
  actions: FITZGERALD_KEY[1],
  nouns: FITZGERALD_KEY[2],
  emotions: FITZGERALD_KEY[3],
  requests: FITZGERALD_KEY[4],
};

const FITZGERALD_BY_CATEGORY: Record<VocabularyCategory, FitzgeraldColorSpec> = {
  people: FITZGERALD_BY_GROUP.people,
  actions: FITZGERALD_BY_GROUP.actions,
  food: FITZGERALD_BY_GROUP.nouns,
  play: FITZGERALD_BY_GROUP.nouns,
  places: FITZGERALD_BY_GROUP.nouns,
  routine: FITZGERALD_BY_GROUP.nouns,
  school: FITZGERALD_BY_GROUP.nouns,
  hygiene: FITZGERALD_BY_GROUP.nouns,
  rewards: FITZGERALD_BY_GROUP.nouns,
  emotions: FITZGERALD_BY_GROUP.emotions,
  requests: FITZGERALD_BY_GROUP.requests,
};

/**
 * Word-type overrides for vocabulary entries whose grammatical type differs from their topic
 * category (e.g. verbs stored under food, school, hygiene, routine, play, emotions, or requests).
 */
export const FITZGERALD_GROUP_OVERRIDES: Readonly<Record<string, FitzgeraldGroup>> = {
  // Routine verbs
  'йти до школи': 'actions',
  'роздягнутися': 'actions',
  'одягнутися': 'actions',
  'перевзутися': 'actions',
  'зібрати речі': 'actions',
  'почати': 'actions',
  // Hygiene verbs
  'мити руки': 'actions',
  'витерти руки': 'actions',
  'піти в туалет': 'actions',
  'змити воду': 'actions',
  'чистити зуби': 'actions',
  'висякатися': 'actions',
  'умитися': 'actions',
  'прийняти душ': 'actions',
  'змінити підгузок': 'actions',
  'розчесатися': 'actions',
  // Food verbs
  'їсти': 'actions',
  'пити': 'actions',
  // School verbs
  'читати': 'actions',
  'писати': 'actions',
  'малювати': 'actions',
  'розфарбовувати': 'actions',
  'рахувати': 'actions',
  'слухати': 'actions',
  'сидіти тихо': 'actions',
  'ліпити': 'actions',
  'клеїти': 'actions',
  'різати': 'actions',
  'співати': 'actions',
  'танцювати': 'actions',
  'підняти руку': 'actions',
  'працювати': 'actions',
  // Play verbs
  'гратися': 'actions',
  // Emotions verbs
  'плакати': 'actions',
  'сміятися': 'actions',
  'усміхатися': 'actions',
  'заспокоїтися': 'actions',
  // Requests verbs & physical/sensory states
  'вийти': 'actions',
  'запитати': 'actions',
  'мені боляче': 'emotions',
  // Clothing and waking/sleeping steps
  'застібнути': 'actions',
  "зав'язати шнурки": 'actions',
  'прокинутися': 'actions',
  'лягти спати': 'actions',
  // Routine social phrases
  'готово': 'requests',
  // Rewards social phrases
  'молодець': 'requests',
  'мені подобається': 'requests',
};

export function getFitzgeraldSpecForGroup(group: FitzgeraldGroup): FitzgeraldColorSpec {
  return FITZGERALD_BY_GROUP[group];
}

export function getFitzgeraldSpec(
  category: VocabularyCategory,
  label?: string,
): FitzgeraldColorSpec {
  if (label) {
    const override = FITZGERALD_GROUP_OVERRIDES[label];
    if (override) {
      return FITZGERALD_BY_GROUP[override];
    }
  }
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
      'сховатися',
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
    fitzgeraldGroup: getFitzgeraldSpec(entry.category, entry.uk).group,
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
