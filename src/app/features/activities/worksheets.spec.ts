import { describe, expect, it } from 'vitest';
import { LetterCase, SymbolRecord } from '../../core/models';
import {
  ActivityConfig,
  loadConfig,
  STARTER,
  STORAGE_KEY,
  vocabularyPicture,
} from './activity-config';
import { worksheets } from './worksheets';

describe('worksheet settings and page composition', () => {
  const defaults = loadConfig(null);
  const symbols = new Map(STARTER.map((key) => [key, vocabularyPicture(key)!]));

  it('starts with distinct pinned pictures for a ready-to-print worksheet', () => {
    expect(new Set([...symbols.values()].map((record) => record.id)).size).toBe(8);
    expect(worksheets(defaults, symbols).pages).toHaveLength(1);
  });

  it('restores stored settings and falls back safely for broken or incomplete drafts', () => {
    const storage = window.sessionStorage;
    try {
      const config = { ...defaults, kind: 'sort', columns: 3, pictures: ['photo:1'] };
      storage.setItem(STORAGE_KEY, JSON.stringify(config));
      expect(loadConfig(storage)).toEqual(config);
      for (const bad of [
        '{',
        '{}',
        JSON.stringify({ ...config, choices: 9 }),
        JSON.stringify({ ...config, categories: [] }),
      ]) {
        storage.setItem(STORAGE_KEY, bad);
        expect(loadConfig(storage)).toEqual(defaults);
      }
    } finally {
      storage.removeItem(STORAGE_KEY);
    }
  });

  it('reports insufficient pictures instead of generating a partial board', () => {
    const result = worksheets({ ...defaults, kind: 'lotto', side: 3 }, symbols);
    expect(result.pages).toHaveLength(0);
    expect(result.hint).toContain('9');
  });

  it('rejects ambiguous word matches even when the pictures are distinct', () => {
    const records = new Map(symbols);
    records.set(STARTER[1], { ...records.get(STARTER[1])!, labelUk: 'ЯБЛУКО' });
    expect(worksheets({ ...defaults, words: true }, records).pages).toHaveLength(0);
    expect(worksheets(defaults, records).pages).toHaveLength(1);
  });

  it('requires distinct nonempty category names and includes only active headers', () => {
    const config = { ...defaults, kind: 'sort' as const };
    const categories = [
      { name: 'Їжа', image: STARTER[0] },
      { name: 'Іграшки', image: null },
      { name: '', image: null },
    ];
    const [page] = worksheets({ ...config, categories }, symbols).pages;
    expect(page).toMatchObject({
      kind: 'sort',
      categories: [{ name: 'Їжа', image: symbols.get(STARTER[0]) }, { name: 'Іграшки' }],
    });
    expect(worksheets({ ...config, categories, columns: 3 }, symbols).pages).toHaveLength(0);
    categories[1].name = ' їжа ';
    expect(worksheets({ ...config, categories }, symbols).pages).toHaveLength(0);
  });

  it('keeps settings saved before colouring and tracing existed', () => {
    const storage = window.sessionStorage;
    try {
      const { colouring, tracing, ...old } = defaults;
      void colouring;
      void tracing;
      const options = { ...defaults.options } as Record<string, unknown>;
      delete options['colour'];
      delete options['trace'];
      const saved = { ...old, kind: 'lotto', side: 3, options };
      storage.setItem(STORAGE_KEY, JSON.stringify(saved));
      expect(loadConfig(storage)).toEqual({ ...defaults, kind: 'lotto', side: 3 });
    } finally {
      storage.removeItem(STORAGE_KEY);
    }
  });

  it('restores the colouring and tracing settings, and rejects broken ones', () => {
    const storage = window.sessionStorage;
    try {
      const config = {
        ...defaults,
        kind: 'trace' as const,
        colouring: { perPage: 4 as const, label: 'outline' as const },
        tracing: { ...defaults.tracing, text: 'їжак', rows: 8, size: 'medium' as const },
      };
      storage.setItem(STORAGE_KEY, JSON.stringify(config));
      expect(loadConfig(storage)).toEqual(config);
      for (const bad of [
        { ...config, colouring: { perPage: 3, label: 'plain' } },
        { ...config, colouring: { perPage: 1, label: 'big' } },
        { ...config, tracing: { ...config.tracing, copies: 5 } },
        { ...config, tracing: { ...config.tracing, rows: 2 } },
        { ...config, tracing: { ...config.tracing, size: 'huge' } },
        { ...config, tracing: { ...config.tracing, text: 'а'.repeat(401) } },
        { ...config, tracing: null },
      ]) {
        storage.setItem(STORAGE_KEY, JSON.stringify(bad));
        expect(loadConfig(storage)).toEqual(defaults);
      }
    } finally {
      storage.removeItem(STORAGE_KEY);
    }
  });
});

