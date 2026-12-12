import type { BoardType } from '../../core/models';
import { resolveVocabularyEntry } from '../card-sets/card-sets.data';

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

/** Pinned ARASAAC id of a vocabulary word, or undefined when the word or its pin is missing. */
export function pinnedId(word: string): number | undefined {
  return resolveVocabularyEntry(word)?.arasaacId;
}

export function templateWords(template: BoardTemplate): string[] {
  return [
    ...template.steps.map((s) => s.word),
    ...(template.reward ? [template.reward.word] : []),
    ...template.preview,
  ];
}
