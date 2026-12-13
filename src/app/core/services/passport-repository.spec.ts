import Dexie from 'dexie';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, from } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDb } from '../db';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../models';
import { emptyPassportSections, validPassport } from '../passport';
import { PassportConflictError, PassportRepository } from './passport-repository';
import { newId } from './record-utils';
import { setupTestDb } from './test-db';

function symbol(id: string, labelUk = 'картинка'): SymbolRecord {
  return {
    id,
    source: 'arasaac',
    sourceId: id.replace('arasaac:', ''),
    labelUk,
    keywords: [labelUk],
    attribution: ARASAAC_ATTRIBUTION,
  };
}

describe('PassportRepository', () => {
  let db: AppDb;
  let repo: PassportRepository;

  beforeEach(() => {
    db = setupTestDb();
    repo = TestBed.inject(PassportRepository);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete();
  });

  it('creates an empty passport that is valid and can be read back', async () => {
    const created = await repo.create();
    expect(created).toMatchObject({ name: '', age: '', photoId: null });
    expect(created.sections).toEqual(emptyPassportSections());
    expect(validPassport(created)).toBe(true);
    expect(await repo.get(created.id)).toEqual(created);
    expect(await repo.get('missing')).toBeUndefined();
    expect(await repo.list()).toEqual([created]);
  });

  it('trims texts, drops empty items and stores the starter pictures only once', async () => {
    await db.symbols.add({ ...symbol('arasaac:1', 'моя назва'), favourite: true });
    const created = await repo.create({
      name: '  Марійка ',
      age: ' 7 ',
      sections: {
        likes: [
          { text: ' Музика ', symbolId: 'arasaac:1' },
          { text: '   ', symbolId: null },
          { text: '', symbolId: 'arasaac:2' },
        ],
      },
      pictures: [symbol('arasaac:1', 'з шаблону'), symbol('arasaac:2'), symbol('arasaac:2')],
    });
    expect(created.name).toBe('Марійка');
    expect(created.age).toBe('7');
    expect(created.sections.likes).toEqual([
      { text: 'Музика', symbolId: 'arasaac:1' },
      { text: '', symbolId: 'arasaac:2' },
    ]);
    // The local rename and favourite survive; the missing picture is added.
    expect(await db.symbols.get('arasaac:1')).toMatchObject({
      labelUk: 'моя назва',
      favourite: true,
    });
    expect(await db.symbols.count()).toBe(2);
  });

  it('refuses text that is too long', async () => {
    await expect(repo.create({ name: 'я'.repeat(61) })).rejects.toThrow('задовгі');
    expect(await db.passports.count()).toBe(0);
  });

  it('saves with optimistic concurrency and bumps the revision', async () => {
    const created = await repo.create({ name: 'Марійка' });
    const saved = await repo.save({
      ...created,
      name: '  Марічка ',
      sections: { ...created.sections, calming: [{ text: ' Навушники ', symbolId: null }] },
    });
    expect(saved.name).toBe('Марічка');
    expect(saved.sections.calming).toEqual([{ text: 'Навушники', symbolId: null }]);
    expect(saved.updatedAt).toBeGreaterThan(created.updatedAt);
    expect(await repo.get(created.id)).toEqual(saved);

    // The stale copy is rejected, and so is a deleted passport.
    await expect(repo.save({ ...created, name: 'Старе' })).rejects.toBeInstanceOf(
      PassportConflictError,
    );
    await repo.delete(created.id);
    await expect(repo.save(saved)).rejects.toThrow('змінено або видалено');
    expect(await repo.get(created.id)).toBeUndefined();
  });

  it('drops pictures that no longer exist in the library instead of storing dangling ids', async () => {
    await db.symbols.add(symbol('arasaac:1'));
    const created = await repo.create({ name: 'Марійка' });
    const saved = await repo.save({
      ...created,
      photoId: 'photo:gone',
      sections: {
        ...created.sections,
        likes: [
          { text: 'Музика', symbolId: 'arasaac:1' },
          { text: 'Гойдалка', symbolId: 'arasaac:gone' },
          { text: '', symbolId: 'arasaac:gone' },
        ],
      },
    });
    expect(saved.photoId).toBeNull();
    expect(saved.sections.likes).toEqual([
      { text: 'Музика', symbolId: 'arasaac:1' },
      { text: 'Гойдалка', symbolId: null },
    ]);
  });

  it('loads the library records of the photo and the items', async () => {
    await db.symbols.bulkAdd([symbol('arasaac:1'), symbol('photo:1')]);
    const created = await repo.create({
      photoId: 'photo:1',
      sections: {
        likes: [
          { text: 'a', symbolId: 'arasaac:1' },
          { text: 'b', symbolId: 'arasaac:9' },
        ],
      },
    });
    const pictures = await repo.pictures(created);
    expect([...pictures.keys()].sort()).toEqual(['arasaac:1', 'photo:1']);
    expect(
      (await repo.pictures({ ...created, photoId: null, sections: emptyPassportSections() })).size,
    ).toBe(0);
  });

  it('duplicates a passport under a new id, once per «(копія)» suffix', async () => {
    const created = await repo.create({
      name: 'Марійка',
      sections: { likes: [{ text: 'Музика', symbolId: null }] },
    });
    const copy = await repo.duplicate(created.id);
    expect(copy.id).not.toBe(created.id);
    expect(copy.name).toBe('Марійка (копія)');
    expect(copy.sections).toEqual(created.sections);
    expect((await repo.duplicate(copy.id)).name).toBe('Марійка (копія)');
    expect((await repo.duplicate((await repo.create()).id)).name).toBe('');
    // A name at the limit still gets a valid copy.
    const long = await repo.create({ name: 'я'.repeat(60) });
    const longCopy = await repo.duplicate(long.id);
    expect(validPassport(longCopy)).toBe(true);
    expect(longCopy.name.endsWith(' (копія)')).toBe(true);
    await expect(repo.duplicate('missing')).rejects.toBeInstanceOf(PassportConflictError);
    expect(await db.passports.count()).toBe(7);
  });

  it('lists the most recently changed passport first, also as a live query', async () => {
    const first = await repo.create({ name: 'Перший' });
    const second = await repo.create({ name: 'Другий' });
    // Equal updatedAt keys sort by random id. Exercise a genuinely newer revision.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(second.updatedAt + 1);
    const saved = await repo.save({ ...first, name: 'Перший (оновлено)' });
    clock.mockRestore();
    expect(saved.updatedAt).toBeGreaterThan(second.updatedAt);
    expect((await repo.list()).map((p) => p.id)).toEqual([saved.id, second.id]);
    expect((await firstValueFrom(from(repo.passports))).map((p) => p.id)).toEqual([
      saved.id,
      second.id,
    ]);
    await repo.delete(second.id);
    expect((await repo.list()).map((p) => p.id)).toEqual([saved.id]);
  });
});

