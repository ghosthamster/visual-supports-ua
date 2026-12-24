import { grid, GRID_SIZES, newlyHidden, resizeCells, TalkBoard } from '../../core/talk-board';
import { VOCABULARY_UK } from '../../data/vocabulary-uk';
import { SentenceStrip } from './talk-show';
import { starter, TOPICS } from './topics';

describe('talk grids', () => {
  it('only warns for filled cells leaving view and keeps every position on repeated resizes', () => {
    expect(GRID_SIZES.map((size) => grid(size).count)).toEqual([4, 6, 9, 12, 16, 24]);
    const cells: TalkBoard['cells'] = Array(24).fill(null);
    cells[8] = { symbolId: 'p', label: 'пити', group: 'actions' };
    cells[23] = { symbolId: 'q', label: 'ще' };
    const board: TalkBoard = {
      id: 'a',
      title: 'А',
      size: '4×6',
      cells,
      sound: false,
      sentence: true,
      createdAt: 0,
      updatedAt: 0,
    };
    expect(newlyHidden(board, '2×2')).toBe(2);
    const smaller = { ...board, size: '2×3' as const, cells: resizeCells(board, '2×3') };
    expect(newlyHidden(smaller, '2×2')).toBe(1);
    expect(newlyHidden(smaller, '3×4')).toBe(0);
    const smallest = { ...board, size: '2×2' as const, cells: resizeCells(smaller, '2×2') };
    expect(resizeCells(smallest, '4×6')).toEqual(cells);
  });

  it('keeps every row and column through 3×4 → 3×3 → 3×4, including edits while shrunk', () => {
    const cells = Array.from({ length: 12 }, (_, i) => ({ symbolId: String(i), label: String(i) }));
    const board: TalkBoard = {
      id: 'a',
      title: 'А',
      size: '3×4',
      cells,
      sound: true,
      sentence: false,
      createdAt: 0,
      updatedAt: 0,
    };
    expect(newlyHidden(board, '3×3')).toBe(3);
    const smaller = { ...board, size: '3×3' as const, cells: resizeCells(board, '3×3') };
    expect(smaller.cells.slice(0, 9)).toEqual([0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => cells[i]));
    expect(resizeCells(smaller, '3×4')).toEqual(cells);
    smaller.cells[3] = null;
    expect(resizeCells(smaller, '3×4')).toEqual([...cells.slice(0, 4), null, ...cells.slice(5)]);
    const larger = resizeCells(smaller, '4×6');
    expect(larger[6]).toBeNull();
    expect(larger[9]).toEqual(cells[7]);
    expect(larger[15]).toEqual(cells[11]);
    expect(larger.filter(Boolean)).toHaveLength(11);
  });

  it('pins the core pronoun, verb and negation to their AAC pictures', () => {
    const { cells } = starter(TOPICS.find((topic) => topic.title === 'Базові слова')!);
    expect(Object.fromEntries(cells.map((cell) => [cell.label, cell.symbolId]))).toMatchObject({
      я: 'arasaac:6632',
      хочу: 'arasaac:5441',
      не: 'arasaac:5526',
    });
  });

  it('offers the new topics with distinct titles and appropriate colour groups', () => {
    const titles = TOPICS.map((topic) => topic.title);
    expect(TOPICS).toHaveLength(25);
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles).toEqual(
      expect.arrayContaining([
        'Ранок удома',
        'Прогулянка',
        'Магазин',
        'Лікар',
        'Свято',
        'Сенсорна перерва',
        'Перукарня',
        'Басейн',
        'Укриття',
        'Транспорт',
        'Ігри з друзями',
        'Малювання',
        'Музика',
        'Одяг',
        'Ванна',
        'Сон',
        'Кухня',
        'Бібліотека',
        'Подорож',
      ]),
    );
    const cells = TOPICS.flatMap((topic) => starter(topic).cells);
    expect(Object.fromEntries(cells.map((cell) => [cell.label, cell.group]))).toMatchObject({
      сирники: 'nouns',
      фітбол: 'nouns',
      стоматолог: 'people',
      купити: 'actions',
      'задути свічки': 'actions',
      'мені потрібна перерва': 'requests',
      'занадто голосно': 'emotions',
      'болить вухо': 'emotions',
    });
  });

  it.each(TOPICS)('uses pinned vocabulary for $title', (topic) => {
    const { pictures, cells } = starter(topic);
    expect(cells.length).toBeGreaterThanOrEqual(12);
    expect(cells.length).toBeLessThanOrEqual(24);
    expect(new Set(cells.map((cell) => cell.symbolId)).size).toBe(cells.length);
    expect(pictures[topic.preview]).toBeDefined();
    expect(cells.map((cell) => cell.label)).toEqual(topic.words);
    for (const [i, cell] of cells.entries()) {
      const label = cell.label === 'хочу' ? 'я хочу' : cell.label;
      const entry = VOCABULARY_UK.find((word) => word.uk === label);
      expect(entry?.arasaacId, label).toBeTypeOf('number');
      expect(cell.symbolId).toBe('arasaac:' + entry?.arasaacId);
      expect(pictures[i].id).toBe(cell.symbolId);
      expect(cell.group).toBeTruthy();
    }
  });
});

const cell = (label: string, recordingId?: string) => ({
  symbolId: 'arasaac:' + label,
  label,
  recordingId,
});

describe('sentence strip', () => {
  it('keeps repeated words in order, tracks selection, then clears both', () => {
    const strip = new SentenceStrip();
    strip.tap(1, cell('я хочу'), true);
    strip.tap(4, cell('ще'), true);
    strip.tap(4, cell('ще'), true);
    expect(strip.text()).toBe('я хочу ще ще');
    expect(strip.selected()).toBe(4);
    strip.removeLast();
    expect(strip.text()).toBe('я хочу ще');
    strip.removeLast();
    expect(strip.selected()).toBe(1);
    strip.removeLast();
    expect(strip.text()).toBe('');
    expect(strip.selected()).toBeNull();
    strip.restore();
    expect(strip.text()).toBe('я хочу');
    strip.clear();
    expect(strip.text()).toBe('');
    expect(strip.selected()).toBeNull();
  });

  it('keeps each word with its picture and recording', () => {
    const strip = new SentenceStrip();
    strip.tap(1, cell('я', 'rec-1'), true);
    strip.tap(4, cell('хочу'), true);
    expect(strip.words()).toEqual([
      { index: 1, label: 'я', symbolId: 'arasaac:я', recordingId: 'rec-1' },
      { index: 4, label: 'хочу', symbolId: 'arasaac:хочу', recordingId: undefined },
    ]);
  });

  it('only displays the last word without collection', () => {
    const strip = new SentenceStrip();
    strip.tap(1, cell('я'), false);
    strip.tap(4, cell('хочу'), false);
    expect(strip.text()).toBe('хочу');
  });
});
