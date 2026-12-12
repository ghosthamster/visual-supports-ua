import { describe, expect, it } from 'vitest';
import { loadConfig, STARTER, STORAGE_KEY, vocabularyPicture } from './activity-config';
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
});
