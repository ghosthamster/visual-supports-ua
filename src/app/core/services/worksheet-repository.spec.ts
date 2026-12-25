import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDb } from '../db';
import { backupSchemaVersionFor } from '../models';
import { assertIntegrity } from '../testing/integrity';
import { emptyBackup, PHOTO_ID, photoRecord, PICTOGRAM_ID, pictogramRecord } from '../testing/seed';
import { cleanWorksheet, KIND_SETTINGS, TYPES, type WorksheetContent } from '../worksheet';
import { configOf, contentOf, loadConfig } from '../../features/activities/activity-config';
import { BackupService } from './backup.service';
import { SymbolLibraryService } from './symbol-library.service';
import { setupTestDb } from './test-db';
import { WorksheetChangedError, WorksheetRepository } from './worksheet-repository';

/** The draft of a new device, as it is saved for each kind. */
const drafts = TYPES.map(({ id }) => contentOf({ ...loadConfig(null), kind: id }));
const draftOf = (kind: string) => structuredClone(drafts.find((draft) => draft.kind === kind)!);
const sequence = (): WorksheetContent => {
  const draft = draftOf('sequence');
  return {
    ...draft,
    settings: {
      ...draft.settings,
      sequencing: {
        ...draft.settings.sequencing!,
        source: 'custom',
        customSteps: [
          { key: PHOTO_ID, label: 'ми' },
          { key: PICTOGRAM_ID, label: '' },
          { key: 'word:яблуко', label: 'їмо' },
        ],
      },
    },
  };
};

