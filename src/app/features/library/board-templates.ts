import type { BoardType } from '../../core/models';

/** A pictogram step: `word` is a VOCABULARY_UK label; `label` renames it on this board only. */
export interface TemplateStep {
  word: string;
  label?: string;
}

export interface BoardTemplate {
  id: string;
  title: string;
  type: BoardType;
  steps: readonly TemplateStep[];
  /** token boards: the reward picture. */
  reward?: TemplateStep;
  /** Words shown as 3–4 pictures on the library tile. */
  preview: readonly string[];
}

const step = (word: string, label?: string): TemplateStep => (label ? { word, label } : { word });

export const BOARD_TEMPLATES: readonly BoardTemplate[] = [
  {
    id: 'morning',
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
  },
  {
    id: 'lesson-break',
    title: 'Спочатку — потім: урок → перерва',
    type: 'firstThen',
    steps: [step('урок'), step('перерва')],
    preview: ['урок', 'перерва'],
  },
  {
    id: 'tokens',
    title: 'Жетони: 5 зірочок',
    type: 'token',
    steps: [],
    reward: step('гратися'),
    preview: ['урок', 'зірка', 'зірка', 'гратися'],
  },
  {
    id: 'snack',
    title: 'Вибір: перекус',
    type: 'choice',
    steps: ['яблуко', 'банан', 'печиво', 'вода'].map((w) => step(w)),
    preview: ['яблуко', 'банан', 'печиво', 'вода'],
  },
  {
    id: 'shelter',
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
  },
  {
    id: 'after-school',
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

export const BOARD_TYPE_BADGE: Record<BoardType, string> = {
  firstThen: 'Спочатку / Потім',
  schedule: 'Розклад',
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
  перерва: 36109,
  зірка: 4644,
  гратися: 23392,
  яблуко: 2462,
  банан: 2530,
  печиво: 2402,
  вода: 2248,
  'повітряна тривога': 6891,
  навушники: 36357,
  укриття: 37549,
  чекати: 39062,
  додому: 29714,
  обід: 4611,
  'кімната відпочинку': 38377,
};

export function templateWords(template: BoardTemplate): string[] {
  return [
    ...template.steps.map((s) => s.word),
    ...(template.reward ? [template.reward.word] : []),
    ...template.preview,
  ];
}
