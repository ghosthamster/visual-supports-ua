import { describe, expect, it } from 'vitest';
import {
  cleanWorksheet,
  clearWorksheetSymbol,
  swapWorksheetPicture,
  worksheetPlaces,
  worksheetSymbolIds,
} from '../../core/worksheet';
import {
  type ActivityConfig,
  configOf,
  contentOf,
  loadConfig,
  picturesOf,
  STORAGE_KEY,
  vocabularyPicture,
  WORK_SIGNS,
  type WorkConfig,
} from './activity-config';
import { workCell, worksheets } from './worksheets';

const signs = new Map(
  WORK_SIGNS.flatMap(({ keys }) => keys).map((key) => [key, vocabularyPicture(key)!]),
);

function config(work: Partial<WorkConfig> = {}, count = 3, set = 0): ActivityConfig {
  const base = loadConfig(null);
  return {
    ...base,
    kind: 'work',
    work: { ...base.work, ...work },
    options: { ...base.options, work: { ...base.options.work, count } },
    lists: [{ kind: 'work', pictures: WORK_SIGNS[set].keys }],
  };
}

describe('«Моя робота»', () => {
  it('has a picture for every ready sign, all different', () => {
    for (const { keys } of WORK_SIGNS) {
      expect(new Set(keys.map((key) => signs.get(key)?.id)).size).toBe(5);
    }
  });

  it('prints a strip with its cards and a sheet of the same signs for the trays', () => {
    const { pages } = worksheets(config(), signs);
    expect(pages.map(({ kind }) => kind)).toEqual(['work', 'work-labels']);
    const [strip, labels] = pages;
    if (strip.kind !== 'work' || labels.kind !== 'work-labels') throw new Error();
    expect(strip.cards.map(({ labelUk }) => labelUk)).toEqual(['коло', 'квадрат', 'трикутник']);
    expect(labels.cards).toEqual(strip.cards);
    expect(strip.then.labelUk).toBe('перерва');
    expect(strip.numbered).toBe(true);
  });

  it('puts no numbers on the places when the signs are numbers', () => {
    expect(worksheets(config({}, 3, 1), signs).pages[0]).toMatchObject({ numbered: false });
    for (const labelUk of ['Один', '1', 'П’ять']) {
      const own = new Map(signs).set('word:коло', { ...signs.get('word:коло')!, labelUk });
      expect(worksheets(config(), own).pages[0]).toMatchObject({ numbered: false });
    }
  });

  it('asks for «Потім», and for one that is not a sign too', () => {
    expect(worksheets(config({ then: null }), signs)).toMatchObject({
      pages: [],
      hint: expect.stringContaining('Виберіть малюнок «Потім»'),
    });
    expect(worksheets(config({ then: 'word:коло' }), signs)).toMatchObject({
      pages: [],
      hint: expect.stringContaining('такий самий'),
    });
  });

  it('fits two to five cards on the sheet, each large enough to hold', () => {
    for (const direction of ['down', 'across'] as const) {
      for (const count of [2, 3, 4, 5]) {
        const cell = workCell(count, direction);
        expect(cell).toBeGreaterThanOrEqual(25);
        expect(cell).toBeLessThanOrEqual(36);
      }
    }
  });

  it('gives settings stored before it its defaults, and refuses damaged ones', () => {
    const storage = window.sessionStorage;
    try {
      const { work, ...old } = { ...loadConfig(null), columns: 3 };
      storage.setItem(STORAGE_KEY, JSON.stringify(old));
      expect(loadConfig(storage)).toMatchObject({ work, columns: 3 });
      expect(picturesOf(loadConfig(storage), 'work')).toEqual(WORK_SIGNS[0].keys);
      storage.setItem(STORAGE_KEY, JSON.stringify({ ...old, work: { then: 5 } }));
      expect(loadConfig(storage)).toEqual(loadConfig(null));
    } finally {
      storage.removeItem(STORAGE_KEY);
    }
  });

  it('is saved whole, and «Потім» counts as a use of a picture', () => {
    const content = contentOf(config({ then: 'photo:1', direction: 'across' }));
    const stored = { ...content, id: 'w', createdAt: 1, updatedAt: 1 };
    const sheet = cleanWorksheet({
      ...stored,
      settings: { ...stored.settings, work: { ...stored.settings.work, extra: 1 } },
    })!;
    expect(sheet).toEqual(stored);
    expect(configOf(sheet).work).toEqual({ then: 'photo:1', direction: 'across' });
    expect(worksheetSymbolIds(sheet)).toEqual(['photo:1']);
    expect(worksheetPlaces(sheet, 'photo:1')).toBe(1);
    const swapped = swapWorksheetPicture(sheet, { from: 'photo:1', to: 'photo:2', word: 'гра' });
    expect(swapped.settings.work?.then).toBe('photo:2');
    expect(clearWorksheetSymbol(sheet, 'photo:1', 5).settings.work?.then).toBeNull();
    expect(
      cleanWorksheet({ ...stored, settings: { ...stored.settings, work: undefined } }),
    ).toBeUndefined();
  });
});