describe('saved worksheets', () => {
  let db: AppDb;
  let repo: WorksheetRepository;
  let library: SymbolLibraryService;
  let backups: BackupService;
  const asFile = (value: object) => new Blob([JSON.stringify(value)]);
  const exported = async () => JSON.parse(await (await backups.exportBackup()).text());
  const steps = async (id: string) => (await repo.get(id))!.settings.sequencing!.customSteps;

  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn());
    db = setupTestDb();
    repo = TestBed.inject(WorksheetRepository);
    library = TestBed.inject(SymbolLibraryService);
    backups = TestBed.inject(BackupService);
    await db.symbols.bulkPut([photoRecord(), pictogramRecord()]);
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await assertIntegrity(db);
    await db.delete();
  });

  it.each(drafts)(
    'stores $kind with the settings of its kind only, and opens it',
    async (draft) => {
      const { id } = await repo.create(draft);
      const stored = (await repo.get(id))!;
      expect(Object.keys(stored.settings).sort()).toEqual(
        ['count', 'labels', 'seed', ...KIND_SETTINGS[draft.kind]].sort(),
      );
      expect(contentOf(configOf(stored))).toEqual(draft);
    },
  );

  it('names a worksheet without a title after its kind', async () => {
    expect((await repo.create({ ...draftOf('lotto'), title: '  ' })).title).toBe('Лото');
  });

  it('tells a changed worksheet from a deleted one, and never writes over either', async () => {
    const first = await repo.create(draftOf('pairs'));
    const saved = await repo.save(first.id, { ...first, title: 'Друга' }, first.updatedAt);
    const stale = repo.save(first.id, { ...first, title: 'Стара' }, first.updatedAt);
    await expect(stale).rejects.toMatchObject({ deleted: false });
    expect((await repo.get(first.id))!.title).toBe('Друга');
    await repo.delete(first.id);
    const late = repo.save(first.id, saved, saved.updatedAt);
    await expect(late).rejects.toBeInstanceOf(WorksheetChangedError);
    await expect(late).rejects.toMatchObject({ deleted: true });
    expect(await repo.list()).toEqual([]);
  });

  it('a save without a change is not an edit, and a copy has one mark', async () => {
    const first = await repo.create(draftOf('pairs'));
    const saved = await repo.save(first.id, first, first.updatedAt);
    expect(saved.contentEdit?.at).toBe(first.updatedAt);
    const copy = await repo.duplicate((await repo.duplicate(first.id)).id);
    expect(copy).toMatchObject({ title: 'Знайди пару (копія)', settings: first.settings });
    expect(copy.contentEdit).toBeUndefined();
  });

  it('never stores a picture that is gone from the library', async () => {
    const { id } = await repo.create({ ...draftOf('pairs'), pictures: ['photo:gone', 'word:кіт'] });
    expect((await repo.get(id))!.pictures).toEqual(['word:кіт']);
  });

  it('steps count as uses: a delete takes them away, says so, and brings them back', async () => {
    const { id, updatedAt } = await repo.create(sequence());
    const { usage, places, loss } = await library.describeUsage(PHOTO_ID);
    expect(usage.worksheetIds).toEqual([id]);
    expect([places.worksheetIds, loss.worksheetSteps]).toEqual([1, 1]);
    await expect(library.deleteSafely(PHOTO_ID)).rejects.toMatchObject({ worksheets: 1 });
    const undo = await library.deleteSafely(PHOTO_ID, { confirmedWorksheetIds: [id] });
    expect((await steps(id)).map(({ label }) => label)).toEqual(['', 'їмо']);
    expect((await undo!()).skipped).toBe(0);
    expect(await steps(id)).toEqual(sequence().settings.sequencing!.customSteps);
    // Neither counts as an edit in a merge: each moves the date by the least step.
    expect((await repo.get(id))!.contentEdit!.at).toBe(updatedAt + 2);
  });

  it('a step without a caption keeps the old word when its picture is replaced', async () => {
    const { id } = await repo.create(sequence());
    const { usage } = await library.describeUsage(PICTOGRAM_ID);
    await library.replaceEverywhere(PICTOGRAM_ID, PHOTO_ID, usage);
    expect((await steps(id)).slice(0, 2)).toEqual([
      { key: PHOTO_ID, label: 'ми' },
      { key: PHOTO_ID, label: 'м’яч' },
    ]);
  });

  describe('in a backup', () => {
    it('raises the schema only when there are any', async () => {
      const plain = await exported();
      expect(plain.schemaVersion).toBe(5);
      expect(plain).not.toHaveProperty('worksheets');
      await repo.create(draftOf('pairs'));
      expect((await exported()).schemaVersion).toBe(13);
      // Also beside a cancelled step, which alone asks for less.
      const board = { type: 'schedule', items: [{ cancelled: true as const }] };
      const versionWith = (worksheets: { kind?: string }[]) =>
        backupSchemaVersionFor([board], [], [], [], [], worksheets);
      expect([versionWith([]), versionWith([{}])]).toEqual([12, 13]);
    });

    it('hostile fields of a file: no key of a prototype gets in, a wild number is refused', async () => {
      const sheet = { ...draftOf('lotto'), id: '__proto__', createdAt: 1, updatedAt: 2 };
      const text = JSON.stringify({ ...emptyBackup(), schemaVersion: 13, worksheets: [sheet] });
      const evil = text.replace('"settings":{', '"settings":{"__proto__":{"words":1},');
      expect(evil).not.toBe(text);
      await backups.importBackup(new Blob([evil]), 'merge');
      expect(await repo.list()).toEqual([sheet]);
      expect(({} as Record<string, unknown>)['words']).toBeUndefined();
      for (const wild of ['1e999', '1e21', '"1"', 'null']) {
        const file = new Blob([text.replace(/"seed":\d+/, `"seed":${wild}`)]);
        await expect(backups.importBackup(file, 'merge')).rejects.toThrow('пошкоджено');
      }
    });

    it.each(['merge', 'replace'] as const)('comes back whole: %s', async (mode) => {
      for (const draft of drafts) await repo.create(draft);
      await repo.create({ ...sequence(), title: 'Мій ранок' });
      const before = await repo.list();
      const file = asFile(await exported());
      await backups.clearAll();
      expect(await repo.list()).toEqual([]);
      expect((await backups.inspectBackup(file)).worksheets).toBe(drafts.length + 1);
      await backups.importBackup(file, mode);
      const byId = (list: typeof before) => [...list].sort((a, b) => a.id.localeCompare(b.id));
      expect(byId(await repo.list())).toEqual(byId(before));
    });

    it('an old file leaves the worksheets here alone', async () => {
      const mine = await repo.create(draftOf('pairs'));
      await backups.importBackup(asFile({ ...emptyBackup(), schemaVersion: 11 }), 'merge');
      expect(await repo.list()).toEqual([mine]);
    });

    it('follows a photo that gets another id, and drops pictures found nowhere', async () => {
      const { id } = await repo.create(sequence());
      const file = await exported();
      file.worksheets[0].settings.sequencing.customSteps.push({ key: 'photo:gone', label: 'де' });
      await repo.delete(id);
      await db.symbols.put(photoRecord(99));
      await backups.importBackup(asFile(file), 'merge');
      expect((await steps(id)).map(({ key }) => key)).toEqual([
        'photo:p-2',
        PICTOGRAM_ID,
        'word:яблуко',
      ]);
    });

    it('rebuilds every field: nothing unknown gets in, long texts are cut', async () => {
      const sheet = { ...sequence(), id: 'x', createdAt: 1, updatedAt: 2 };
      const { sequencing } = sheet.settings;
      const dirty = {
        ...sheet,
        title: 'я'.repeat(99),
        html: '<script>',
        pictures: ['word:кіт', 7, '', 'ж'.repeat(999), 'word:кіт'],
        settings: {
          ...sheet.settings,
          tracing: 'зайве',
          sequencing: {
            ...sequencing,
            evil: 1,
            customSteps: [{ key: PHOTO_ID, label: 'я'.repeat(99), evil: 1 }, null, { key: 5 }],
          },
        },
      };
      await backups.importBackup(
        asFile({ ...(await exported()), schemaVersion: 13, worksheets: [dirty] }),
        'merge',
      );
      expect(await repo.get('x')).toEqual({
        ...sheet,
        title: 'я'.repeat(48),
        pictures: ['word:кіт'],
        settings: {
          ...sheet.settings,
          sequencing: { ...sequencing, customSteps: [{ key: PHOTO_ID, label: 'я'.repeat(48) }] },
        },
      });
    });

    it.each<[string, (sheet: Record<string, unknown>) => object]>([
      ['an unknown kind', () => ({ kind: 'puzzle' })],
      ['a kind from Object.prototype', () => ({ kind: 'constructor' })],
      ['no title', () => ({ title: ' ' })],
      ['no settings', () => ({ settings: null })],
      ['pictures that are no list', () => ({ pictures: 'word:кіт' })],
      ['too many cards', ({ settings }) => ({ settings: { ...(settings as object), count: 25 } })],
      ['another grid', ({ settings }) => ({ settings: { ...(settings as object), side: 9 } })],
      ['a date as text', () => ({ updatedAt: '1' })],
    ])('refuses a file with %s, and changes nothing', async (_name, change) => {
      const sheet = { ...draftOf('lotto'), id: 'x', createdAt: 1, updatedAt: 2 };
      expect(cleanWorksheet(sheet)).toEqual(sheet);
      const broken = { ...sheet, ...change(sheet) };
      const file = asFile({ ...emptyBackup(), worksheets: [sheet, { ...broken, id: 'y' }] });
      await expect(backups.importBackup(file, 'merge')).rejects.toThrow('пошкоджено');
      expect(await repo.list()).toEqual([]);
    });
  });
});
