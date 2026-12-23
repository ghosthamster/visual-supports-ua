import { describe, expect, it } from 'vitest';
import { CARD_SETS_PRESETS, resolvePresetCards } from '../card-sets/card-sets.data';
import { GAME_TOPICS } from '../games/game-topics';
import {
  ActivityConfig,
  loadConfig,
  STARTER,
  STORAGE_KEY,
  vocabularyPicture,
} from './activity-config';
import { misfits, topicSorting } from './sorting';
import { worksheets } from './worksheets';

const none = new Set<string>();
const defaults = loadConfig(null);
const pictures = (words: string[]) => words.map((word) => vocabularyPicture('word:' + word)!);
const topicIds = GAME_TOPICS.map(({ id }) => id);
const topicNamed = (name: string) => GAME_TOPICS.find((topic) => topic.name === name)!;

function load(stored: unknown): ActivityConfig {
  const storage = window.sessionStorage;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(stored));
    return loadConfig(storage);
  } finally {
    storage.removeItem(STORAGE_KEY);
  }
}

describe('sorting by ready topics', () => {
  it('gives every card exactly one column, evenly, for any topics', () => {
    for (let i = 0; i < topicIds.length; i++) {
      for (const size of [2, 3]) {
        const ids = Array.from({ length: size }, (_, k) => topicIds[(i + k) % topicIds.length]);
        for (let count = size; count <= 8; count++) {
          const { categories, cards } = topicSorting(ids, count, i + count, none);
          expect(cards).toHaveLength(count);
          const words = (list: { labelUk: string }[]) => new Set(list.map((p) => p.labelUk));
          expect(words([...cards, ...categories.map(({ image }) => image!)]).size).toBe(
            count + size,
          );
          const perColumn = categories.map(({ name, image }) => {
            const { labels } = topicNamed(name);
            expect(labels).toContain(image!.labelUk);
            return cards.filter((card) => labels.includes(card.labelUk)).length;
          });
          expect(perColumn.reduce((a, b) => a + b)).toBe(count);
          expect(Math.max(...perColumn) - Math.min(...perColumn)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('replays by seed, changes with it, and leaves out swapped pictures', () => {
    const ids = ['topic:mammals', 'topic:toys'];
    const first = topicSorting(ids, 6, 1, none);
    expect(topicSorting(ids, 6, 1, none)).toEqual(first);
    expect(topicSorting(ids, 6, 2, none)).not.toEqual(first);
    const gone = new Set([first.cards[0].id, first.categories[0].image!.id]);
    const next = topicSorting(ids, 6, 1, gone);
    const shown = [...next.cards, ...next.categories.map(({ image }) => image!)];
    expect(shown.some(({ id }) => gone.has(id))).toBe(false);
    const all = pictures([...topicNamed('Іграшки').labels]).map(({ id }) => id);
    // With every toy swapped out, the topic starts over instead of leaving no worksheet.
    expect(topicSorting(ids, 6, 1, new Set(all)).cards).toHaveLength(6);
  });

  it('does not depend on the pictures chosen for other worksheets', () => {
    const result = worksheets({ ...defaults, kind: 'sort', pictures: [] }, new Map());
    expect(result.pages).toMatchObject([
      { kind: 'sort', categories: [{ name: 'Фрукти' }, { name: 'Іграшки' }] },
    ]);
  });
});

describe('sorting by own categories', () => {
  const custom = (names: string[], keys: string[]): [ActivityConfig, Map<string, never>] => [
    {
      ...defaults,
      kind: 'sort',
      sorting: { ...defaults.sorting, source: 'custom' },
      categories: [...names, '', ''].slice(0, 3).map((name) => ({ name, image: null })),
      pictures: keys,
    },
    new Map(keys.map((key) => [key, vocabularyPicture(key)!])) as unknown as Map<string, never>,
  ];

  it('does not print animals under food and toys, and names them', () => {
    const set = CARD_SETS_PRESETS.find(({ id }) => id === 'animals')!;
    const keys = resolvePresetCards(set).map(({ label }) => 'word:' + label);
    const { pages, hint } = worksheets(...custom(['Їжа', 'Іграшки'], keys));
    expect(pages).toEqual([]);
    expect(hint).toContain('не підходять до жодної категорії: ');
    for (const key of keys.slice(0, 6)) expect(hint).toContain(key.slice(5));
    expect(worksheets(...custom(['Тварини', 'Іграшки'], keys)).pages).toHaveLength(1);
    expect(worksheets(...custom(['Їжа', 'Іграшки'], STARTER)).pages).toHaveLength(1);
  });

  it('trusts column names and photos it does not know', () => {
    const cards = pictures(['кіт', 'яблуко']);
    expect(misfits(cards, ['Їжа', 'Іграшки'])).toEqual([cards[0]]);
    expect(misfits(cards, ['Їжа', 'М’яке'])).toEqual([]);
    expect(misfits(cards, [' їжа ', 'ТВАРИНИ'])).toEqual([]);
    const photo = { ...cards[0], source: 'photo' as const, sourceId: 'x' };
    expect(misfits([photo], ['Їжа', 'Іграшки'])).toEqual([]);
  });

  it('lets drums, bicycles and scooters be toys', () => {
    const toys = pictures(['барабан', 'велосипед', 'самокат', 'ракета']);
    expect(misfits(toys, ['Їжа', 'Іграшки'])).toEqual([]);
  });

  it('accepts each topic under its own name', () => {
    for (const { name, labels } of GAME_TOPICS) {
      expect(misfits(pictures([...labels]), [name]), name).toEqual([]);
    }
  });
});

describe('stored sorting settings', () => {
  const { sorting, ...old } = defaults;

  it('opens older settings: own columns or photos stay, untouched columns become topics', () => {
    expect(load({ ...old, kind: 'sort' }).sorting).toEqual(sorting);
    const categories = [{ name: 'Напої', image: null }, ...defaults.categories.slice(1)];
    expect(load({ ...old, categories })).toMatchObject({
      categories,
      sorting: { source: 'custom' },
    });
    expect(load({ ...old, pictures: ['arasaac:5'] }).sorting.source).toBe('custom');
  });

  it('keeps three different known topics', () => {
    const topics = ['topic:birds', 'topic:gone', 'topic:birds'];
    expect(load({ ...old, sorting: { source: 'topics', topics } }).sorting.topics).toEqual([
      'topic:birds',
      'topic:fruit',
      'topic:toys',
    ]);
    const chosen = { source: 'custom', topics: ['topic:toys', 'topic:body', 'topic:birds'] };
    expect(load({ ...old, sorting: chosen }).sorting).toEqual(chosen);
    expect(load({ ...old, sorting: 5 }).sorting).toEqual(sorting);
  });
});
