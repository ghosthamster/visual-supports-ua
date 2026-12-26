import type { BoardType } from '../../core/models';

/** A pictogram step: `word` is a VOCABULARY_UK label; `label` renames it on this board only. */
export interface TemplateStep {
  word: string;
  label?: string;
}

export type TemplateGroupId =
  | 'hygiene'
  | 'clothes'
  | 'school'
  | 'home'
  | 'outside'
  | 'choice'
  | 'firstThen'
  | 'tokens'
  | 'week';

export interface TemplateGroup {
  id: TemplateGroupId;
  title: string;
}

/** The gallery sections, in display order. */
export const TEMPLATE_GROUPS: readonly TemplateGroup[] = [
  { id: 'hygiene', title: 'Гігієна крок за кроком' },
  { id: 'clothes', title: 'Одягання' },
  { id: 'school', title: 'Школа' },
  { id: 'week', title: 'На тиждень' },
  { id: 'home', title: 'Дім' },
  { id: 'outside', title: 'Поза домом' },
  { id: 'choice', title: 'Дошки вибору' },
  { id: 'firstThen', title: 'Спочатку — потім' },
  { id: 'tokens', title: 'Жетони' },
];

export interface BoardTemplate {
  id: string;
  title: string;
  type: BoardType;
  group: TemplateGroupId;
  steps: readonly TemplateStep[];
  dayCounts?: readonly number[];
  /** token boards: the reward picture. */
  reward?: TemplateStep;
  /** token boards: number of token slots; absent means the default of 5. */
  tokenCount?: 3 | 5 | 10;
  /** choice boards: the line above the pictures; absent keeps the default «Я хочу…». */
  header?: string;
  /**
   * Words shown as 2–4 pictures on the tile. Absent means a spread of the steps, see
   * {@link templatePreview}. Templates on the library home must set it, because their pictures
   * come from the pinned {@link PREVIEW_PICTOGRAM_IDS} rather than the dictionary.
   */
  preview?: readonly string[];
  /** Other words a teacher may search by; they are shown nowhere. */
  keywords?: readonly string[];
}

export const step = (word: string, label?: string): TemplateStep =>
  label ? { word, label } : { word };

/** `'кран|відкрити кран'` is the word «кран» renamed on the board; a bare word keeps its name. */
export const steps = (...specs: string[]): TemplateStep[] =>
  specs.map((spec) => {
    const [word, label] = spec.split('|');
    return step(word, label);
  });

export const FEATURED_TEMPLATES: readonly BoardTemplate[] = [
  {
    id: 'morning',
    group: 'home',
    title: 'Ранкова рутина',
    type: 'schedule',
    steps: [
      'прокинутися',
      'туалет',
      'мити руки',
      'одягнутися',
      'сніданок',
      'чистити зуби',
      'йти до школи',
    ].map((w) => step(w)),
    preview: ['прокинутися', 'мити руки', 'сніданок', 'йти до школи'],
    keywords: ['ранок', 'снідати'],
  },
  {
    id: 'lesson-break',
    group: 'firstThen',
    title: 'Спочатку — потім: урок → перерва',
    type: 'firstThen',
    steps: [step('урок'), step('шкільна перерва', 'перерва')],
    preview: ['урок', 'шкільна перерва'],
  },
  {
    id: 'tokens',
    group: 'tokens',
    title: 'Жетони: 5 зірочок',
    type: 'token',
    steps: [],
    reward: step('гратися'),
    preview: ['урок', 'зірка', 'зірка', 'гратися'],
  },
  {
    id: 'snack',
    group: 'choice',
    title: 'Вибір: перекус',
    type: 'choice',
    steps: ['яблуко', 'банан', 'печиво', 'вода'].map((w) => step(w)),
    preview: ['яблуко', 'банан', 'печиво', 'вода'],
  },
  {
    id: 'shelter',
    group: 'school',
    title: 'Укриття під час тривоги',
    type: 'schedule',
    steps: [
      step('повітряна тривога'),
      step('навушники', 'взяти навушники'),
      step('тримати за руку'),
      step('коридор'),
      step('укриття'),
      step('чекати'),
    ],
    preview: ['повітряна тривога', 'навушники', 'укриття', 'чекати'],
    keywords: ['сирена', 'бомбосховище', 'обстріл', 'вибухи'],
  },
  {
    id: 'after-school',
    group: 'home',
    title: 'Після школи',
    type: 'schedule',
    steps: [
      step('додому'),
      step('обід'),
      step('кімната відпочинку', 'відпочинок'),
      step('гратися'),
    ],
    preview: ['додому', 'обід', 'кімната відпочинку', 'гратися'],
  },
];

/**
 * How many ready boards the gallery holds, for the home page link. The data lives in
 * board-templates.gallery.ts, which only the gallery loads; board-templates.spec.ts keeps the
 * two in step.
 */
export const TEMPLATE_COUNT = 63;

export const BOARD_TYPE_BADGE: Record<BoardType, string> = {
  firstThen: 'Спочатку / Потім',
  schedule: 'Розклад',
  week: 'Тиждень',
  token: 'Жетони',
  choice: 'Вибір',
};

/**
 * Pinned ARASAAC ids of the words shown on the library tiles. They are copied from
 * VOCABULARY_UK so the home page does not have to download the whole dictionary just to
 * draw six previews; board-templates.spec.ts keeps both lists in step.
 */
export const PREVIEW_PICTOGRAM_IDS: Readonly<Record<string, number>> = {
  прокинутися: 31857,
  'мити руки': 8975,
  сніданок: 4626,
  'йти до школи': 38917,
  урок: 40029,
  'шкільна перерва': 27339,
  зірка: 4644,
  гратися: 23392,
  яблуко: 2462,
  банан: 2530,
  печиво: 2402,
  вода: 2248,
  'повітряна тривога': 6891,
  навушники: 36357,
  укриття: 27482,
  чекати: 39062,
  додому: 29714,
  обід: 4611,
  'кімната відпочинку': 38377,
};

export function templateWords(template: BoardTemplate): string[] {
  return [
    ...template.steps.map((s) => s.word),
    ...(template.reward ? [template.reward.word] : []),
    ...templatePreview(template),
  ];
}

/** Words for the 2–4 pictures on a tile: the template's own list, or a spread over its steps. */
export function templatePreview(template: BoardTemplate): readonly string[] {
  if (template.preview) return template.preview;
  const words = template.steps.map((s) => s.word);
  if (words.length <= 4) return words;
  const last = words.length - 1;
  return [0, 1, 2, 3].map((i) => words[Math.round((i * last) / 3)]);
}
