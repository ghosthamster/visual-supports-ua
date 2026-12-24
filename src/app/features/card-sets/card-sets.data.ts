import { APP_LOCAL_STORAGE_KEYS } from '../../core/app-storage';
import type { FitzgeraldGroup } from '../../core/talk-board';
import { LabelPosition, LetterCase } from '../../core/models';
import type { VocabularyCategory, VocabularyEntry } from '../../data/vocabulary-uk';
import { findPin, VOCABULARY_PINS, type VocabularyPin } from '../../data/vocabulary-pins';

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

export const CARD_SETS_PRINT_SETTINGS_KEY = APP_LOCAL_STORAGE_KEYS.cardSetsPrintSettings;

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
  /**
   * What cards say instead of their dictionary word, by word: «Книги» under «книжкова полиця». Such
   * a set is only for printing: games and worksheets show and say the word itself.
   */
  readonly captions?: Readonly<Record<string, string>>;
  /** Border colour of the ready cards of a set with captions: the word no longer tells their type. */
  readonly group?: FitzgeraldGroup;
}

export interface CardSetItem {
  readonly id: string;
  /** The dictionary word of the picture. */
  readonly word: string;
  /** What the card says: the word, or the caption the set gives it. */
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
 * - `emotions` -> Blue   (`#2563eb`): feelings, physical/sensory states and descriptors
 *                                     (colours, shapes, sizes, opposites, positions)
 * - `requests` -> Pink   (`#d63d82`): requests, answers and social phrases (так, ні, допоможи, стоп, ще…)
 *
 * The topic `VocabularyCategory` gives the default group. A label that starts with an infinitive is
 * always a verb (green); `FITZGERALD_GROUP_OVERRIDES` fixes the remaining entries whose word type
 * differs from their topic.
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
    categories: [
      'food',
      'play',
      'places',
      'routine',
      'school',
      'hygiene',
      'rewards',
      'animals',
      'nature',
      'body',
      'clothes',
      'home',
      'transport',
      'time',
      'sport',
      'music',
      'holidays',
      'toys',
    ],
  },
  {
    group: 'emotions',
    labelUk: 'Емоції, стани й ознаки',
    shortLabelUk: 'Емоції й ознаки',
    color: '#2563eb',
    categories: ['emotions', 'descriptors'],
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
  animals: FITZGERALD_BY_GROUP.nouns,
  nature: FITZGERALD_BY_GROUP.nouns,
  body: FITZGERALD_BY_GROUP.nouns,
  clothes: FITZGERALD_BY_GROUP.nouns,
  home: FITZGERALD_BY_GROUP.nouns,
  transport: FITZGERALD_BY_GROUP.nouns,
  time: FITZGERALD_BY_GROUP.nouns,
  sport: FITZGERALD_BY_GROUP.nouns,
  music: FITZGERALD_BY_GROUP.nouns,
  holidays: FITZGERALD_BY_GROUP.nouns,
  toys: FITZGERALD_BY_GROUP.nouns,
  descriptors: FITZGERALD_BY_GROUP.emotions,
  emotions: FITZGERALD_BY_GROUP.emotions,
  requests: FITZGERALD_BY_GROUP.requests,
};

/**
 * Word-type overrides for vocabulary entries whose grammatical type differs from their topic
 * category (e.g. verbs stored under food, school, hygiene, routine, play, emotions, or requests).
 */
export const FITZGERALD_GROUP_OVERRIDES: Readonly<Record<string, FitzgeraldGroup>> = {
  // People and professions filed under a topic (sport, music, school): the people colour.
  воротар: 'people',
  чемпіон: 'people',
  вокаліст: 'people',
  гітарист: 'people',
  випускник: 'people',
  школяр: 'people',
  школярка: 'people',
  // Routine verbs
  'йти до школи': 'actions',
  роздягнутися: 'actions',
  одягнутися: 'actions',
  перевзутися: 'actions',
  'зібрати речі': 'actions',
  почати: 'actions',
  // Hygiene verbs
  'мити руки': 'actions',
  'витерти руки': 'actions',
  'піти в туалет': 'actions',
  'змити воду': 'actions',
  'чистити зуби': 'actions',
  висякатися: 'actions',
  умитися: 'actions',
  'прийняти душ': 'actions',
  'змінити підгузок': 'actions',
  розчесатися: 'actions',
  'зняти штани': 'actions',
  'прийняти ванну': 'actions',
  'помити голову': 'actions',
  'підстригти нігті': 'actions',
  пісяти: 'actions',
  какати: 'actions',
  // Hygiene states
  чистий: 'emotions',
  брудний: 'emotions',
  // Physical/descriptive states stored under school or routine
  великий: 'emotions',
  маленький: 'emotions',
  високий: 'emotions',
  довгий: 'emotions',
  короткий: 'emotions',
  важкий: 'emotions',
  повний: 'emotions',
  порожній: 'emotions',
  однаковий: 'emotions',
  різний: 'emotions',
  слизько: 'emotions',
  розбито: 'emotions',
  // Food verbs & tastes
  їсти: 'actions',
  пити: 'actions',
  солодкий: 'emotions',
  кислий: 'emotions',
  солоний: 'emotions',
  гіркий: 'emotions',
  смачно: 'emotions',
  // School verbs
  читати: 'actions',
  писати: 'actions',
  малювати: 'actions',
  розфарбовувати: 'actions',
  рахувати: 'actions',
  слухати: 'actions',
  'сидіти тихо': 'actions',
  ліпити: 'actions',
  клеїти: 'actions',
  різати: 'actions',
  співати: 'actions',
  танцювати: 'actions',
  'підняти руку': 'actions',
  працювати: 'actions',
  "з'єднати": 'actions',
  'відкрити книгу': 'actions',
  'перегорнути сторінку': 'actions',
  вчитися: 'actions',
  // Play verbs
  гратися: 'actions',
  // Emotions verbs
  плакати: 'actions',
  сміятися: 'actions',
  усміхатися: 'actions',
  заспокоїтися: 'actions',
  любити: 'actions',
  // Requests verbs & physical/sensory states
  вийти: 'actions',
  запитати: 'actions',
  'мені боляче': 'emotions',
  'занадто голосно': 'emotions',
  // Clothing, waking/sleeping and holiday actions
  застібнути: 'actions',
  розстібнути: 'actions',
  "зав'язати шнурки": 'actions',
  взутися: 'actions',
  роззутися: 'actions',
  'надіти штани': 'actions',
  'скласти одяг': 'actions',
  'повісити одяг': 'actions',
  прокинутися: 'actions',
  'лягти спати': 'actions',
  'задути свічки': 'actions',
  // Sport, holiday and household actions
  'кататися на лижах': 'actions',
  'кататися на ковзанах': 'actions',
  'кататися на самокаті': 'actions',
  'прикрашати ялинку': 'actions',
  'шукати крашанки': 'actions',
  'відкривати подарунок': 'actions',
  прати: 'actions',
  прасувати: 'actions',
  'мити тарілки': 'actions',
  пилососити: 'actions',
  'мити підлогу': 'actions',
  'витирати пил': 'actions',
  'відчиняти вікно': 'actions',
  'відчиняти двері': 'actions',
  шити: 'actions',
  "в'язати": 'actions',
  'вішати білизну': 'actions',
  'міняти батарейку': 'actions',
  'заряджати батарею': 'actions',
  'вставляти вилку': 'actions',
  'виймати вилку': 'actions',
  'мити вікно': 'actions',
  'мити машину': 'actions',
  'забивати цвях': 'actions',
  пиляти: 'actions',
  свердлити: 'actions',
  провітрювати: 'actions',
  // Body sensations filed under body: they are states, like «нежить» and «температура» (blue).
  поколювання: 'emotions',
  судома: 'emotions',
  // Gerund used as an exercise name
  лазіння: 'actions',
  // Routine social phrases
  готово: 'requests',
  // Rewards social phrases
  молодець: 'requests',
  'мені подобається': 'requests',
};