describe('colouring pages', () => {
  const defaults = loadConfig(null);
  const symbols = new Map(STARTER.map((key) => [key, vocabularyPicture(key)!]));
  const config = (changes: Partial<ActivityConfig> = {}): ActivityConfig => ({
    ...defaults,
    kind: 'colour',
    ...changes,
  });
  const withCount = (count: number, colouring = defaults.colouring): ActivityConfig =>
    config({
      colouring,
      options: { ...defaults.options, colour: { ...defaults.options.colour, count } },
    });

  it.each([
    [1, 5, 5],
    [2, 5, 3],
    [4, 5, 2],
    [4, 8, 2],
  ] as const)('puts %i per sheet: %i pictures take %i sheets', (perPage, count, sheets) => {
    const { pages } = worksheets(withCount(count, { perPage, label: 'plain' }), symbols);
    expect(pages).toHaveLength(sheets);
    expect(pages.every((page) => page.kind === 'colour')).toBe(true);
    expect(pages.flatMap((page) => (page.kind === 'colour' ? page.cards : []))).toHaveLength(count);
  });

  it('leaves photos out and says so', () => {
    const photo: SymbolRecord = {
      id: 'photo:1',
      source: 'photo',
      sourceId: '',
      labelUk: 'Моя мама',
      keywords: [],
      attribution: '',
    };
    const records = new Map(symbols).set('photo:1', photo);
    const mixed = config({ pictures: ['photo:1', STARTER[0], STARTER[1]] });
    const result = worksheets({ ...mixed, options: withCount(6).options }, records);
    const cards = result.pages.flatMap((page) => (page.kind === 'colour' ? page.cards : []));
    expect(cards.map((card) => card.labelUk)).toEqual(['яблуко', 'кубики']);
    expect(result.note).toContain('Фото');
    expect(worksheets(withCount(6), symbols).note).toBeUndefined();
    const onlyPhotos = worksheets(config({ pictures: ['photo:1'] }), records);
    expect(onlyPhotos.pages).toHaveLength(0);
    expect(onlyPhotos.hint).toContain('ARASAAC');
  });
});

describe('tracing worksheets', () => {
  const defaults = loadConfig(null);
  const symbols = new Map(STARTER.map((key) => [key, vocabularyPicture(key)!]));
  const config = (tracing: Partial<ActivityConfig['tracing']> = {}): ActivityConfig => ({
    ...defaults,
    kind: 'trace',
    tracing: { ...defaults.tracing, ...tracing },
  });
  const rowsOf = (result: ReturnType<typeof worksheets>) =>
    result.pages.flatMap((page) => (page.kind === 'trace' ? page.rows : []));

  it('makes a sheet from the typed words', () => {
    const result = worksheets(config({ text: 'мама\nтато', picture: false }), symbols);
    expect(result.pages).toHaveLength(1);
    expect(rowsOf(result).map((row) => row.text)).toEqual(['мама', 'тато']);
    expect(rowsOf(result).every((row) => row.picture === undefined)).toBe(true);
  });

  it('brings along the picture whose label the word matches', () => {
    const rows = rowsOf(worksheets(config({ text: 'Яблуко, мама' }), symbols));
    expect(rows.map((row) => row.picture?.labelUk)).toEqual(['яблуко', undefined]);
    expect(rowsOf(worksheets(config({ text: 'яблуко', picture: false }), symbols))[0].picture).toBe(
      undefined,
    );
  });

  it('writes the labels of the chosen pictures, as many as the count says', () => {
    const base = config({ source: 'pictures', letterCase: 'upper', picture: true });
    const chosen = {
      ...base,
      options: { ...base.options, trace: { ...base.options.trace, count: 3 } },
    };
    const rows = rowsOf(worksheets(chosen, symbols));
    expect(rows.map((row) => row.text)).toEqual(['ЯБЛУКО', 'КУБИКИ', 'БАНАН']);
    expect(rows.every((row) => row.picture)).toBe(true);
  });

  it('follows the app letter case unless the worksheet chooses its own', () => {
    const text = (letterCase: 'app' | 'upper' | 'lower', app: LetterCase) =>
      rowsOf(worksheets(config({ text: 'Їжак', letterCase }), symbols, app))[0].text;
    expect(text('app', 'upper')).toBe('ЇЖАК');
    expect(text('app', 'lower')).toBe('їжак');
    expect(text('app', 'asTyped')).toBe('Їжак');
    expect(text('lower', 'upper')).toBe('їжак');
    expect(text('upper', 'lower')).toBe('ЇЖАК');
  });

  it('paginates by rows per sheet', () => {
    const words = 'а, б, в, г, д, е, є, ж, з, и'.replace(/, /g, '\n');
    expect(worksheets(config({ text: words, rows: 4 }), symbols).pages).toHaveLength(3);
    expect(
      worksheets(config({ text: words, rows: 10, size: 'medium' }), symbols).pages,
    ).toHaveLength(1);
  });

  it('explains what is missing instead of printing an empty sheet', () => {
    expect(worksheets(config({ text: '?! abc' }), symbols).hint).toContain('слово');
    expect(worksheets(config({ text: 'перекваліфікаційнийцентр' }), symbols).hint).toContain(
      'задовге',
    );
  });
});
