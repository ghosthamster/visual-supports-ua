import { scheduleGrid, ScheduleRoom } from './schedule-fit';

const DAY = [
  'Прокидаємося',
  'Одягаємо синю куртку',
  'Чистимо зуби',
  'Снідаємо',
  'Взуваємо чоботи',
  'Йдемо до школи',
  'Привітаємося',
  'Сідаємо за парту',
  'Малюємо',
  'Повертаємося додому',
];
const phone: ScheduleRoom = { width: 330, height: 660, gap: 8, font: 34, rem: 16, meta: 44 };
const narrow: ScheduleRoom = { width: 244, height: 470, gap: 8, font: 26, rem: 16, meta: 44 };
const tablet: ScheduleRoom = { width: 930, height: 620, gap: 14, font: 31, rem: 16, meta: 44 };
const sideways: ScheduleRoom = { width: 790, height: 280, gap: 12, font: 22, rem: 16, meta: 44 };

const grid = (count: number, room: ScheduleRoom) =>
  scheduleGrid(DAY.slice(0, count), 'Nunito', room);

describe('scheduleGrid', () => {
  it('keeps one row when every word fits at a readable size', () => {
    expect(grid(3, tablet)).toBeNull();
    expect(scheduleGrid(['Їмо', 'Гра', 'Сон', 'Чай', 'Дім'], 'Nunito', tablet)).toBeNull();
  });

  it('splits a long day into rows of steps with a recognisable picture', () => {
    expect(grid(8, tablet)?.columns).toBe(4);
    for (const room of [phone, narrow, tablet, sideways]) {
      for (let count = 3; count <= 10; count++) {
        const result = grid(count, room);
        if (!result) continue;
        expect(result.columns).toBeGreaterThanOrEqual(2);
        expect(result.columns).toBeLessThan(count);
        expect(result.picture, `${count} steps, ${room.width}px`).toBeGreaterThanOrEqual(80);
      }
    }
  });

  it('has two columns on a phone, however long the words are', () => {
    expect(grid(8, phone)?.columns).toBe(2);
    expect(grid(8, narrow)?.columns).toBe(2);
    expect(scheduleGrid(Array(3).fill('Ы'.repeat(40)), 'Andika', narrow)?.columns).toBe(2);
  });

  it('works without labels', () => {
    expect(scheduleGrid(['', '', ''], 'Nunito', tablet)).toBeNull();
    expect(scheduleGrid(Array(10).fill(''), 'Nunito', phone)?.columns).toBeGreaterThanOrEqual(2);
  });
});
