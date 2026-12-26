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
const text = { rem: 16, smallest: 16, sides: 30, ends: 44, meta: 44 };
const phone: ScheduleRoom = { width: 330, height: 660, gap: 8, font: 34, ...text };
const narrow: ScheduleRoom = { width: 244, height: 470, gap: 8, font: 26, ...text };
const tablet: ScheduleRoom = { width: 930, height: 620, gap: 14, font: 31, ...text };
const sideways: ScheduleRoom = { width: 790, height: 280, gap: 12, font: 22, ...text };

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

  it('splits earlier on a whiteboard, but never into more rows than the screen has room for', () => {
    const board = { ...text, rem: 18, smallest: 23, sides: 36, ends: 55, meta: 54 };
    const wide: ScheduleRoom = { ...board, width: 1350, height: 700, gap: 20, font: 37 };
    expect(scheduleGrid(['Їмо', 'Гра', 'Сон', 'Чай', 'Дім'], 'Nunito', wide)).toBeNull();
    const day = [...DAY.slice(1), 'Самообслуговування'];
    expect(scheduleGrid(day, 'Nunito', wide)?.columns).toBe(5);
    // In one row the words would be too small for the back of the room.
    expect(grid(6, wide)?.columns).toBeLessThan(6);
    expect(grid(6, { ...wide, smallest: 14, rem: 14 })).toBeNull();
  });

  it('counts in the headings of the steps', () => {
    const short = ['Їмо', 'Гра', 'Сон', 'Чай', 'Дім'];
    const headings = ['Спочатку', 'Самообслуговування', '', '', ''];
    expect(scheduleGrid(short, 'Nunito', tablet, headings)?.columns).toBeLessThan(5);
    expect(scheduleGrid(short, 'Nunito', tablet, ['', '', '', '', ''])).toBeNull();
    // A line over the label leaves less for the picture.
    const plain = scheduleGrid(DAY, 'Nunito', tablet)!;
    const headed = scheduleGrid(DAY, 'Nunito', tablet, ['Спочатку'])!;
    expect(headed.columns).toBe(plain.columns);
    expect(headed.picture).toBeLessThan(plain.picture);
  });

  it('has two columns on a phone, however long the words are', () => {
    expect(grid(8, phone)?.columns).toBe(2);
    expect(grid(8, narrow)?.columns).toBe(2);
  });

  it('has one column where two would break a word in the middle', () => {
    const capitals = DAY.map((label) => label.toUpperCase());
    expect(scheduleGrid(capitals, 'Nunito', phone)?.columns).toBe(2);
    const single = scheduleGrid(capitals, 'Nunito', narrow)!;
    expect(single.columns).toBe(1);
    // Two steps at a time stay on the screen, with pictures a child recognises.
    expect(2 * (single.picture + narrow.meta + 44)).toBeLessThan(narrow.height);
    expect(single.picture).toBeGreaterThanOrEqual(88);
    // The app's root size is 18 px.
    const real = { ...phone, width: 314, rem: 18, smallest: 18 };
    expect(scheduleGrid(['ФІЗКУЛЬТХВИЛИНКА', 'ГРА'], 'Nunito', real)?.columns).toBe(1);
  });

  it('counts the lines of a label the same whatever the rounding', () => {
    // The widest word fills its card exactly: a fraction of a pixel must not make it too wide.
    const picture = (width: number) => grid(10, { ...tablet, width })!.picture;
    for (let width = 700; width < 1200; width++) {
      const change = Math.abs(picture(width) - picture(width + 0.001));
      expect(change, `${width}px`).toBeLessThanOrEqual(1);
    }
  });

  it('works without labels', () => {
    expect(scheduleGrid(['', '', ''], 'Nunito', tablet)).toBeNull();
    expect(scheduleGrid(Array(10).fill(''), 'Nunito', phone)?.columns).toBeGreaterThanOrEqual(2);
  });
});

describe('scheduleGrid of words only', () => {
  it('needs less height than with pictures, and never cuts the words', () => {
    for (const room of [phone, narrow, sideways]) {
      const words = scheduleGrid(DAY, 'Nunito', room, [], true)!;
      expect(words.picture).toBeGreaterThanOrEqual(40);
      expect(words.columns).toBeGreaterThanOrEqual(1);
    }
    const inView = (wordsOnly: boolean) => {
      const { columns, picture } = scheduleGrid(DAY, 'Nunito', phone, [], wordsOnly)!;
      return Math.ceil(DAY.length / columns) * picture;
    };
    expect(inView(true)).toBeLessThan(inView(false));
  });
});
