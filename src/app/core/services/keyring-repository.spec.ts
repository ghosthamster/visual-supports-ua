import { TestBed } from '@angular/core/testing';
import Dexie from 'dexie';
import { firstValueFrom, from } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppDb } from '../db';
import { KEYRING_SET_DEFAULTS, validKeyringSet } from '../keyring';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../models';
import { KeyringRepository } from './keyring-repository';
import { setupTestDb } from './test-db';

function symbol(id: string, overrides: Partial<SymbolRecord> = {}): SymbolRecord {
  return {
    id,
    source: 'arasaac',
    sourceId: id.split(':')[1],
    labelUk: 'пити',
    keywords: ['пити'],
    attribution: ARASAAC_ATTRIBUTION,
    ...overrides,
  };
}

describe('KeyringRepository', () => {
  let db: AppDb;
  let repo: KeyringRepository;

  beforeEach(() => {
    db = setupTestDb();
    repo = TestBed.inject(KeyringRepository);
  });

  afterEach(async () => {
    await db.delete();
  });

  it('duplicates a set as a valid new one, also with the longest title', async () => {
    const { id } = await repo.create({
      title: 'н'.repeat(60),
      cards: [{ symbolId: null, label: 'Стоп' }],
    });
    const copy = await repo.duplicate(id);
    expect(validKeyringSet(copy)).toBe(true);
    expect(copy.id).not.toBe(id);
    expect(copy.cards.map((card) => card.label)).toEqual(['Стоп']);
    expect(await repo.get(copy.id)).toEqual(copy);
  });

  it('creates an empty set with defaults and gives every card its own id', async () => {
    const empty = await repo.create();
    expect(empty).toMatchObject({ ...KEYRING_SET_DEFAULTS, title: 'Новий набір', cards: [] });
    expect(validKeyringSet(empty)).toBe(true);
    expect(await repo.get(empty.id)).toEqual(empty);

    const set = await repo.create({
      title: '  Прохання ',
      cards: [
        { symbolId: 'arasaac:1', label: ' Пити ' },
        { symbolId: null, label: 'Стоп' },
      ],
      defaults: { size: 'L', fontFamily: 'Andika', letterCase: 'upper' },
    });
    expect(set.title).toBe('Прохання');
    expect(set.size).toBe('L');
    expect(set.fontFamily).toBe('Andika');
    expect(set.cards.map((card) => card.label)).toEqual(['Пити', 'Стоп']);
    expect(new Set(set.cards.map((card) => card.id)).size).toBe(2);
    expect((await repo.list()).map((s) => s.id)).toContain(set.id);
  });

  it('refuses invalid sets', async () => {
    await expect(repo.create({ title: '   ' })).rejects.toThrow('Перевірте назву');
    await expect(repo.create({ cards: [{ symbolId: null, label: '  ' }] })).rejects.toThrow(
      'Перевірте назву',
    );
    expect(await db.passports.count()).toBe(0);
    expect(await db.keyringSets.count()).toBe(0);
  });

  it('seeds pictures without overwriting local renames or favourites', async () => {
    await db.symbols.add(symbol('arasaac:1', { labelUk: 'моя вода', favourite: true }));
    await repo.create({
      cards: [
        { symbolId: 'arasaac:1', label: 'Пити' },
        { symbolId: 'arasaac:2', label: 'Їсти' },
      ],
      pictures: [symbol('arasaac:1'), symbol('arasaac:2', { labelUk: 'їсти' })],
    });
    expect(await db.symbols.get('arasaac:1')).toMatchObject({
      labelUk: 'моя вода',
      favourite: true,
    });
    expect(await db.symbols.get('arasaac:2')).toMatchObject({ labelUk: 'їсти' });
  });

  it('saves with optimistic concurrency, trims text and bumps the revision', async () => {
    await db.symbols.add(symbol('arasaac:1'));
    const created = await repo.create({
      title: 'Прохання',
      cards: [{ symbolId: 'arasaac:1', label: 'Пити' }],
    });
    const saved = await repo.save({
      ...created,
      title: '  Мої прохання ',
      size: 'S',
      sides: 'duplex',
      holeCorner: 'br',
      rounded: false,
      cards: [{ ...created.cards[0], label: ' Хочу пити ' }],
    });
    expect(saved).toMatchObject({
      title: 'Мої прохання',
      size: 'S',
      sides: 'duplex',
      holeCorner: 'br',
      rounded: false,
    });
    expect(saved.cards[0].label).toBe('Хочу пити');
    expect(saved.updatedAt).toBeGreaterThan(created.updatedAt);
    expect(await repo.get(created.id)).toEqual(saved);

    await expect(repo.save({ ...created, title: 'Застаріла' })).rejects.toThrow(
      'вже змінено або видалено',
    );
    await repo.delete(created.id);
    await expect(repo.save(saved)).rejects.toThrow('вже змінено або видалено');
  });

  it('rejects an invalid save and keeps the stored set', async () => {
    const created = await repo.create({
      title: 'Прохання',
      cards: [{ symbolId: null, label: 'Так' }],
    });
    await expect(repo.save({ ...created, title: ' ' })).rejects.toThrow('Перевірте назву');
    await expect(
      repo.save({ ...created, cards: [{ ...created.cards[0], label: '' }] }),
    ).rejects.toThrow('Перевірте назву');
    expect(await repo.get(created.id)).toEqual(created);
  });

  it('keeps the card but drops a picture that no longer exists', async () => {
    await db.symbols.add(symbol('arasaac:1'));
    const created = await repo.create({
      cards: [
        { symbolId: 'arasaac:1', label: 'Пити' },
        { symbolId: 'arasaac:404', label: 'Їсти' },
      ],
    });
    const saved = await repo.save(created);
    expect(saved.cards.map((card) => [card.symbolId, card.label])).toEqual([
      ['arasaac:1', 'Пити'],
      [null, 'Їсти'],
    ]);
  });

  it('loads the pictures a set uses', async () => {
    await db.symbols.bulkAdd([symbol('arasaac:1'), symbol('arasaac:2')]);
    const set = await repo.create({
      cards: [
        { symbolId: 'arasaac:1', label: 'Пити' },
        { symbolId: 'arasaac:404', label: 'Їсти' },
        { symbolId: null, label: 'Стоп' },
      ],
    });
    expect([...(await repo.pictures(set)).keys()]).toEqual(['arasaac:1']);
    expect((await repo.pictures({ ...set, cards: [] })).size).toBe(0);
  });

  it('lists the newest set first, live', async () => {
    const first = await repo.create({ title: 'Перший' });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await repo.create({ title: 'Другий' });
    const sets = await firstValueFrom(from(repo.sets));
    expect(sets.map((set) => set.id)).toEqual([second.id, first.id]);
  });
});

