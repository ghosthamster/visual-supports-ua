import { describe, expect, it } from 'vitest';
import { LetterCase, SymbolRecord } from '../../core/models';
import {
  ActivityConfig,
  Kind,
  loadConfig,
  mergeConfig,
  picturesOf,
  pictureSource,
  STARTER,
  STORAGE_KEY,
  TYPES,
  WORK_SIGNS,
  vocabularyPicture,
  withPictures,
} from './activity-config';
import { resolvePresetCards, WORD_CARD_SETS } from '../card-sets/card-sets.data';
import { nextSequenceSeed } from './generator';
import { BUILTIN_SEQUENCES, isRightOrder } from './sequences';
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

  it('starts every kind with the one list that older versions kept for all of them', () => {
    const storage = window.sessionStorage;
    try {
      const { lists, ...old } = { ...defaults, kind: 'lotto', pictures: ['word:кіт', 'photo:1'] };
      void lists;
      storage.setItem(STORAGE_KEY, JSON.stringify(old));
      const config = loadConfig(storage);
      for (const { id } of TYPES) {
        // «Моя робота» is newer than the common list and starts with simple signs.
        const start = id === 'work' ? WORK_SIGNS[0].keys : ['word:кіт', 'photo:1'];
        expect(picturesOf(config, id)).toEqual(start);
      }
    } finally {
      storage.removeItem(STORAGE_KEY);
    }
  });

  it('keeps the pictures of each kind apart, and drops only a damaged list', () => {
    const storage = window.sessionStorage;
    try {
      const own = { ...defaults, kind: 'lotto' as const, options: defaults.options };
      const config = { ...own, lists: withPictures(own, []) };
      expect(picturesOf(config)).toEqual([]);
      expect(picturesOf(config, 'pairs')).toEqual(STARTER);
      expect(worksheets(config, symbols).pages).toHaveLength(0);
      expect(worksheets({ ...config, kind: 'pairs' }, symbols).pages).toHaveLength(1);

      const good = { kind: 'same', pictures: ['photo:1'] };
      const bad = [null, 5, 'pairs', { kind: 'other', pictures: [] }, { kind: 'pairs' }];
      const broken = [{ kind: 'lotto', pictures: [1] }, good, { ...good, pictures: [] }];
      storage.setItem(STORAGE_KEY, JSON.stringify({ ...config, lists: [...bad, ...broken] }));
      expect(loadConfig(storage)).toEqual({ ...config, lists: [good] });
      for (const lists of [null, {}, 'x', 7]) {
        storage.setItem(STORAGE_KEY, JSON.stringify({ ...config, lists }));
        expect(loadConfig(storage)).toEqual({ ...config, lists: [] });
      }
    } finally {
      storage.removeItem(STORAGE_KEY);
    }
  });

  it('offers an empty worksheet the pictures of the kind that was changed last', () => {
    const change = (config: ActivityConfig, kind: Kind, pictures: string[]): ActivityConfig => {
      const open = { ...config, kind };
      return { ...open, lists: withPictures(open, pictures) };
    };
    let config = change(defaults, 'pairs', ['word:кіт']);
    config = change(config, 'same', ['word:пес']);
    config = change(config, 'lotto', []);
    expect(pictureSource(config)).toBe('same');
    config = change(config, 'same', []);
    expect(pictureSource(config)).toBe('pairs');
    // Sorting by ready topics shows no list, so its pictures are not offered either.
    config = change(config, 'sort', ['word:пес']);
    config = { ...config, kind: 'lotto' };
    expect(pictureSource(config)).toBe('pairs');
    expect(pictureSource({ ...config, sorting: { ...config.sorting, source: 'custom' } })).toBe(
      'sort',
    );
    expect(pictureSource({ ...defaults, pictures: [] })).toBeUndefined();
  });

  it('keeps what another tab stored for another worksheet', () => {
    const base = { ...defaults, lists: [{ kind: 'same' as const, pictures: ['word:суп'] }] };
    const titled = (config: ActivityConfig, kind: Kind, title: string): ActivityConfig => ({
      ...config,
      options: { ...config.options, [kind]: { ...config.options[kind], title } },
    });
    const change = (kind: Kind, pictures: string[], title: string) => {
      const open = titled({ ...base, kind }, kind, title);
      return { ...open, lists: withPictures(open, pictures) };
    };
    const other = change('pairs', ['word:кіт'], 'Пари');
    const own = change('lotto', ['word:пес'], 'Лото групи');
    const merged = mergeConfig(other, base, own);
    expect(picturesOf(merged, 'pairs')).toEqual(['word:кіт']);
    expect(picturesOf(merged, 'lotto')).toEqual(['word:пес']);
    expect(picturesOf(merged, 'same')).toEqual(['word:суп']);
    expect(merged.options.pairs.title).toBe('Пари');
    expect(merged.options.lotto.title).toBe('Лото групи');
    expect(merged.kind).toBe('lotto');
    // Taking «Очистити» back can also remove a list: the kind has the common pictures again.
    expect(mergeConfig(merged, own, { ...own, lists: base.lists }).lists).toEqual([
      { kind: 'pairs', pictures: ['word:кіт'] },
      { kind: 'same', pictures: ['word:суп'] },
    ]);
    expect(mergeConfig(own, own, own)).toEqual(own);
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
    const config = {
      ...defaults,
      kind: 'sort' as const,
      sorting: { ...defaults.sorting, source: 'custom' as const },
    };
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

  it('keeps settings saved before colouring, tracing and sequencing existed', () => {
    const storage = window.sessionStorage;
    try {
      const { colouring, tracing, sequencing, ...old } = defaults;
      void colouring;
      void tracing;
      void sequencing;
      const options = { ...defaults.options } as Record<string, unknown>;
      delete options['colour'];
      delete options['trace'];
      delete options['sequence'];
      const saved = { ...old, kind: 'lotto', side: 3, options };
      storage.setItem(STORAGE_KEY, JSON.stringify(saved));
      expect(loadConfig(storage)).toEqual({ ...defaults, kind: 'lotto', side: 3 });
    } finally {
      storage.removeItem(STORAGE_KEY);
    }
  });

  it('migrates settings saved before sequencing existed while keeping colouring and tracing', () => {
    const storage = window.sessionStorage;
    try {
      const { sequencing, ...old } = defaults;
      void sequencing;
      const options = { ...defaults.options } as Record<string, unknown>;
      delete options['sequence'];
      const saved = {
        ...old,
        kind: 'trace',
        colouring: { perPage: 4, label: 'outline' },
        tracing: { ...defaults.tracing, text: 'їжак', rows: 6 },
        options,
      };
      storage.setItem(STORAGE_KEY, JSON.stringify(saved));
      expect(loadConfig(storage)).toEqual({
        ...defaults,
        kind: 'trace',
        colouring: { perPage: 4, label: 'outline' },
        tracing: { ...defaults.tracing, text: 'їжак', rows: 6 },
      });
    } finally {
      storage.removeItem(STORAGE_KEY);
    }
  });

  it('restores valid sequencing settings and falls back for corrupt ones', () => {
    const storage = window.sessionStorage;
    try {
      const config: ActivityConfig = {
        ...defaults,
        kind: 'sequence',
        sequencing: {
          source: 'custom',
          presetId: 'brush-teeth',
          customSteps: [
            { key: STARTER[0], label: 'перший крок' },
            { key: STARTER[1], label: 'другий крок' },
          ],
          cardNumbers: true,
          answerKey: true,
          size: 'medium',
        },
      };
      storage.setItem(STORAGE_KEY, JSON.stringify(config));
      expect(loadConfig(storage)).toEqual(config);

      for (const bad of [
        { ...config, sequencing: null },
        { ...config, sequencing: { ...config.sequencing, source: 'other' } },
        { ...config, sequencing: { ...config.sequencing, presetId: 'no-such-sequence' } },
        { ...config, sequencing: { ...config.sequencing, size: 'tiny' } },
        { ...config, sequencing: { ...config.sequencing, cardNumbers: 'yes' } },
        { ...config, sequencing: { ...config.sequencing, answerKey: 1 } },
        {
          ...config,
          sequencing: {
            ...config.sequencing,
            customSteps: Array.from({ length: 7 }, (_, i) => ({
              key: STARTER[0],
              label: String(i),
            })),
          },
        },
        {
          ...config,
          sequencing: {
            ...config.sequencing,
            customSteps: [{ key: '', label: 'крок' }],
          },
        },
        {
          ...config,
          sequencing: {
            ...config.sequencing,
            customSteps: [{ key: STARTER[0], label: 'а'.repeat(49) }],
          },
        },
      ]) {
        storage.setItem(STORAGE_KEY, JSON.stringify(bad));
        expect(loadConfig(storage)).toEqual(defaults);
      }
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
      // A line count that the select does not offer for the size moves to the closest one.
      for (const [rows, size, expected] of [
        [12, 'large', 8],
        [9, 'large', 8],
        [11, 'medium', 10],
        [4, 'large', 4],
      ] as const) {
        storage.setItem(
          STORAGE_KEY,
          JSON.stringify({ ...config, tracing: { ...config.tracing, rows, size } }),
        );
        expect(loadConfig(storage).tracing).toMatchObject({ rows: expected, size });
      }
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
  /** The lines with a model: the copy of a long word stands on a line of its own below it. */
  const rowsOf = (result: ReturnType<typeof worksheets>) =>
    result.pages.flatMap((page) =>
      page.kind === 'trace' ? page.rows.filter((row) => row.model) : [],
    );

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
    expect(worksheets(config({ text: 'щ'.repeat(24) }), symbols).hint).toContain('не вміщується');
  });

  it('reports entries that are too long instead of cutting them, and notes omitted words', () => {
    const long = 'в'.repeat(25);
    const tooLong = worksheets(config({ text: 'мама\n' + long }), symbols);
    expect(tooLong.pages).toHaveLength(0);
    expect(tooLong.hint).toContain(long);
    expect(tooLong.hint).toContain('24');
    const many = Array.from({ length: 15 }, (_, i) => 'а'.repeat(i + 1)).join('\n');
    const result = worksheets(config({ text: many, rows: 4 }), symbols);
    expect(rowsOf(result)).toHaveLength(12);
    expect(result.note).toContain('12');
    expect(result.note).toContain('3');
    expect(worksheets(config({ text: 'мама' }), symbols).note).toBeUndefined();
  });

  it('keeps the accents of decomposed input and of picture labels', () => {
    const typed = rowsOf(worksheets(config({ text: 'їжак\nйод'.normalize('NFD') }), symbols));
    expect(typed.map((row) => row.text)).toEqual(['їжак', 'йод']);
    const decomposed: SymbolRecord = {
      ...symbols.get(STARTER[0])!,
      id: 'arasaac:1',
      labelUk: "Й'ї".normalize('NFD'),
    };
    const records = new Map(symbols).set('arasaac:1', decomposed);
    const base = config({ source: 'pictures', letterCase: 'lower' });
    const listed = { ...base, pictures: ['arasaac:1'] };
    expect(rowsOf(worksheets(listed, records)).map((row) => row.text)).toEqual(['й’ї']);
  });

  it('wraps a long label of the list onto two lines', () => {
    const phrase: SymbolRecord = {
      ...symbols.get(STARTER[0])!,
      id: 'arasaac:2',
      labelUk: 'мені потрібна перерва',
    };
    const records = new Map(symbols).set('arasaac:2', phrase);
    const result = worksheets(
      { ...config({ source: 'pictures', letterCase: 'upper' }), pictures: ['arasaac:2'] },
      records,
    );
    expect(result.hint).toBeUndefined();
    expect(
      rowsOf(result)
        .map((row) => row.text)
        .join(' '),
    ).toBe('МЕНІ ПОТРІБНА ПЕРЕРВА');
    expect(rowsOf(result).filter((row) => row.picture)).toHaveLength(1);
  });
});

describe('tracing the labels of every card set that worksheets offer', () => {
  const defaults = loadConfig(null);
  const key = (label: string) => 'word:' + label;

  it.each(WORD_CARD_SETS.map((preset) => [preset.id, preset] as const))(
    '«%s» makes a sheet in pictures mode, in both letter cases, with and without pictures',
    (_id, preset) => {
      const labels = resolvePresetCards(preset).map((item) => item.label);
      expect(labels.length).toBeGreaterThan(0);
      const symbols = new Map(labels.map((label) => [key(label), vocabularyPicture(key(label))!]));
      const trace = (pictures: string[], letterCase: 'upper' | 'lower', picture: boolean) => ({
        ...defaults,
        kind: 'trace' as const,
        pictures,
        options: { ...defaults.options, trace: { ...defaults.options.trace, count: 12 } },
        tracing: { ...defaults.tracing, source: 'pictures' as const, letterCase, picture },
      });
      for (const letterCase of ['lower', 'upper'] as const) {
        for (const picture of [true, false]) {
          // The first twelve, as the worksheet takes them, and every label on its own.
          const groups = [labels.slice(0, 12), ...labels.map((label) => [label])];
          for (const group of groups) {
            const result = worksheets(trace(group.map(key), letterCase, picture), symbols);
            const where = `${preset.id}: ${group.join(', ')} (${letterCase}, picture ${picture})`;
            expect(result.hint, where).toBeUndefined();
            expect(result.pages.length, where).toBeGreaterThan(0);
          }
        }
      }
    },
  );
});

describe('sequencing worksheets', () => {
  const defaults = loadConfig(null);
  const symbols = new Map(STARTER.map((key) => [key, vocabularyPicture(key)!]));
  const config = (
    sequencing: Partial<ActivityConfig['sequencing']> = {},
    seed = 1,
  ): ActivityConfig => ({
    ...defaults,
    kind: 'sequence',
    options: { ...defaults.options, sequence: { ...defaults.options.sequence, seed } },
    sequencing: { ...defaults.sequencing, ...sequencing },
  });

  it('builds a shuffled sheet for every built-in sequence and never returns the identity order', () => {
    for (const seq of BUILTIN_SEQUENCES) {
      for (const seed of [1, 2, 7, 42]) {
        const result = worksheets(config({ presetId: seq.id }, seed), symbols);
        expect(result.hint, seq.id).toBeUndefined();
        expect(result.pages, seq.id).toHaveLength(1);
        const page = result.pages[0];
        expect(page.kind).toBe('sequence');
        if (page.kind === 'sequence') {
          expect(page.steps).toBe(seq.steps.length);
          expect(page.cards).toHaveLength(seq.steps.length);
          const steps = page.cards.map((card) => card.step);
          expect(steps).not.toEqual(seq.steps.map((_, i) => i + 1));
          expect([...steps].sort((a, b) => a - b)).toEqual(seq.steps.map((_, i) => i + 1));
        }
      }
    }
  });

  it('adds an ordered answer-key page when enabled', () => {
    const result = worksheets(
      config({ presetId: 'wash-hands', answerKey: true, cardNumbers: true, size: 'medium' }),
      symbols,
    );
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0]).toMatchObject({
      kind: 'sequence',
      steps: 4,
      cardNumbers: true,
      size: 'medium',
    });
    expect(result.pages[1]).toMatchObject({
      kind: 'sequence-key',
      size: 'medium',
    });
    if (result.pages[1].kind === 'sequence-key') {
      expect(result.pages[1].cards.map((c) => c.step)).toEqual([1, 2, 3, 4]);
      expect(result.pages[1].cards.map((c) => c.label)).toEqual([
        'відкрити кран',
        'намилити руки',
        'змити мило',
        'витерти руки',
      ]);
    }
  });

  it('never deals a right order and names the interchangeable steps in the answer key', () => {
    for (const { id, steps } of BUILTIN_SEQUENCES) {
      for (let seed = 0; seed < 60; seed++) {
        const [page] = worksheets(config({ presetId: id }, seed), symbols).pages;
        if (page.kind !== 'sequence') throw new Error(page.kind);
        const order = page.cards.map((card) => card.step - 1);
        expect(isRightOrder(steps, order), `${id}, seed ${seed}`).toBe(false);
      }
    }
    const notes = (sequencing: Partial<ActivityConfig['sequencing']>) => {
      const key = worksheets(config({ ...sequencing, answerKey: true }), symbols).pages[1];
      return key.kind === 'sequence-key' ? key.notes : undefined;
    };
    expect(notes({ presetId: 'pack-backpack' })).toEqual([
      'Кроки 2, 3 і 4 можна робити в будь-якому порядку.',
    ]);
    expect(notes({ presetId: 'wash-hands' })).toEqual([]);
    // A teacher's own order is strict, even when its steps come from a ready sequence.
    const customSteps = [
      { key: STARTER[0], label: 'взяти аркуш' },
      { key: STARTER[1], label: 'взяти фарби' },
    ];
    expect(notes({ source: 'custom', customSteps })).toEqual([]);
  });

  it('builds a custom sequence from teacher-picked steps and explains when fewer than two exist', () => {
    const empty = worksheets(config({ source: 'custom', customSteps: [] }), symbols);
    expect(empty.pages).toHaveLength(0);
    expect(empty.hint).toContain('2');

    const one = worksheets(
      config({ source: 'custom', customSteps: [{ key: STARTER[0], label: 'спочатку' }] }),
      symbols,
    );
    expect(one.pages).toHaveLength(0);
    expect(one.hint).toContain('2');

    const two = worksheets(
      config({
        source: 'custom',
        customSteps: [
          { key: STARTER[0], label: 'з’їсти яблуко' },
          { key: STARTER[1], label: 'погратися кубиками' },
        ],
        answerKey: true,
      }),
      symbols,
    );
    expect(two.pages).toHaveLength(2);
    if (two.pages[0].kind === 'sequence') {
      expect(two.pages[0].cards.map((c) => c.step)).toEqual([2, 1]);
    }
    if (two.pages[1].kind === 'sequence-key') {
      expect(two.pages[1].cards.map((c) => c.label)).toEqual([
        'з’їсти яблуко',
        'погратися кубиками',
      ]);
    }
  });
});