describe('database version 6', () => {
  it('upgrades a version 5 database in place: old tables keep their rows, passports is new', async () => {
    const name = 'migration-' + newId();
    const legacy = new Dexie(name);
    legacy.version(1).stores({
      symbols: 'id, source, labelUk, *keywords, favourite, lastUsedAt',
      boards: 'id, type, updatedAt, childProfileId',
      childProfiles: 'id',
      settings: 'id',
    });
    legacy.version(2).stores({ stories: 'id, updatedAt, childProfileId' });
    legacy.version(3).stores({ talkBoards: 'id, updatedAt' });
    legacy.version(4).stores({ scales: 'id, updatedAt' });
    legacy.version(5).stores({ recordings: 'id, createdAt' });
    await legacy.table('scales').add({ id: 's1', title: 'Мій голос', updatedAt: 3 });
    await legacy.table('childProfiles').add({ id: 'c1', displayName: 'Марійка' });
    await legacy
      .table('recordings')
      .add({ id: 'r1', createdAt: 1, blob: await new Response('test').blob() });
    const previous = legacy.tables.map(({ name, schema }) => ({
      name,
      indexes: schema.indexes.map((index) => index.src),
    }));
    legacy.close();

    const upgraded = new AppDb(name);
    try {
      await upgraded.open();
      // The passports table arrived in version 6; later versions only add tables.
      expect(upgraded.verno).toBeGreaterThanOrEqual(6);
      for (const { name, indexes } of previous) {
        expect(upgraded.table(name).schema.indexes.map((index) => index.src)).toEqual(indexes);
      }
      expect(upgraded.passports.schema.primKey.name).toBe('id');
      expect(upgraded.passports.schema.indexes.map((index) => index.src)).toEqual(['updatedAt']);
      expect(await (await upgraded.recordings.get('r1'))!.blob.text()).toBe('test');
      expect(await upgraded.scales.get('s1')).toMatchObject({ title: 'Мій голос' });
      expect(await upgraded.childProfiles.count()).toBe(1);
      expect(await upgraded.passports.count()).toBe(0);
      await upgraded.passports.add({
        id: 'p1',
        name: 'Марійка',
        age: '',
        photoId: null,
        sections: emptyPassportSections(),
        createdAt: 1,
        updatedAt: 1,
      });
      expect(await upgraded.passports.orderBy('updatedAt').count()).toBe(1);
    } finally {
      await upgraded.delete();
    }
  });
});
