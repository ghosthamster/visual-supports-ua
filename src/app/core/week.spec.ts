import type { Board } from './models';
import {
  copyDay,
  dayLabel,
  openingDay,
  parseDays,
  replaceDay,
  resizeWeek,
  todayIndex,
  weekColumns,
} from './week';

function week(): Board {
  return {
    type: 'week',
    id: 'week',
    title: 'Тиждень',
    createdAt: 1,
    updatedAt: 1,
    style: {
      fontFamily: 'Nunito',
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'asTyped',
      boardColor: '#ffffff',
      highContrast: false,
    },
    days: [
      { count: 1, note: 'Парк' },
      { count: 0 },
      { count: 2, note: 'Басейн' },
      { count: 1 },
      { count: 0 },
    ],
    items: ['А', 'Б', 'В', 'Г'].map((label) => ({ label, symbolId: label, done: true })),
  };
}

describe('weekly schedule', () => {
  afterEach(() => vi.useRealTimers());
  it('uses local midnight, including Sunday and the weekday-only fallback', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 13, 23, 59, 59));
    expect(todayIndex()).toBe(6);
    expect(openingDay(7)).toBe(6);
    expect(openingDay(5)).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(todayIndex()).toBe(0);
    vi.setSystemTime(new Date(2026, 11, 16, 0, 1));
    expect(openingDay(5)).toBe(2);
  });

  it('accepts exactly five or seven days, all with bounded notes and counts matching the list', () => {
    const full = Array.from({ length: 7 }, () => ({ count: 8, note: 'а'.repeat(60) }));
    expect(parseDays(full, 56)).toEqual(full);
    expect(parseDays(week().days, 4)).toEqual(week().days);
    expect(parseDays(full, 55)).toBeUndefined();
    expect(parseDays(full.slice(0, 6), 48)).toBeUndefined();
    for (const day of [
      null,
      { count: 9 },
      { count: -1 },
      { count: 1.5 },
      { count: '8' },
      { count: 8, note: 12 },
      { count: 8, note: 'а'.repeat(61) },
    ]) {
      expect(parseDays([day, ...full.slice(1)], 56)).toBeUndefined();
    }
    expect(parseDays([{ count: 8, private: 'data' }, ...full.slice(1)], 56)?.[0]).toEqual({
      count: 8,
    });
  });

  it('copies both ways, preserves destination notes, clears progress and shares no copied items', () => {
    const before = week();
    const next = copyDay(before, 2, [0, 2, 4]);
    const columns = weekColumns(next);
    expect(columns.map((day) => day.items.map((card) => card.label).join(''))).toEqual([
      'БВ',
      '',
      'БВ',
      'Г',
      'БВ',
    ]);
    expect(columns[0].note).toBe('Парк');
    expect(columns[2].note).toBe('Басейн');
    expect(next.items.map((i) => i.done)).toEqual([false, false, true, true, true, false, false]);
    expect(next.items[0]).not.toBe(next.items[5]);
    expect(before).toEqual(week());
  });

  it('edits one run, bounds it to eight cards and removes weekend items with their days', () => {
    const before = week();
    const cards = Array.from({ length: 8 }, () => ({ symbolId: null, done: false }));
    const full = replaceDay(before, 1, cards);
    expect(weekColumns(full)[2].items[0].label).toBe('Б');
    expect(replaceDay(before, 1, [...cards, cards[0]])).toBe(before);
    expect(replaceDay(full, 1, [])).toEqual(before);
    const sunday = replaceDay(resizeWeek(before, 7), 6, cards);
    expect(resizeWeek(sunday, 5)).toEqual(before);
    expect([0, 1, 3, 8].map((n) => dayLabel(0, n))).toEqual([
      'Понеділок, 0 карток',
      'Понеділок, 1 картка',
      'Понеділок, 3 картки',
      'Понеділок, 8 карток',
    ]);
  });
});
