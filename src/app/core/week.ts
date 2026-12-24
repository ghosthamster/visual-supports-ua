import type { Board, BoardItem, WeekDay } from './models';
import { MIN_SCHEDULE_CARDS, usualPlan } from './plan-change';

export const DAY_NAMES = [
  'Понеділок',
  'Вівторок',
  'Середа',
  'Четвер',
  'П’ятниця',
  'Субота',
  'Неділя',
];
export const SHORT_DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
export const MAX_DAY_CARDS = 8;
export const MAX_WEEK_CARDS = 7 * MAX_DAY_CARDS;
export const MAX_DAY_NOTE = 60;

export function todayIndex(): number {
  return (new Date().getDay() + 6) % 7;
}

/** The day a board of `length` days opens on when `today` is the local weekday (0 = Monday). */
export function openingDayFor(today: number, length: number): number {
  return today < length ? today : 0;
}

/** A weekday-only board starts on Monday at the weekend. */
export function openingDay(length: number): number {
  return openingDayFor(todayIndex(), length);
}

export function dayLabel(index: number, count: number): string {
  const noun = count === 1 ? 'картка' : count >= 2 && count <= 4 ? 'картки' : 'карток';
  return `${DAY_NAMES[index]}, ${count} ${noun}`;
}

/** Validate the whole partition and keep only known fields from a file or link. */
export function parseDays(value: unknown, total: number): WeekDay[] | undefined {
  if (!Array.isArray(value) || (value.length !== 5 && value.length !== 7)) return;
  const days: WeekDay[] = [];
  for (const day of value) {
    if (!day || typeof day !== 'object') return;
    const { count, note } = day;
    if (!Number.isInteger(count) || count < 0 || count > MAX_DAY_CARDS) return;
    if (note !== undefined && (typeof note !== 'string' || note.length > MAX_DAY_NOTE)) return;
    days.push(note === undefined ? { count } : { count, note });
    total -= count;
  }
  return total === 0 ? days : undefined;
}

export function weekColumns(board: Pick<Board, 'days' | 'items'>) {
  let offset = 0;
  return (board.days ?? []).map(({ count, note }, index) => {
    const start = offset;
    offset += count;
    return { index, start, note, items: board.items.slice(start, offset) };
  });
}

export function replaceDay(board: Board, index: number, cards: BoardItem[]): Board {
  const column = weekColumns(board)[index];
  if (!column || cards.length > MAX_DAY_CARDS) return board;
  const items = [...board.items];
  items.splice(column.start, column.items.length, ...cards);
  return {
    ...board,
    items,
    days: board.days!.map((day, i) => (i === index ? { ...day, count: cards.length } : day)),
  };
}

/** Copy cards only. Notes belong to the destination; progress starts afresh and the plan is the usual one. */
export function copyDay(board: Board, source: number, targets: readonly number[]): Board {
  const day = weekColumns(board)[source]?.items;
  if (!day) return board;
  const cards = usualPlan(day);
  return targets.reduce(
    (next, index) =>
      index === source
        ? next
        : replaceDay(
            next,
            index,
            cards.map((card) => ({ ...card, done: false })),
          ),
    board,
  );
}

export function resizeWeek(board: Board, length: 5 | 7): Board {
  const days = Array.from({ length }, (_, i) => board.days?.[i] ?? { count: 0 });
  return {
    ...board,
    days,
    items: board.items.slice(
      0,
      days.reduce((sum, day) => sum + day.count, 0),
    ),
  };
}

/** The board without its changes of plan: they are for one day and one child. */
export function usualBoard(board: Board): Board {
  if (board.type === 'schedule') {
    return { ...board, items: usualPlan(board.items, MIN_SCHEDULE_CARDS) };
  }
  return weekColumns(board).reduce(
    (next, { index, items }) => replaceDay(next, index, usualPlan(items)),
    board,
  );
}

export function resetProgress(board: Board, day?: number): BoardItem[] {
  if (day === undefined) return board.items.map((item) => ({ ...item, done: false }));
  const column = weekColumns(board)[day];
  if (!column) return board.items;
  const end = column.start + column.items.length;
  return board.items.map((item, i) =>
    i >= column.start && i < end ? { ...item, done: false } : item,
  );
}
