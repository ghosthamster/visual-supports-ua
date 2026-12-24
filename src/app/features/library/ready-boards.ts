import { DAY_NAMES } from '../../core/week';
import { BOARD_TEMPLATES } from './board-templates.gallery';
import type { BoardTemplate, TemplateStep } from './board-templates';
import { stepCountLabel } from './template-gallery';

// What a ready board's own page says. The build writes the same texts into the page's HTML
// (scripts/public-pages.mjs), so keep this file free of Angular.

export function findBoardTemplate(id: string | null | undefined): BoardTemplate | undefined {
  return BOARD_TEMPLATES.find((template) => template.id === id);
}

/** Boards that people look for under another name than the one on the tile. */
const PAGE_TITLES: Readonly<Record<string, string>> = {
  morning: 'Режим дня в картинках: ранкова рутина',
  evening: 'Режим дня в картинках: вечірня рутина',
  'wash-hands': 'Алгоритм миття рук у картинках',
  'brush-teeth': 'Алгоритм чищення зубів у картинках',
};

/** The title of a ready board's own page in the browser tab, search results and link previews. */
export function boardTemplatePageTitle(template: BoardTemplate): string {
  const own = PAGE_TITLES[template.id];
  if (own) return own;
  switch (template.type) {
    case 'schedule':
    case 'week':
      return `Візуальний розклад «${template.title}»`;
    case 'choice':
      if (!template.title.startsWith('Вибір')) return `Дошка вибору «${template.title}»`;
  }
  return `Дошка «${template.title}»`;
}

/** What kind of board it is, in a few words that a list of its cards can follow. */
export function boardTemplateKind(template: BoardTemplate): string {
  switch (template.type) {
    case 'schedule':
      return `Готовий візуальний розклад у картинках, ${stepCountLabel(template.steps.length)}`;
    case 'week':
      return `Готовий розклад на тиждень у картинках, ${template.dayCounts?.length} днів`;
    case 'firstThen':
      return 'Готова дошка «Спочатку → Потім» із двох картинок';
    case 'token': {
      const count = template.tokenCount ?? 5;
      return `Готова жетонна дошка на ${count} ${count === 3 ? 'жетони' : 'жетонів'}`;
    }
    case 'choice':
      return 'Готова дошка вибору з піктограмами';
  }
}

/** The kind and the cards in one line, as the start of the page's description. */
export function boardTemplateLine(template: BoardTemplate): { start: string; words: string[] } {
  const start = boardTemplateKind(template);
  const cards = boardTemplateCards(template).map((item) => item.label);
  switch (template.type) {
    case 'firstThen':
      return { start: `${start}: `, words: [`спочатку ${cards[0]}`, `потім ${cards[1]}`] };
    case 'token':
      return { start: `${start}, нагорода: `, words: cards.slice(1) };
    default:
      return { start: `${start}: `, words: cards };
  }
}

/** How to use a board of this kind. */
export function boardTemplateUse(template: BoardTemplate): string {
  switch (template.type) {
    case 'schedule':
      return 'Покажіть перший крок, зробіть його разом і позначте. Потім переходьте до наступного.';
    case 'week':
      return 'Щодня дивіться на розклад разом: що буде сьогодні, а що в інші дні.';
    case 'firstThen':
      return 'Покажіть першу картинку й назвіть справу кількома словами. Коли її зроблено, покажіть другу.';
    case 'token':
      return 'Дитина отримує жетон за зроблений крок. Коли всі жетони зібрано, настає час нагороди.';
    case 'choice':
      return 'Дитина показує на картинку або торкається її на екрані, щоб вибрати чи відповісти.';
  }
}

export interface ReadyBoardCard {
  /** The dictionary word whose picture is shown. */
  word: string;
  label: string;
  /** Its place on the board: a day, «Спочатку», «Нагорода». */
  place?: string;
}

const card = (step: TemplateStep, place?: string): ReadyBoardCard => ({
  word: step.word,
  label: step.label ?? step.word,
  ...(place ? { place } : {}),
});

/** The board's cards in order, each with its place on the board. */
export function boardTemplateCards(template: BoardTemplate): ReadyBoardCard[] {
  switch (template.type) {
    case 'firstThen':
      return template.steps.map((step, i) => card(step, i ? 'Потім' : 'Спочатку'));
    case 'week': {
      const days = (template.dayCounts ?? []).flatMap((count, day) =>
        Array.from({ length: count }, () => DAY_NAMES[day]),
      );
      return template.steps.map((step, i) => card(step, days[i]));
    }
    case 'token': {
      const count = template.tokenCount ?? 5;
      const label = `${count} ${count === 3 ? 'зірочки' : 'зірочок'}`;
      return [card({ word: 'зірка', label }, 'Жетони'), card(template.reward!, 'Нагорода')];
    }
    default:
      return template.steps.map((step) => card(step));
  }
}