describe('keyring sets schema migration', () => {
  it('upgrades a v5 database through v6 (passports) and v7 (keyrings) to v9: keeps every table and adds both new ones', async () => {
    const db = setupTestDb();
    const old = new Dexie(db.name);
    old.version(1).stores({
      symbols: 'id, source, labelUk, *keywords, favourite, lastUsedAt',
      boards: 'id, type, updatedAt, childProfileId',
      childProfiles: 'id',
      settings: 'id',
    });
    old.version(2).stores({ stories: 'id, updatedAt, childProfileId' });
    old.version(3).stores({ talkBoards: 'id, updatedAt' });
    old.version(4).stores({ scales: 'id, updatedAt' });
    old.version(5).stores({ recordings: 'id, createdAt' });
    await old.table('talkBoards').add({ id: 'talk', title: 'Стара дошка', updatedAt: 1 });
    await old.table('scales').add({ id: 'scale', title: 'Стара шкала', updatedAt: 1 });
    await old.table('boards').add({ id: 'board', title: 'Дошка', updatedAt: 1 });
    old.close();

    await db.open();
    expect(db.verno).toBe(9);
    expect(await db.talkBoards.toArray()).toEqual([
      { id: 'talk', title: 'Стара дошка', updatedAt: 1 },
    ]);
    expect(await db.scales.toArray()).toEqual([
      { id: 'scale', title: 'Стара шкала', updatedAt: 1 },
    ]);
    expect(await db.boards.toArray()).toEqual([{ id: 'board', title: 'Дошка', updatedAt: 1 }]);
    expect(await db.keyringSets.count()).toBe(0);

    const set = await TestBed.inject(KeyringRepository).create({ title: 'Після оновлення' });
    expect(await db.keyringSets.get(set.id)).toEqual(set);
    // The new index is usable.
    expect((await db.keyringSets.orderBy('updatedAt').toArray()).map((s) => s.id)).toEqual([
      set.id,
    ]);
    await db.delete();
  });

  it('upgrades a v6 database (with passports) to v9 without touching the passports', async () => {
    const db = setupTestDb();
    const old = new Dexie(db.name);
    old.version(1).stores({
      symbols: 'id, source, labelUk, *keywords, favourite, lastUsedAt',
      boards: 'id, type, updatedAt, childProfileId',
      childProfiles: 'id',
      settings: 'id',
    });
    old.version(2).stores({ stories: 'id, updatedAt, childProfileId' });
    old.version(3).stores({ talkBoards: 'id, updatedAt' });
    old.version(4).stores({ scales: 'id, updatedAt' });
    old.version(5).stores({ recordings: 'id, createdAt' });
    old.version(6).stores({ passports: 'id, updatedAt' });
    await old.table('passports').add({ id: 'passport', name: 'Марійка', updatedAt: 1 });
    await old.table('scales').add({ id: 'scale', title: 'Стара шкала', updatedAt: 1 });
    old.close();

    await db.open();
    expect(db.verno).toBe(9);
    expect(await db.passports.toArray()).toEqual([
      { id: 'passport', name: 'Марійка', updatedAt: 1 },
    ]);
    expect(await db.scales.count()).toBe(1);
    expect(await db.keyringSets.count()).toBe(0);

    const set = await TestBed.inject(KeyringRepository).create({ title: 'Після оновлення' });
    expect(await db.keyringSets.get(set.id)).toEqual(set);
    expect(await db.passports.count()).toBe(1);
    await db.delete();
  });

  it('opens a fresh database at v9 with both new tables', async () => {
    const db = setupTestDb();
    await db.open();
    expect(db.verno).toBe(9);
    expect(db.tables.map((table) => table.name)).toEqual(
      expect.arrayContaining(['passports', 'keyringSets']),
    );
    await db.delete();
  });
});
