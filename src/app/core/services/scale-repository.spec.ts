import { TestBed } from '@angular/core/testing';
import { firstValueFrom, from } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDb } from '../db';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../models';
import { defaultScaleLevels, resizeScaleLevels, validScale } from '../scale';
import { ScaleRepository } from './scale-repository';
import { setupTestDb } from './test-db';

describe('ScaleRepository', () => {
  let db: AppDb;
  let repo: ScaleRepository;

  beforeEach(() => {
    db = setupTestDb();
    repo = TestBed.inject(ScaleRepository);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete();
  });

  it('duplicates a scale as a valid new one, also with the longest title', async () => {
    const { id } = await repo.create({ title: 'ш'.repeat(60) });
    const copy = await repo.duplicate(id);
    expect(validScale(copy)).toBe(true);
    expect(copy.id).not.toBe(id);
    expect(copy.title).toHaveLength(60);
    expect(copy.title.endsWith(' (копія)')).toBe(true);
    expect(await repo.get(copy.id)).toEqual(copy);
  });

  it('creates a default 5-level vertical scale, retrieves it, and updates with optimistic concurrency', async () => {
    const created = await repo.create();
    expect(created.title).toBe('Нова шкала');
    expect(created.levelCount).toBe(5);
    expect(created.levels).toHaveLength(5);
    expect(created.orientation).toBe('vertical');
    expect(created.sound).toBe(true);
    expect(validScale(created)).toBe(true);

    const fetched = await repo.get(created.id);
    expect(fetched).toEqual(created);

    const saved = await repo.save({
      ...created,
      title: '  Мій голос  ',
      orientation: 'horizontal',
      levels: created.levels.map((level) =>
        level.number === 1
          ? {
              ...level,
              label: '  Тихо  ',
              description: '  Говорю дуже тихо  ',
              strategy: '  Слухаю уважно  ',
            }
          : level,
      ),
    });

    expect(saved.title).toBe('Мій голос');
    expect(saved.orientation).toBe('horizontal');
    expect(saved.levels[0]).toMatchObject({
      number: 1,
      label: 'Тихо',
      description: 'Говорю дуже тихо',
      strategy: 'Слухаю уважно',
    });
    expect(saved.updatedAt).toBeGreaterThan(created.updatedAt);

    // Rejects stale revision.
    await expect(repo.save({ ...created, title: 'Застаріла версія' })).rejects.toThrow(
      'вже змінено або видалено',
    );
  });

  it('seeds starter symbols without overwriting existing local renames or favourites', async () => {
    const existing: SymbolRecord = {
      id: 'arasaac:5936',
      source: 'arasaac',
      sourceId: '5936',
      labelUk: 'моя тиша',
      keywords: ['тихо'],
      favourite: true,
      attribution: ARASAAC_ATTRIBUTION,
    };
    const fresh: SymbolRecord = {
      id: 'arasaac:9693',
      source: 'arasaac',
      sourceId: '9693',
      labelUk: 'говорити',
      keywords: ['говорити'],
      attribution: ARASAAC_ATTRIBUTION,
    };
    await db.symbols.add(existing);

    const levels = defaultScaleLevels(3).map((level, i) => ({
      ...level,
      symbolId: i === 0 ? existing.id : i === 1 ? fresh.id : null,
    }));
    const scale = await repo.create({
      title: 'Голос',
      levelCount: 3,
      levels,
      pictures: [
        { ...existing, labelUk: 'тихо', favourite: false },
        fresh,
        fresh, // duplicate should be deduplicated
      ],
    });

    const kept = await db.symbols.get(existing.id);
    expect(kept?.labelUk).toBe('моя тиша');
    expect(kept?.favourite).toBe(true);
    expect(await db.symbols.get(fresh.id)).toEqual(fresh);

    const pics = await repo.pictures(scale);
    expect([...pics.keys()].sort()).toEqual(['arasaac:5936', 'arasaac:9693']);
  });

  it('rejects invalid titles and empty level labels on create and save', async () => {
    await expect(repo.create({ title: '   ' })).rejects.toThrow('Перевірте назву');
    const created = await repo.create({ title: 'Тест', levelCount: 3 });
    await expect(
      repo.save({
        ...created,
        levels: created.levels.map((l) => (l.number === 2 ? { ...l, label: '  ' } : l)),
      }),
    ).rejects.toThrow('Перевірте назву');
  });

  it('lists scales in reverse updatedAt order and deletes cleanly', async () => {
    // Distinct timestamps: on a fast machine create and save can land in the same millisecond.
    let clock = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
    const first = await repo.create({ title: 'Перша' });
    const second = await repo.create({ title: 'Друга' });
    const updatedFirst = await repo.save({ ...first, title: 'Перша оновлена' });

    const all = await firstValueFrom(from(repo.scales));
    expect(all.map((s) => s.id)).toEqual([updatedFirst.id, second.id]);

    await repo.delete(second.id);
    expect(await repo.list()).toEqual([updatedFirst]);
  });

  it('resizes levels cleanly between 3 and 5 while keeping existing entries', () => {
    const five = defaultScaleLevels(5).map((l) => ({ ...l, label: `Крок ${l.number}` }));
    const shrunk = resizeScaleLevels(five, 3);
    expect(shrunk).toHaveLength(3);
    expect(shrunk.map((l) => l.label)).toEqual(['Крок 1', 'Крок 2', 'Крок 3']);

    const expanded = resizeScaleLevels(shrunk, 5);
    expect(expanded).toHaveLength(5);
    expect(expanded.slice(0, 3).map((l) => l.label)).toEqual(['Крок 1', 'Крок 2', 'Крок 3']);
    expect(expanded.slice(3).map((l) => l.number)).toEqual([4, 5]);
  });

  it('drops pictures deleted from the library inside the save transaction', async () => {
    const photo: SymbolRecord = {
      id: 'photo:abc',
      source: 'photo',
      sourceId: 'abc',
      labelUk: 'фото',
      keywords: [],
      attribution: 'Фото',
    };
    await db.symbols.add(photo);
    const created = await repo.create({
      title: 'Фото',
      levelCount: 3,
      levels: defaultScaleLevels(3).map((l, i) => ({ ...l, symbolId: i === 0 ? photo.id : null })),
    });
    await db.symbols.delete(photo.id);

    const saved = await repo.save({ ...created, title: 'Фото 2' });
    expect(saved.levels[0].symbolId).toBeNull();
    expect((await repo.get(created.id))?.levels[0].symbolId).toBeNull();
  });

  it('restores spare levels when growing and rejects transparent or non-hex colours', () => {
    const five = defaultScaleLevels(5).map((l) => ({ ...l, label: `Крок ${l.number}` }));
    const shrunk = resizeScaleLevels(five, 3);
    const restored = resizeScaleLevels(shrunk, 5, five.slice(3));
    expect(restored.map((l) => l.label)).toEqual(five.map((l) => l.label));

    const scale = {
      id: 's',
      title: 'Т',
      levelCount: 3 as const,
      levels: defaultScaleLevels(3),
      orientation: 'vertical' as const,
      sound: true,
      createdAt: 1,
      updatedAt: 1,
    };
    expect(validScale(scale)).toBe(true);
    for (const color of ['#0000', '#00000000', 'red', 'rgb(1,2,3)', '#12345', '']) {
      const bad = { ...scale, levels: scale.levels.map((l, i) => (i === 0 ? { ...l, color } : l)) };
      expect(validScale(bad), color).toBe(false);
    }
    const short = {
      ...scale,
      levels: scale.levels.map((l, i) => (i === 0 ? { ...l, color: '#abc' } : l)),
    };
    expect(validScale(short)).toBe(true);
  });
});