/** Ukrainian infinitive endings: -ти, -тися/-тись (reflexive), -чи, -чися/-чись («пекти», «берегтися»). */
const INFINITIVE = /^[а-щьюяєіїґ'’-]+(?:ти|тися|тись|чи|чися|чись)$/u;

/**
 * Plural nouns, adverbs and imperatives («навчи мене») that only look like infinitives and keep
 * their topic colour.
 */
const NOT_INFINITIVES: ReadonlySet<string> = new Set([
  'фрукти',
  'шорти',
  'ноти',
  'кастаньєти',
  'навпроти',
  'мати',
  'навчи',
  'морепродукти',
]);

/**
 * True when the label starts with an infinitive («відчиняти двері», «дути свічки», «радити»): such
 * a card is a verb card, whichever topic it was filed under.
 */
export function startsWithInfinitive(label: string): boolean {
  const firstWord = label.trim().toLowerCase().split(/\s+/u)[0] ?? '';
  return INFINITIVE.test(firstWord) && !NOT_INFINITIVES.has(firstWord);
}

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
    // Every other verb is recognised by its infinitive, so a newly added word cannot be missed.
    if (category !== 'actions' && startsWithInfinitive(label)) {
      return FITZGERALD_BY_GROUP.actions;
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
  {
    id: 'clothing',
    titleUk: 'Одяг і одягання',
    descriptionUk: 'Картки з одягом, взуттям і кроками одягання для дому та школи.',
    labels: [
      'одягнутися',
      'роздягнутися',
      'білизна',
      'футболка',
      'сорочка',
      'светр',
      'штани',
      'шорти',
      'сукня',
      'шкарпетки',
      'куртка',
      'шапка',
      'шарф',
      'рукавички',
      'черевики',
      'кросівки',
      'взутися',
      'роззутися',
      'застібнути',
      "зав'язати шнурки",
    ],
  },
  {
    id: 'body-health',
    titleUk: 'Тіло і самопочуття',
    descriptionUk: 'Частини тіла, симптоми й картки, щоб показати, де саме болить.',
    labels: [
      'голова',
      'очі',
      'вуха',
      'ніс',
      'рот',
      'зуби',
      'горло',
      'шия',
      'рука',
      'нога',
      'живіт',
      'спина',
      'мені боляче',
      'болить голова',
      'болить живіт',
      'болить зуб',
      'болить горло',
      'болить вухо',
      'болить спина',
      'температура',
      'нежить',
      'нудить',
      'градусник',
      'ліки',
    ],
  },
  {
    id: 'classroom-instructions',
    titleUk: 'Інструкції на уроці',
    descriptionUk: 'Чіткі підказки для роботи в класі, виконання завдань і взаємодії.',
    labels: [
      'увага',
      'сидіти',
      'встати',
      'слухати',
      'дивитися',
      'тихо',
      'підняти руку',
      'покажи',
      'взяти',
      'покласти',
      'відкрити книгу',
      'перегорнути сторінку',
      'повторити',
      'чекати',
      'моя черга',
      'твоя черга',
      'разом',
      'самостійно',
      'правильно',
      'готово',
    ],
  },
  {
    id: 'class-rules',
    titleUk: 'Правила класу',
    descriptionUk: 'Добрі правила класу в картинках: що ми робимо на уроці й коли можна відпочити.',
    group: 'actions',
    labels: [
      'слухати',
      'підняти руку',
      'моя черга',
      'питати',
      'допоможи',
      'допомагати',
      'прибирати',
      'мені потрібна перерва',
    ],
    captions: {
      слухати: 'Слухаємо одне одного',
      'підняти руку': 'Піднімаємо руку, щоб сказати',
      'моя черга': 'Чекаємо своєї черги',
      питати: 'Питаємо, коли не розуміємо',
      допоможи: 'Просимо допомоги',
      допомагати: 'Допомагаємо одне одному',
      прибирати: 'Прибираємо за собою',
      'мені потрібна перерва': 'Можна зробити перерву',
    },
  },
  {
    id: 'desk-cards',
    titleUk: 'Прохання на уроці',
    descriptionUk:
      'Картки на парту: дитина показує, що їй потрібно на уроці, і говорити не обов’язково.',
    group: 'requests',
    labels: [
      'мені потрібна перерва',
      'допоможи',
      'не розумію',
      'ще раз',
      'повільно',
      'питати',
      'готовий',
      'готово',
      'занадто голосно',
      'навушники',
      'мені потрібно в туалет',
      'мені боляче',
    ],
    captions: {
      'мені потрібна перерва': 'Мені потрібна перерва',
      допоможи: 'Допоможіть, будь ласка',
      'не розумію': 'Не розумію',
      'ще раз': 'Повторіть, будь ласка',
      повільно: 'Повільніше, будь ласка',
      питати: 'Маю запитання',
      готовий: 'Я готовий / готова',
      готово: 'Завдання зроблено',
      'занадто голосно': 'Занадто голосно',
      навушники: 'Мені потрібні навушники',
      'мені потрібно в туалет': 'Мені потрібно в туалет',
      'мені боляче': 'Мені боляче',
    },
  },
  {
    id: 'school-subjects',
    titleUk: 'Предмети НУШ: 1–4 класи',
    descriptionUk: 'Картки уроків Нової української школи для розкладу в класі.',
    group: 'nouns',
    labels: [
      'українська мова',
      'читати',
      'математика',
      'природознавство',
      'англійська',
      'інформатика',
      'трудове навчання',
      'образотворче мистецтво',
      'малювати',
      'музичне мистецтво',
      'фізкультура',
      'танцювати',
    ],
    captions: {
      'українська мова': 'Українська мова',
      читати: 'Літературне читання',
      математика: 'Математика',
      природознавство: 'Я досліджую світ',
      англійська: 'Англійська мова',
      інформатика: 'Інформатика',
      'трудове навчання': 'Дизайн і технології',
      // Its picture has notes, a drawing and ballet shoes: the whole integrated course.
      'образотворче мистецтво': 'Мистецтво',
      малювати: 'Образотворче мистецтво',
      'музичне мистецтво': 'Музичне мистецтво',
      фізкультура: 'Фізична культура',
      танцювати: 'Хореографія',
    },
  },
  {
    id: 'classroom-labels',
    titleUk: 'Підписи для полиць і зон класу',
    descriptionUk:
      'Картки для класу: підпишіть полиці, коробки й куточки, щоб було видно, де що є.',
    group: 'nouns',
    labels: [
      'я хочу іграшку',
      'книжкова полиця',
      'настільна гра',
      'конструктор',
      'пазл',
      'кубики',
      "м'яч",
      'музичний інструмент',
      'зошит',
      'кольорові олівці',
      'фломастери',
      'фарби',
      'папір',
      'ножиці',
      'клей',
      'пластилін',
      'малювати',
      'куточок читання',
      'куточок спокою',
      'роздягальня',
      'рюкзак',
      'умивальник',
      'туалет',
      'смітник',
    ],
    captions: {
      'я хочу іграшку': 'Іграшки',
      'книжкова полиця': 'Книги',
      'настільна гра': 'Настільні ігри',
      конструктор: 'Конструктор',
      пазл: 'Пазли',
      кубики: 'Кубики',
      "м'яч": 'М’ячі',
      'музичний інструмент': 'Музичні інструменти',
      зошит: 'Зошити',
      'кольорові олівці': 'Кольорові олівці',
      фломастери: 'Фломастери',
      фарби: 'Фарби',
      папір: 'Папір',
      ножиці: 'Ножиці',
      клей: 'Клей',
      пластилін: 'Пластилін',
      малювати: 'Куточок творчості',
      'куточок читання': 'Куточок читання',
      'куточок спокою': 'Куточок спокою',
      роздягальня: 'Роздягальня',
      рюкзак: 'Рюкзаки',
      умивальник: 'Умивальник',
      туалет: 'Туалет',
      смітник: 'Смітник',
    },
  },
  {
    id: 'transport',
    titleUk: 'Транспорт',
    descriptionUk: 'Види транспорту, світлофор і пішохідний перехід.',
    labels: [
      'машина',
      'автобус',
      'трамвай',
      'метро',
      'таксі',
      'поїзд',
      'літак',
      'вертоліт',
      'корабель',
      'човен',
      'велосипед',
      'самокат',
      'мотоцикл',
      'вантажівка',
      'трактор',
      'швидка допомога',
      'пожежна машина',
      'поліцейська машина',
      'пішохідний перехід',
      'світлофор',
    ],
  },
  {
    id: 'animals',
    titleUk: 'Тварини',
    descriptionUk: 'Свійські, лісові та екзотичні тварини, птахи й комахи для ігор і занять.',
    labels: [
      'кіт',
      'собака',
      'кролик',
      'корова',
      'кінь',
      'свиня',
      'вівця',
      'коза',
      'качка',
      'півень',
      'птах',
      'сова',
      'їжак',
      'білка',
      'лисиця',
      'вовк',
      'ведмідь',
      'жаба',
      'черепаха',
      'метелик',
      'бджола',
      'лев',
      'слон',
      'жираф',
    ],
  },
  {
    id: 'colors-shapes',
    titleUk: 'Кольори і форми',
    descriptionUk: 'Основні кольори та геометричні фігури для навчання й сортування.',
    labels: [
      'червоний',
      'помаранчевий',
      'жовтий',
      'зелений',
      'синій',
      'фіолетовий',
      'рожевий',
      'коричневий',
      'сірий',
      'чорний',
      'білий',
      'коло',
      'квадрат',
      'трикутник',
      'прямокутник',
      'овал',
      'ромб',
      'серце',
    ],
  },
  {
    id: 'numbers',
    titleUk: 'Числа 0–10',
    descriptionUk: 'Числа від нуля до десяти для лічби, математики й ігор у класі.',
    labels: [
      'нуль',
      'один',
      'два',
      'три',
      'чотири',
      "п'ять",
      'шість',
      'сім',
      'вісім',
      "дев'ять",
      'десять',
    ],
  },
  {
    id: 'weather-seasons',
    titleUk: 'Погода і пори року',
    descriptionUk: 'Пори року, погодні явища й природні зміни для ранкового кола.',
    labels: [
      'зима',
      'весна',
      'літо',
      'осінь',
      'погода',
      'сонце',
      'хмара',
      'дощ',
      'сніг',
      'вітер',
      'гроза',
      'блискавка',
      'веселка',
      'туман',
      'мороз',
      'калюжа',
    ],
  },
  {
    id: 'sensory-needs',
    titleUk: 'Сенсорні потреби',
    descriptionUk: 'Способи саморегуляції, сенсорного розвантаження та комфорту.',
    labels: [
      'навушники',
      'беруші',
      'тихо',
      'занадто голосно',
      'мені потрібна перерва',
      'сенсорна кімната',
      'куточок спокою',
      'ковдра',
      'подушка',
      'крісло-мішок',
      'обійняти',
      'масаж',
      'гойдалка',
      'батут',
      'гамак',
      'антистрес',
      'жувальна іграшка',
      'подихати',
    ],
  },
  {
    id: 'polite-words',
    titleUk: 'Ввічливі слова',
    descriptionUk: 'Привітання, прощання, подяка та щоденні формули ввічливості.',
    labels: [
      'привіт',
      'доброго ранку',
      'добрий день',
      'добрий вечір',
      'на добраніч',
      'до побачення',
      'до зустрічі',
      'дякую',
      'будь ласка',
      'вибач',
      'ласкаво просимо',
      'смачного',
      'як справи',
      'все добре',
      'вітаю',
      'ділитися',
    ],
  },
  {
    id: 'holidays',
    titleUk: 'Свята',
    descriptionUk:
      'Головні свята й святкові речі: день народження, Різдво, новорічна ялинка, писанка, подарунок і торт зі свічками.',
    labels: [
      'свято',
      'день народження',
      'новорічна ніч',
      'різдво',
      'ялинка',
      'різдвяна зірка',
      'писанка',
      'великодній кролик',
      'прапор україни',
      'подарунок',
      'святковий торт',
      'задути свічки',
      'повітряна кулька',
    ],
  },
  {
    id: 'ukrainian-cuisine',
    titleUk: 'Українська кухня',
    descriptionUk: 'Знайомі домашні страви, випічка, напої й продукти українського столу.',
    labels: [
      'суп',
      'бульйон',
      'млинці',
      'картопля',
      'котлета',
      'салат',
      'хліб',
      'бублик',
      'пиріг',
      'сметана',
      'кисломолочний сир',
      'варення',
      'мед',
    ],
  },
  {
    id: 'pets-farm',
    titleUk: 'Домашні тварини',
    descriptionUk: 'Свійські тварини, домашні улюбленці та мешканці ферми.',
    labels: [
      'кіт',
      'собака',
      "хом'як",
      'папуга',
      'кролик',
      'корова',
      'кінь',
      'свиня',
      'вівця',
      'коза',
      'гуска',
      'індик',
      'качка',
      'півень',
      'курча',
      'осел',
    ],
  },
  {
    id: 'wild-animals',
    titleUk: 'Дикі тварини',
    descriptionUk: 'Лісові та екзотичні дикі тварини для розпізнавання, ігор і лото.',
    labels: [
      'вовк',
      'лисиця',
      'ведмідь',
      'білка',
      'їжак',
      'заєць',
      'олень',
      'лось',
      'кабан',
      'борсук',
      'бобер',
      'рись',
      'лев',
      'тигр',
      'слон',
      'жираф',
      'мавпа',
      'зебра',
      'крокодил',
      'носоріг',
      'бегемот',
      'верблюд',
      'кенгуру',
      'панда',
    ],
  },
  {
    id: 'birds-insects',
    titleUk: 'Птахи і комахи',
    descriptionUk: 'Птахи, їхні гнізда та пір’я, а також комахи, яких можна зустріти надворі.',
    labels: [
      'голуб',
      'горобець',
      'сорока',
      'ластівка',
      'сова',
      'лелека',
      'орел',
      'лебідь',
      'чайка',
      'страус',
      'павич',
      'фламінго',
      'гніздо',
      "пір'я",
      'метелик',
      'бджола',
      'мураха',
      'павук',
      'муха',
      'оса',
      'бабка',
      'жук',
      'сонечко',
      'гусінь',
    ],
  },
  {
    id: 'sea-life',
    titleUk: 'Морські мешканці',
    descriptionUk: 'Риби, ссавці й інші мешканці моря, океану та акваріума.',
    labels: [
      'дельфін',
      'кит',
      'акула',
      'восьминіг',
      'краб',
      'медуза',
      'морська зірка',
      'морський коник',
      'тюлень',
      'морж',
      'креветка',
      'мушля',
      'корал',
      'пінгвін',
      'риба',
    ],
  },
  {
    id: 'nature',
    titleUk: 'Природа',
    descriptionUk: 'Рослини, дерева, квіти та місця в природі: від листка до водоспаду.',
    labels: [
      'дерево',
      'квітка',
      'листок',
      'трава',
      'кущ',
      'гілка',
      'корінь',
      'насіння',
      'шишка',
      'жолудь',
      'сосна',
      'каштан',
      'троянда',
      'соняшник',
      'ромашка',
      'поле',
      'гай',
      'ліс',
      'гори',
      'річка',
      'озеро',
      'острів',
      'водоспад',
      'камінь',
    ],
  },
  {
    id: 'body-parts',
    titleUk: 'Частини тіла',
    descriptionUk:
      'Докладні картки частин тіла від голови до п’ят, щоб показати, де що розташоване.',
    labels: [
      'волосся',
      'голова',
      'очі',
      'брова',
      'вуха',
      'ніс',
      'щока',
      'рот',
      'зуби',
      'язик',
      'підборіддя',
      'шия',
      'плече',
      'лікоть',
      'рука',
      'палець',
      'груди',
      'живіт',
      'спина',
      'стегно',
      'коліно',
      'нога',
      'ступня',
      "п'ята",
    ],
  },
  {
    id: 'professions',
    titleUk: 'Професії',
    descriptionUk: 'Люди різних професій: хто що робить у місті, школі та лікарні.',
    labels: [
      'лікар',
      'медсестра',
      'вчитель',
      'кухар',
      'продавець',
      'перукар',
      'водій',
      'пожежник',
      'поліцейський',
      'листоноша',
      'пілот',
      'моряк',
      'космонавт',
      'фермер',
      'садівник',
      'пекар',
      'будівельник',
      'електрик',
      'художник',
      'музикант',
      'актор',
      'вчений',
      'фотограф',
      'бібліотекар',
    ],
  },
  {
    id: 'instruments',
    titleUk: 'Музичні інструменти',
    descriptionUk: 'Інструменти та речі для музичних занять і ранкового кола.',
    labels: [
      'скрипка',
      'флейта',
      'труба',
      'саксофон',
      'акордеон',
      'бубон',
      'маракас',
      'ксилофон',
      'арфа',
      'віолончель',
      'гітара',
      'барабан',
      'мікрофон',
      'ноти',
      'музика',
      'кларнет',
      'укулеле',
      'тромбон',
      'валторна',
      'банджо',
      'мандоліна',
      'блокфлейта',
      'кастаньєти',
      'бонго',
    ],
  },
  {
    id: 'fruit-veg',
    titleUk: 'Фрукти та овочі',
    descriptionUk: 'Фрукти, ягоди й овочі для вибору їжі, сортування та ігор у магазин.',
    labels: [
      'яблуко',
      'груша',
      'банан',
      'апельсин',
      'лимон',
      'виноград',
      'полуниця',
      'вишня',
      'малина',
      'кавун',
      'ананас',
      'ківі',
      'огірок',
      'помідор',
      'морква',
      'капуста',
      'картопля',
      'цибуля',
      'буряк',
      'кабачок',
      'баклажан',
      'броколі',
      'горох',
      'гарбуз',
    ],
  },
  {
    id: 'descriptors',
    titleUk: 'Ознаки і протилежності',
    descriptionUk:
      'Пари протилежностей — великий і маленький, холодний і теплий, чистий і брудний — для порівняння й опису.',
    labels: [
      'великий',
      'маленький',
      'високий',
      'низький',
      'довгий',
      'короткий',
      'широкий',
      'вузький',
      'гладкий',
      'шорсткий',
      'новий',
      'старий',
      'холодний',
      'теплий',
      'сильний',
      'слабкий',
      'чистий',
      'брудний',
      'мокрий',
      'сухий',
      'твердий',
      "м'який",
      'відкритий',
      'закритий',
    ],
  },
  {
    id: 'time-calendar',
    titleUk: 'Час і календар',
    descriptionUk:
      'Дні тижня, частини доби, вчора, сьогодні й завтра, годинник і календар для розкладу.',
    labels: [
      'ранок',
      'день',
      'вечір',
      'ніч',
      'вчора',
      'сьогодні',
      'завтра',
      'понеділок',
      'вівторок',
      'середа',
      'четвер',
      "п'ятниця",
      'субота',
      'неділя',
      'тиждень',
      'вихідні',
      'година',
      'хвилина',
      'опівдні',
      'рік',
      'рано',
      'пізно',
      'годинник',
      'календар',
    ],
  },
  {
    id: 'sport',
    titleUk: 'Спорт',
    descriptionUk:
      'Види спорту, спортивні дії та інвентар для фізкультури, ігор надворі й змагань.',
    labels: [
      'футбол',
      'баскетбол',
      'волейбол',
      'теніс',
      'хокей',
      'плавати',
      'гімнастика',
      'бадмінтон',
      'гандбол',
      'кататися на лижах',
      'кататися на ковзанах',
      'кататися на самокаті',
      'бігти',
      'стрибати',
      'йога',
      'танці',
      'команда',
      'змагання',
      'чемпіон',
      "м'яч",
      'футбольні ворота',
      'спортивний костюм',
      'секундомір',
      'естафета',
    ],
  },
  {
    id: 'toys',
    titleUk: 'Іграшки',
    descriptionUk: 'Улюблені іграшки та настільні ігри для вільної гри, вибору й заохочення.',
    labels: [
      'лялька',
      "м'яка іграшка",
      'машинка',
      'конструктор',
      'кубики',
      'пазл',
      "м'яч",
      'робот',
      'доміно',
      'шахи',
      'шашки',
      'лото',
      'пірамідка',
      'брязкальце',
      'дзиґа',
      'повітряна кулька',
      'повітряний змій',
      'мильні бульбашки',
      'паровозик',
      'калейдоскоп',
      'лабіринт',
      'карусель',
      'кубик рубіка',
      'гральний кубик',
    ],
  },
  {
    id: 'holidays-dates',
    titleUk: 'Свята: дати і традиції',
    descriptionUk:
      'Свята, дати й святкові дії: день батька, день святого Валентина, Івана Купала, весілля, карнавал, ярмарок і прикрашання ялинки.',
    labels: [
      'дути свічки',
      'весілля',
      'ярмарок',
      'день батька',
      'день святого валентина',
      'ялинкова кулька',
      'карамельна тростина',
      'прикрашати ялинку',
      'шукати крашанки',
      'івана купала',
      'гарбуз-ліхтар',
      'карнавал',
      'конфеті',
      'хлопавка',
      'корона',
      'відкривати подарунок',
      'пікнік',
      'святкування',
    ],
  },
  {
    id: 'professions-2',
    titleUk: 'Професії 2',
    descriptionUk: 'Ще професії та заняття: від хірурга й інженера до фокусника, пастуха й коваля.',
    labels: [
      'хірург',
      'інженер',
      'архітектор',
      'дизайнер',
      'перекладач',
      'письменник',
      'режисер',
      'фокусник',
      'акробат',
      'пастух',
      'лісник',
      'зварювальник',
      'шахтар',
      'капітан',
      'двірник',
      'таксист',
      'юрист',
      'археолог',
      'астроном',
      'гончар',
      'ведучий',
      'коваль',
      "кур'єр",
    ],
  },
  {
    id: 'city',
    titleUk: 'У місті',
    descriptionUk: 'Магазини, установи й споруди міста для прогулянок, екскурсій і рольових ігор.',
    labels: [
      'банк',
      'готель',
      'книгарня',
      'торговий центр',
      'кіоск',
      'бульвар',
      'хмарочос',
      'зоомагазин',
      'квітковий магазин',
      'кондитерська',
      "пам'ятник",
      'вежа',
      'палац',
      'університет',
      'платформа',
      'автовокзал',
      'суд',
      'лікарня',
      'аптека',
      'пошта',
      'кафе',
      'вокзал',
      'магазин',
      'ринок',
    ],
  },
  {
    id: 'emotions-2',
    titleUk: 'Почуття 2',
    descriptionUk:
      'Тонші відтінки почуттів і рис характеру: від образи та розчарування до спокою й зацікавленості.',
    labels: [
      'ображений',
      'розчарований',
      'пригнічений',
      'винний',
      'ревнивий',
      'нервовий',
      'розслаблений',
      'усміхнений',
      'зацікавлений',
      'насуплений',
      'приголомшений',
      'мрійливий',
      'виснажений',
      'захоплений',
      'ввічливий',
      'мудрий',
      'смуток',
      'настрій',
    ],
  },
  {
    id: 'food-2',
    titleUk: 'Кухня і їжа 2',
    descriptionUk: 'Випічка, страви, напої та продукти для вибору їжі, меню й рольових ігор.',
    labels: [
      'желе',
      'зефір',
      'спагетті',
      'пластівці',
      'пончик',
      'пряник',
      'батон',
      'тост',
      'морс',
      'сіль',
      'лаваш',
      'соус',
      'баранина',
      'борошно',
      'плов',
      'гранола',
      'кетчуп',
      'плавлений сир',
      'нут',
      'паштет',
    ],
  },
  {
    id: 'chores',
    titleUk: 'Домашні справи',
    descriptionUk:
      'Домашні справи та інструменти: прання, прасування, прибирання, шиття, дрібний ремонт, а також відро, пилосос і праска.',
    labels: [
      'прати',
      'прасувати',
      'мити тарілки',
      'пилососити',
      'мити підлогу',
      'витирати пил',
      'відчиняти вікно',
      'відчиняти двері',
      'шити',
      "в'язати",
      'вішати білизну',
      'міняти батарейку',
      'заряджати батарею',
      'вставляти вилку',
      'виймати вилку',
      'мити вікно',
      'мити машину',
      'забивати цвях',
      'пиляти',
      'свердлити',
      'провітрювати',
      'відро',
      'пилосос',
      'праска',
    ],
  },
  {
    id: 'favorite-activities',
    titleUk: 'Мої улюблені заняття',
    descriptionUk:
      'Улюблені заняття на вибір для жетонної дошки та заохочення після роботи: творчість, ігри надворі, настільні ігри, плавання.',
    labels: [
      'гратися',
      'мультфільм',
      'малювати',
      'ліпити',
      'співати',
      'танцювати',
      'дивитися кіно',
      'батут',
      'грати в піску',
      'слайм',
      'комікс',
      'оригамі',
      'лялькова вистава',
      'настільна гра',
      'грати в хованки',
      'плавати',
      'фотографувати',
    ],
  },
  {
    id: 'sensory-break',
    titleUk: 'Сенсорна перерва',
    descriptionUk:
      'Сенсорне приладдя, з якого дитина обирає, чим заспокоїтися чи розрядитися під час перерви.',
    labels: [
      'батут',
      'фітбол',
      'тунель',
      'слайм',
      'сенсорні трубочки',
      'сенсорний лоток',
      'сенсорний килимок',
      'сенсорна подушка',
      'сенсорний мішок',
      'сенсорна гойдалка',
      "масажний м'яч",
      'рідинний таймер',
      'оптоволоконна лампа',
      'світловий стіл',
      'басейн з кульками',
      'балансувальна дошка',
      'бульбашкова колонка',
      'вітряні дзвіночки',
      'сенсорний стіл',
      'тактильна панель',
      'сенсорні хустинки',
      'вітрячок',
    ],
  },
  {
    id: 'kitchen',
    titleUk: 'На кухні',
    descriptionUk: 'Кухонна техніка, посуд і приладдя для спільного куховарства та сервірування.',
    labels: [
      'плита',
      'холодильник',
      'мікрохвильова піч',
      'чайник',
      'тостер',
      'міксер',
      'каструля',
      'сковорода',
      'ніж',
      'ложка',
      'виделка',
      'тарілка',
      'глибока тарілка',
      'чашка',
      'склянка',
      'дошка для нарізання',
      'качалка',
      'тертка',
      'ополоник',
      'кухонні ваги',
      'мірна чашка',
      'прихватка',
      'серветка',
      'скатертина',
    ],
  },
  {
    id: 'cooking',
    titleUk: 'Готуємо разом',
    descriptionUk:
      'Кроки приготування їжі: нарізати, змішати, посмажити, спекти та накрити на стіл.',
    labels: [
      'мити руки',
      'чистити картоплю',
      'нарізати',
      'терти',
      'мішати',
      'збивати яйця',
      'розкачувати тісто',
      'місити',
      'посипати',
      'наливати',
      'смажити',
      'пекти',
      'кипіти',
      'солити',
      'мазати',
      'сервірувати стіл',
      'мити тарілки',
    ],
  },
  {
    id: 'cleaning-home',
    titleUk: 'Прибираємо вдома',
    descriptionUk: 'Що робити й чим користуватися, щоб у кімнаті був порядок.',
    labels: [
      'прибирати кімнату',
      'застилати ліжко',
      'скласти одяг',
      'вішати куртку',
      'прибирати сміття',
      'виносити сміття',
      'підмітати підлогу',
      'витирати стіл',
      'мити посуд',
      'віник',
      'совок',
      'швабра',
      'ганчірка',
      'гумові рукавички',
      'кошик для сміття',
      'кошик для білизни',
      'мийний засіб',
    ],
  },
  {
    id: 'bathroom',
    titleUk: 'Ванна кімната',
    descriptionUk: 'Предмети у ванній кімнаті та кроки купання: від умивальника до рушника.',
    labels: [
      'ванна кімната',
      'умивальник',
      'кран',
      'унітаз',
      'душова кабіна',
      'килимок для ванни',
      'прийняти ванну',
      'шапочка для душу',
      'іграшки для ванни',
      'шампунь',
      'мочалка',
      'намилювати руки',
      'гель',
      'зубна щітка',
      'зубна паста',
      'гребінець',
      'дзеркало',
      'помити голову',
      'мило',
      'рушник',
    ],
  },
  {
    id: 'school-supplies',
    titleUk: 'Шкільне приладдя',
    descriptionUk: 'Усе для парти й портфеля: зошити, олівці, фарби, клей та інше приладдя.',
    labels: [
      'рюкзак',
      'пенал',
      'зошит',
      'підручник',
      'книга',
      'блокнот',
      'олівець',
      'ручка',
      'гумка',
      'точилка',
      'лінійка',
      'фломастери',
      'кольорові олівці',
      'фарби',
      'пензлик',
      'папір',
      'ножиці',
      'клей',
      'пластилін',
      'калькулятор',
      'циркуль',
      'степлер',
      'скріпка',
      'крейда',
    ],
  },
  {
    id: 'shapes-patterns',
    titleUk: 'Форми й візерунки',
    descriptionUk:
      'Об’ємні форми, лінії, візерунки й додаткові відтінки для сортування та підбору.',
    labels: [
      'куб',
      'куля',
      'піраміда',
      'циліндр',
      'конус',
      'спіраль',
      "п'ятикутник",
      'шестикутник',
      'лінія',
      'дуга',
      'смугастий',
      'крапчастий',
      'квітчастий',
      'хвилястий',
      'клітинка',
      'блакитний',
      'золотий',
      'срібний',
      'бежевий',
      'світло-зелений',
    ],
  },
  {
    id: 'positions',
    titleUk: 'Де? Просторові слова',
    descriptionUk:
      'Положення в просторі: вгорі й внизу, над і під, ліворуч і праворуч, близько й далеко.',
    labels: [
      'вгорі',
      'внизу',
      'над',
      'під',
      'всередині',
      'зовні',
      'на',
      'у',
      'ліворуч',
      'праворуч',
      'попереду',
      'позаду',
      'далеко',
      'близько',
      'біля',
      'між',
      'навколо',
      'посередині',
      'навпроти',
    ],
  },
  {
    id: 'quantity',
    titleUk: 'Скільки? Кількість і порівняння',
    descriptionUk:
      'Кількість і порівняння: багато й мало, повний і порожній, однаковий і різний, половина, усі, а також прості дії з числами.',
    labels: [
      'багато',
      'мало',
      'повний',
      'порожній',
      'усі',
      'нічого',
      'деякі',
      'половина',
      'чверть',
      'подвійний',
      'менше',
      'скільки',
      'занадто',
      'віднімати',
      'ділити',
      'множити',
      'однаковий',
      'різний',
    ],
  },
  {
    id: 'soups-porridge',
    titleUk: 'Супи, каші й гарніри',
    descriptionUk: 'Перші страви, каші, крупи, макарони та гарніри для вибору обіду.',
    labels: [
      'суп',
      'бульйон',
      'овочевий суп',
      "м'ясний суп",
      'каша',
      'пластівці',
      'перлова крупа',
      'кукурудзяна крупа',
      'рис',
      'смажений рис',
      'кускус',
      'макарони',
      'локшина',
      'варена картопля',
      'печена картопля',
      'картопля фрі',
      'овочеве рагу',
    ],
  },
  {
    id: 'snacks',
    titleUk: 'Перекуси',
    descriptionUk: 'Легкі перекуси для ланчбокса й перерви: фрукти, йогурт, печиво та випічка.',
    labels: [
      'перекусити',
      'ланчбокс',
      'яблуко',
      'банан',
      'фрукти',
      'овочі',
      'родзинки',
      'йогурт',
      'сир',
      'канапка',
      'булочка',
      'круасан',
      'мафін',
      'печиво',
      'вівсяне печиво',
      'крекер',
      'хлібні палички',
      'вафля',
      'попкорн',
      'грінки',
      'гранола',
    ],
  },
  {
    id: 'drinks',
    titleUk: 'Напої',
    descriptionUk: 'Напої на вибір за столом і під час перерви: вода, соки, молоко, чай, какао.',
    labels: [
      'пити',
      'вода',
      'молоко',
      'сік',
      'яблучний сік',
      'апельсиновий сік',
      'томатний сік',
      'виноградний сік',
      'чай',
      'холодний чай',
      "м'ятний чай",
      'какао',
      'лимонад',
      'газована вода',
      'склянка',
      'чашка',
      'пляшка',
      'трубочка для пиття',
    ],
  },
  {
    id: 'doctors-health',
    titleUk: 'Лікарі й здоров’я',
    descriptionUk: 'Лікарі та спеціалісти, ліки й речі, які бачимо в лікарні, аптеці та на огляді.',
    labels: [
      'лікар',
      'медсестра',
      'педіатр',
      'терапевт',
      'стоматолог',
      'хірург',
      'офтальмолог',
      'невролог',
      'сімейний лікар',
      'фармацевт',
      'лікарня',
      'аптека',
      'швидка допомога',
      'пацієнт',
      'стетоскоп',
      'градусник',
      'укол',
      'пластир',
      'аптечка',
      'ліки',
      'краплі',
      'інгалятор',
      'рентген',
      'рецепт',
    ],
  },
  {
    id: 'family',
    titleUk: 'Родина',
    descriptionUk: 'Мама, тато, бабуся, дідусь, брати, сестри та інші близькі люди в родині.',
    labels: [
      "сім'я",
      'мама',
      'тато',
      'мама і тато',
      'бабуся',
      'дідусь',
      'брат',
      'сестра',
      'син',
      'донька',
      'онук',
      'онука',
      'тітка',
      'дядько',
      'близнюки',
      'немовля',
      'дитина',
    ],
  },
  {
    id: 'phrases',
    titleUk: 'Фрази для спілкування',
    descriptionUk: 'Готові фрази для прохань, згоди й незгоди, щоб розповісти про свої бажання.',
    labels: [
      'я хочу пити',
      'я хочу їсти',
      'я хочу спати',
      'я хочу гратися',
      'я хочу співати',
      'я хочу сісти',
      'я хочу іграшку',
      'я хочу додому',
      'я хочу до мами',
      'я хочу до тата',
      'мені потрібно в туалет',
      'я згоден',
      'мені не подобається',
      'я не хочу',
      'залиш мене',
      'обійми мене',
    ],
  },
  {
    id: 'body-feelings',
    titleUk: 'Що відчуває тіло',
    descriptionUk:
      'Відчуття тіла: спрага, голод, холод, свербіж, нудота. Допомагає показати, що з дитиною.',
    labels: [
      'хочу пити',
      'хочу їсти',
      'хочу спати',
      'холодно',
      'жарко',
      'паморочиться голова',
      'нудить',
      'свербить',
      'лоскотно',
      'поколювання',
      'судома',
      'пітніти',
      'кашляти',
      'нежить',
      'температура',
      'рана',
      'синець',
      'пухир',
    ],
  },
  {
    id: 'pe-moves',
    titleUk: 'Рухи на фізкультурі',
    descriptionUk: 'Вправи й рухи на фізкультурі: розминка, біг, стрибки, лазіння та гра з м’ячем.',
    labels: [
      'розігріватися',
      'робити зарядку',
      'розтягуватися',
      'крутити руками',
      'присідати',
      'віджиматися',
      'бігти наввипередки',
      'стрибати через перешкоду',
      'стрибати через скакалку',
      'біг у мішках',
      'ходити по колоді',
      'тримати рівновагу',
      'лазіння',
      "перекидатися м'ячем",
      "кидати м'яч у кошик",
      "бити по м'ячу",
      "вести м'яч",
    ],
  },
  {
    id: 'birthday',
    titleUk: 'День народження',
    descriptionUk: 'Усе для дня народження: торт, свічки, подарунки, гості та вітання.',
    labels: [
      'день народження',
      'запрошувати гостей',
      'вітаю',
      'святковий ковпак',
      'свято',
      'повітряна кулька',
      'святковий торт',
      'свічка',
      'задути свічки',
      'подарунок',
      'відкривати подарунок',
      'конфеті',
      'музика',
      'танцювати',
      'лимонад',
      'корона',
      'смачного',
    ],
  },
  {
    id: 'school-people',
    titleUk: 'Люди в школі',
    descriptionUk: 'Хто є в школі: вчителі, фахівці підтримки, працівники й однокласники.',
    labels: [
      'вчитель',
      'асистент',
      'директор',
      'логопед',
      'психолог',
      'ерготерапевт',
      'нейропсихолог',
      'реабілітолог',
      'вчитель музики',
      'медсестра',
      'бібліотекар',
      'кухар',
      'прибиральник',
      'водій автобуса',
      'однокласник',
      'друг',
      'школяр',
      'школярка',
      'хлопчик',
      'дівчинка',
    ],
  },
  {
    id: 'school-places',
    titleUk: 'Місця в школі',
    descriptionUk:
      'Куди ми ходимо у школі: від класу й їдальні до спортзалу, медпункту та куточка спокою.',
    labels: [
      'клас',
      'коридор',
      'роздягальня',
      'туалет',
      'їдальня',
      'буфет',
      'спортзал',
      'актова зала',
      'бібліотека',
      'куточок читання',
      'кабінет логопеда',
      'ресурсна кімната',
      'сенсорна кімната',
      'куточок спокою',
      'медпункт',
      'учительська',
      'майстерня',
      'ігровий майданчик',
      'сходи',
      'ліфт',
      'пандус',
      'вихід',
    ],
  },
];

/** The sets whose cards say their dictionary words: only these fit games and worksheets. */
export const WORD_CARD_SETS: readonly CardSetPreset[] = CARD_SETS_PRESETS.filter(
  (preset) => !preset.captions,
);

/** Resolves an exact Ukrainian label to its pinned picture, without loading the full dictionary. */
export function resolveVocabularyEntry(
  ukLabel: string,
  vocabulary: readonly VocabularyPin[] = VOCABULARY_PINS,
): VocabularyPin | undefined {
  if (vocabulary === VOCABULARY_PINS) {
    return findPin(ukLabel);
  }
  return vocabulary.find((entry) => entry.uk === ukLabel);
}

export function createCardItemFromEntry(
  entry: VocabularyPin,
  isCustom = false,
): CardSetItem | null {
  if (!entry.arasaacId) {
    return null;
  }
  return {
    id: `${entry.uk}:${entry.arasaacId}`,
    word: entry.uk,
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
  vocabulary: readonly VocabularyPin[] = VOCABULARY_PINS,
): CardSetItem[] {
  const cards: CardSetItem[] = [];
  for (const label of preset.labels) {
    const entry = resolveVocabularyEntry(label, vocabulary);
    if (!entry) {
      continue;
    }
    const item = createCardItemFromEntry(entry, false);
    if (item) {
      cards.push({
        ...item,
        label: preset.captions?.[label] ?? label,
        fitzgeraldGroup: preset.group ?? item.fitzgeraldGroup,
      });
    }
  }
  return cards;
}

/** What the cards of a set say, in their order. */
export function cardSetCaptions(preset: CardSetPreset): string[] {
  return preset.labels.map((label) => preset.captions?.[label] ?? label);
}

/** The set's title in the browser tab, search results and link previews. */
export function cardSetPageTitle(preset: CardSetPreset): string {
  return `Картки «${preset.titleUk}» для друку`;
}

export function findCardSetPreset(id: string | null | undefined): CardSetPreset | undefined {
  if (!id) {
    return undefined;
  }
  return CARD_SETS_PRESETS.find((preset) => preset.id === id);
}

export function searchVocabularyForCards(
  query: string,
  /** The full dictionary (aliases are searched too); load it with `VocabularyService`. */
  vocabulary: readonly VocabularyEntry[],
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

    // Same order as the symbol search: an exact label, then an exact alias (typing «грати» finds
    // «гратися» before any word that merely starts with «грати»), then prefixes, then substrings.
    let rank = Number.POSITIVE_INFINITY;
    if (ukNorm === normalized) {
      rank = 0;
    } else if (aliasesNorm.some((alias) => alias === normalized)) {
      rank = 1;
    } else if (ukNorm.startsWith(normalized)) {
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
