import type { StoryPage } from '../../core/models';
import {
  addStoryPage,
  formatStoryText,
  MAX_STORY_PAGE_TEXT_LENGTH,
  MAX_STORY_PAGES,
  moveStoryPage,
  pageCountLabel,
  paginateStory,
  removeStoryPage,
  setPageSymbol,
  setPageText,
} from './story-pages';

describe('story-pages helpers', () => {
  const sample: StoryPage[] = [
    { symbolIds: ['a'], text: 'Перша' },
    { symbolIds: ['b', 'c'], text: 'Друга' },
    { symbolIds: [], text: 'Третя' },
  ];

  it('adds pages at the end or after an index and respects the max limit', () => {
    const appended = addStoryPage(sample);
    expect(appended).toHaveLength(4);
    expect(appended[3]).toEqual({ symbolIds: [], text: '' });

    const inserted = addStoryPage(sample, 0);
    expect(inserted.map((p) => p.text)).toEqual(['Перша', '', 'Друга', 'Третя']);

    const full = Array.from({ length: MAX_STORY_PAGES }, (_, i) => ({
      symbolIds: [],
      text: `${i}`,
    }));
    expect(addStoryPage(full)).toHaveLength(MAX_STORY_PAGES);
  });

  it('removes a page but keeps at least one page', () => {
    expect(removeStoryPage(sample, 1).map((p) => p.text)).toEqual(['Перша', 'Третя']);
    const single: StoryPage[] = [{ symbolIds: ['a'], text: 'Єдина' }];
    expect(removeStoryPage(single, 0)).toEqual(single);
  });

  it('reorders pages safely without mutating the input array', () => {
    const up = moveStoryPage(sample, 2, -1);
    expect(up.map((p) => p.text)).toEqual(['Перша', 'Третя', 'Друга']);
    expect(sample.map((p) => p.text)).toEqual(['Перша', 'Друга', 'Третя']);

    const down = moveStoryPage(sample, 0, 1);
    expect(down.map((p) => p.text)).toEqual(['Друга', 'Перша', 'Третя']);

    expect(moveStoryPage(sample, 0, -1).map((p) => p.text)).toEqual(['Перша', 'Друга', 'Третя']);
    expect(moveStoryPage(sample, 2, 1).map((p) => p.text)).toEqual(['Перша', 'Друга', 'Третя']);
  });

  it('sets, replaces, and clears 1–2 symbols per page', () => {
    const addedSecond = setPageSymbol(sample, 0, 1, 'x');
    expect(addedSecond[0].symbolIds).toEqual(['a', 'x']);

    const replacedFirst = setPageSymbol(addedSecond, 0, 0, 'z');
    expect(replacedFirst[0].symbolIds).toEqual(['z', 'x']);

    const clearedFirst = setPageSymbol(replacedFirst, 0, 0, null);
    expect(clearedFirst[0].symbolIds).toEqual(['x']);

    const clearedEmpty = setPageSymbol(sample, 2, 0, 'first');
    expect(clearedEmpty[2].symbolIds).toEqual(['first']);
  });

  it('updates page text, enforces the max text length, and formats letter case in Ukrainian', () => {
    expect(setPageText(sample, 1, 'Новий текст')[1].text).toBe('Новий текст');
    const longText = 'а'.repeat(MAX_STORY_PAGE_TEXT_LENGTH + 50);
    expect(setPageText(sample, 1, longText)[1].text).toHaveLength(MAX_STORY_PAGE_TEXT_LENGTH);
    expect(formatStoryText('Я мию руки', 'upper')).toBe('Я МИЮ РУКИ');
    expect(formatStoryText('Я мию Руки', 'lower')).toBe('я мию руки');
    expect(formatStoryText('Я мию руки', 'asTyped')).toBe('Я мию руки');
  });

  it('paginates story pages into 1, 2, or 4 pages per A4 sheet', () => {
    const five = Array.from({ length: 5 }, (_, i) => ({ symbolIds: [], text: `Стор ${i + 1}` }));
    expect(paginateStory(five, 1)).toHaveLength(5);
    expect(paginateStory(five, 2).map((s) => s.cells.map((c) => c.pageNumber))).toEqual([
      [1, 2],
      [3, 4],
      [5],
    ]);
    expect(paginateStory(five, 4).map((s) => s.cells.map((c) => c.pageNumber))).toEqual([
      [1, 2, 3, 4],
      [5],
    ]);
  });

  it('formats Ukrainian plural labels for page counts', () => {
    expect(pageCountLabel(1)).toBe('1 сторінка');
    expect(pageCountLabel(2)).toBe('2 сторінки');
    expect(pageCountLabel(4)).toBe('4 сторінки');
    expect(pageCountLabel(5)).toBe('5 сторінок');
    expect(pageCountLabel(11)).toBe('11 сторінок');
    expect(pageCountLabel(21)).toBe('21 сторінка');
  });
});