describe('connect worksheets', () => {
  const defaults = loadConfig(null);
  const symbols = new Map(STARTER.map((key) => [key, vocabularyPicture(key)!]));
  const config = (
    connect: Partial<ActivityConfig['connect']> = {},
    count = 5,
    seed = 1,
  ): ActivityConfig => ({
    ...defaults,
    kind: 'connect',
    options: { ...defaults.options, connect: { ...defaults.options.connect, count, seed } },
    connect: { ...defaults.connect, ...connect },
  });

  it('starts with sensible defaults and keeps settings saved before it existed', () => {
    expect(defaults.connect).toEqual({ letterCase: 'app', answerKey: false });
    expect(defaults.options.connect.count).toBe(5);
    const storage = window.sessionStorage;
    try {
      const { connect, ...old } = defaults;
      void connect;
      const options = { ...defaults.options } as Record<string, unknown>;
      delete options['connect'];
      storage.setItem(STORAGE_KEY, JSON.stringify({ ...old, kind: 'sort', options }));
      expect(loadConfig(storage)).toEqual({ ...defaults, kind: 'sort' });
    } finally {
      storage.removeItem(STORAGE_KEY);
    }
  });

  it('restores valid connect settings and falls back for corrupt ones', () => {
    const storage = window.sessionStorage;
    try {
      const saved: ActivityConfig = {
        ...config({ letterCase: 'upper', answerKey: true }, 4, 7),
      };
      storage.setItem(STORAGE_KEY, JSON.stringify(saved));
      expect(loadConfig(storage)).toEqual(saved);
      for (const bad of [
        { ...saved, connect: null },
        { ...saved, connect: { ...saved.connect, letterCase: 'title' } },
        { ...saved, connect: { ...saved.connect, answerKey: 'yes' } },
        { ...saved, connect: { letterCase: 'lower' } },
        {
          ...saved,
          options: { ...saved.options, connect: { ...saved.options.connect, count: 2 } },
        },
        {
          ...saved,
          options: { ...saved.options, connect: { ...saved.options.connect, count: 7 } },
        },
      ]) {
        storage.setItem(STORAGE_KEY, JSON.stringify(bad));
        expect(loadConfig(storage)).toEqual(defaults);
      }
    } finally {
      storage.removeItem(STORAGE_KEY);
    }
  });

  it('builds one sheet with 3–6 rows whose words are in another order', () => {
    for (let count = 3; count <= 6; count++) {
      for (const seed of [1, 2, 3, 99]) {
        const result = worksheets(config({}, count, seed), symbols);
        expect(result.hint).toBeUndefined();
        expect(result.pages).toHaveLength(1);
        const [page] = result.pages;
        expect(page.kind).toBe('connect');
        if (page.kind !== 'connect') continue;
        expect(page.key).toBe(false);
        expect(page.pictures.map((p) => p.id)).toEqual(
          STARTER.slice(0, count).map((key) => symbols.get(key)!.id),
        );
        const labels = page.pictures.map((p) => p.labelUk);
        expect(page.words).toHaveLength(count);
        expect([...page.words].sort()).toEqual([...labels].sort());
        expect(page.words).not.toEqual(labels);
        expect(page.answers.every((row, i) => page.words[row] === labels[i])).toBe(true);
      }
    }
  });

  it('replays the same sheet for the same seed and changes it for the next one', () => {
    const first = worksheets(config({}, 5, 3), symbols);
    expect(worksheets(config({}, 5, 3), symbols)).toEqual(first);
    expect(worksheets(config({}, 5, nextSequenceSeed(5, 3)), symbols)).not.toEqual(first);
  });

  it('adds an answer-key page with the same rows when enabled', () => {
    const { pages } = worksheets(config({ answerKey: true }), symbols);
    expect(pages).toHaveLength(2);
    const [sheet, key] = pages;
    expect(sheet).toMatchObject({ kind: 'connect', key: false });
    expect(key).toMatchObject({ kind: 'connect', key: true });
    if (sheet.kind === 'connect' && key.kind === 'connect') {
      expect(key.pictures).toEqual(sheet.pictures);
      expect(key.words).toEqual(sheet.words);
      expect(key.answers).toEqual(sheet.answers);
    }
  });

  it('writes the words in the chosen letter case, or in the app case', () => {
    const words = (choice: ActivityConfig['connect']['letterCase'], app?: LetterCase) => {
      const [page] = worksheets(config({ letterCase: choice }), symbols, app).pages;
      return page.kind === 'connect' ? page.words : [];
    };
    const labels = STARTER.slice(0, 5).map((key) => symbols.get(key)!.labelUk);
    expect(words('upper').sort()).toEqual(labels.map((l) => l.toLocaleUpperCase('uk-UA')).sort());
    expect(words('lower', 'upper').sort()).toEqual(
      labels.map((l) => l.toLocaleLowerCase('uk-UA')).sort(),
    );
    expect(words('app', 'upper').sort()).toEqual(
      labels.map((l) => l.toLocaleUpperCase('uk-UA')).sort(),
    );
  });

  it('uses the available pictures up to the saved count and skips missing records', () => {
    const available = new Map(symbols);
    available.delete(STARTER[1]);
    const pictures = STARTER.slice(0, 5);
    const [page] = worksheets({ ...config({}, 6), pictures }, available).pages;
    expect(page).toMatchObject({
      kind: 'connect',
      pictures: pictures.flatMap((key) => available.get(key) ?? []),
    });
  });

  it('rejects blank labels and labels that become identical in the printed case', () => {
    const records = new Map(symbols);
    records.set(STARTER[0], { ...records.get(STARTER[0])!, labelUk: '   ' });
    expect(worksheets(config(), records).pages).toHaveLength(0);
    records.set(STARTER[0], { ...records.get(STARTER[0])!, labelUk: 'Straße' });
    records.set(STARTER[1], { ...records.get(STARTER[1])!, labelUk: 'Strasse' });
    expect(worksheets(config({ letterCase: 'upper' }), records).pages).toHaveLength(0);
    expect(worksheets(config({ letterCase: 'app' }), records, 'upper').pages).toHaveLength(0);
  });

  it('asks for at least three pictures and for different labels', () => {
    const few = new Map(STARTER.slice(0, 2).map((key) => [key, symbols.get(key)!]));
    const result = worksheets({ ...config(), pictures: STARTER.slice(0, 2) }, few);
    expect(result.pages).toHaveLength(0);
    expect(result.hint).toContain('3');

    const same = new Map(symbols);
    same.set(STARTER[1], { ...same.get(STARTER[1])!, labelUk: 'ЯБЛУКО' });
    const ambiguous = worksheets(config({}, 3), same);
    expect(ambiguous.pages).toHaveLength(0);
    expect(ambiguous.hint).toContain('різними підписами');
  });
});
