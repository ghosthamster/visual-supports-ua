import { TestBed } from '@angular/core/testing';
import { ScaleRepository } from './scale-repository';
import { TalkBoardRepository } from './talk-board-repository';
import { setupTestDb } from './test-db';
import type { AppDb } from '../db';
import {
  ARASAAC_ATTRIBUTION,
  BACKUP_BASE_SCHEMA_VERSION,
  BACKUP_SCHEMA_VERSION,
  BACKUP_WEEK_SCHEMA_VERSION,
  type BackupFile,
  type SymbolRecord,
} from '../models';
import { defaultNumberShapeSettings } from '../number-shapes';
import { NumberShapeSettingsService } from './number-shape-settings.service';
import { BackupService } from './backup.service';
import { BoardRepository } from './board-repository';
import { SettingsService } from './settings.service';
import { StoryRepository } from './story-repository';
import { imageBlob } from '../testing/image-fixtures';

describe('BackupService', () => {
  let db: AppDb;
  let backups: BackupService;
  let boards: BoardRepository;
  let stories: StoryRepository;
  const photo: SymbolRecord = {
    id: 'photo:example',
    source: 'photo',
    sourceId: '',
    labelUk: 'фото',
    keywords: ['фото'],
    favourite: true,
    lastUsedAt: 500,
    attribution: '',
  };
  const empty: BackupFile = {
    app: 'visual-supports-ua',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: '2026-12-11T00:00:00.000Z',
    symbols: [],
    boards: [],
    stories: [],
    talkBoards: [],
    scales: [],
    childProfiles: [],
  };

  beforeEach(async () => {
    // fake-indexeddb uses Node's structuredClone, which only preserves native Blobs.
    vi.stubGlobal('Blob', (await new Response().blob()).constructor);
    vi.stubGlobal('fetch', vi.fn());
    db = setupTestDb();
    backups = TestBed.inject(BackupService);
    boards = TestBed.inject(BoardRepository);
    stories = TestBed.inject(StoryRepository);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  it('preserves the number-shape set across general saves and backups, including restores from older backups', async () => {
    const sets = TestBed.inject(NumberShapeSettingsService);
    const settings = TestBed.inject(SettingsService);
    const old = await settings.load();
    const set = defaultNumberShapeSettings();
    set.unitMm = 15.5;
    set.colors[3] = '#345678';
    set.counts[4] = 0;
    set.signs.eq = 3;
    await sets.save(set);
    await settings.save(old);
    const backup = await backups.exportBackup();
    await backups.clearAll();
    await backups.importBackup(backup, 'replace');
    expect(await sets.reload()).toEqual(set);
    await backups.importBackup(new Blob([JSON.stringify({ ...empty, settings: old })]), 'replace');
    expect(await sets.reload()).toEqual(defaultNumberShapeSettings());
  });

  it('restores a week with progress and notes, rejecting broken day boundaries before replacing', async () => {
    // The picture the card refers to is part of the library (and so of the file).
    await db.symbols.add({
      id: 'arasaac:2248',
      source: 'arasaac',
      sourceId: '2248',
      labelUk: 'вода',
      keywords: ['вода'],
      imageUrl: 'https://static.arasaac.org/pictograms/2248/2248_500.png',
      attribution: ARASAAC_ATTRIBUTION,
    });
    const created = await boards.create('week');
    created.days![3] = { count: 1, note: 'Басейн' };
    created.items = [{ symbolId: 'arasaac:2248', label: 'Вода', done: true }];
    const saved = await boards.save(created);
    const file = await backups.exportBackup();
    await backups.clearAll();
    await backups.importBackup(file, 'replace');
    expect(await boards.get(saved.id)).toEqual(saved);
    const broken = new Blob([JSON.stringify({ ...empty, boards: [{ ...saved, items: [] }] })]);
    await expect(backups.importBackup(broken, 'replace')).rejects.toThrow('пошкоджено');
    expect(await boards.list()).toEqual([saved]);
  });

  it('writes schema 5 without week boards so older apps can restore it, and 6 with them', async () => {
    await boards.create('schedule');
    expect(JSON.parse(await (await backups.exportBackup()).text()).schemaVersion).toBe(5);
    const week = await boards.create('week');
    const withWeek: BackupFile = JSON.parse(await (await backups.exportBackup()).text());
    expect(withWeek.schemaVersion).toBe(6);
    expect(withWeek.schemaVersion).toBe(BACKUP_WEEK_SCHEMA_VERSION);
    await backups.clearAll();
    await backups.importBackup(new Blob([JSON.stringify(withWeek)]), 'replace');
    expect(await boards.get(week.id)).toEqual(week);
    // Once the week board is gone, ordinary backups go back to the version older apps read.
    await boards.delete(week.id);
    expect(JSON.parse(await (await backups.exportBackup()).text()).schemaVersion).toBe(5);
  });

  it.each([5, 6, 7])(
    'imports schema %i files in merge and replace modes',
    async (schemaVersion) => {
      const regular = await boards.create('schedule');
      const file = new Blob([JSON.stringify({ ...empty, boards: [regular], schemaVersion })]);
      expect(await backups.inspectBackup(file)).toMatchObject({ boards: 1 });
      await backups.clearAll();
      await backups.importBackup(file, 'merge');
      expect(await boards.get(regular.id)).toEqual(regular);
      await backups.clearAll();
      await backups.importBackup(file, 'replace');
      expect(await boards.list()).toEqual([regular]);
    },
  );

  it.each([1, 2, 3])(
    'migrates v%i backups without scales to v4 in both merge and replace modes',
    async (schemaVersion) => {
      const regular = await boards.create('schedule');
      const story = schemaVersion >= 2 ? await stories.create() : undefined;
      const talk =
        schemaVersion >= 3 ? await TestBed.inject(TalkBoardRepository).create() : undefined;
      const old = new Blob([
        JSON.stringify({
          ...empty,
          boards: [regular],
          stories: story ? [story] : undefined,
          talkBoards: talk ? [talk] : undefined,
          scales: undefined,
          schemaVersion,
        }),
      ]);
      await backups.clearAll();
      const scaleRepo = TestBed.inject(ScaleRepository);
      const localScale = await scaleRepo.create({ title: 'Локальна шкала' });
      expect(await backups.inspectBackup(old)).toMatchObject({
        boards: 1,
        stories: story ? 1 : 0,
        talkBoards: talk ? 1 : 0,
        scales: 0,
        keyringSets: 0,
        worksheets: 0,
        symbols: 0,
        profiles: 0,
        recordings: 0,
        passports: 0,
        recordingsOmitted: 0,
        photosMissing: 0,
        kidTiles: 0,
        kidSets: 0,
      });
      await backups.importBackup(old, 'merge');
      expect(await scaleRepo.get(localScale.id)).toEqual(localScale);
      expect(await boards.get(regular.id)).toEqual(regular);
      await backups.importBackup(old, 'replace');
      expect(await scaleRepo.list()).toEqual([]);
      expect(await boards.list()).toEqual([regular]);
    },
  );

  it('carries a board of words only in a file that older apps read too', async () => {
    const created = await boards.create('schedule');
    const board = await boards.save({ ...created, style: { ...created.style, wordsOnly: true } });
    const file = await backups.exportBackup();
    const parsed: BackupFile = JSON.parse(await file.text());
    expect(parsed.schemaVersion).toBe(BACKUP_BASE_SCHEMA_VERSION);
    await boards.delete(board.id);
    await backups.importBackup(file, 'merge');
    expect((await boards.get(board.id))?.style.wordsOnly).toBe(true);
    expect((await boards.duplicate(board.id)).style.wordsOnly).toBe(true);

    parsed.boards[0].style.wordsOnly = 'yes' as unknown as boolean;
    const bad = new Blob([JSON.stringify(parsed)]);
    await expect(backups.importBackup(bad, 'merge')).rejects.toThrow('пошкоджено');
  });

  it('round-trips scales, merges by updatedAt, and rejects malformed v4 scale records', async () => {
    const scaleRepo = TestBed.inject(ScaleRepository);
    const created = await scaleRepo.create({
      title: 'Мій голос',
      levelCount: 3,
      orientation: 'horizontal',
      sound: false,
    });
    const file = await backups.exportBackup();
    const parsed: BackupFile = JSON.parse(await file.text());
    expect(parsed.schemaVersion).toBe(BACKUP_BASE_SCHEMA_VERSION);
    expect(parsed.scales).toEqual([created]);

    expect(await backups.inspectBackup(file)).toMatchObject({ scales: 1 });
    expect(await backups.localCounts()).toMatchObject({ scales: 1 });

    // Newer local scale wins on merge.
    const newer = await scaleRepo.save({ ...created, title: 'Оновлений голос' });
    await backups.importBackup(file, 'merge');
    expect(await scaleRepo.get(created.id)).toEqual(newer);

    // Replace restores backup scale and drops extras.
    await scaleRepo.create({ title: 'Зайва шкала' });
    await backups.importBackup(file, 'replace');
    expect(await scaleRepo.list()).toEqual([created]);

    // Rejects missing scales array in v4 and malformed scale entries.
    const missingScales = new Blob([JSON.stringify({ ...empty, scales: undefined })]);
    await expect(backups.inspectBackup(missingScales)).rejects.toThrow('пошкоджено');

    for (const patch of [
      { title: '   ' },
      { levelCount: 4 },
      { orientation: 'diagonal' },
      { sound: 'yes' },
      { levels: [] },
      { levels: created.levels.map((l, i) => (i === 0 ? { ...l, color: 'bad' } : l)) },
      { levels: created.levels.map((l, i) => (i === 1 ? { ...l, number: 5 } : l)) },
    ]) {
      const bad = new Blob([JSON.stringify({ ...empty, scales: [{ ...created, ...patch }] })]);
      await expect(backups.importBackup(bad, 'replace')).rejects.toThrow('пошкоджено');
    }
    expect(await scaleRepo.list()).toEqual([created]);
  });

  it.each([1, 2, BACKUP_BASE_SCHEMA_VERSION, BACKUP_SCHEMA_VERSION])(
    'defaults missing talk boards to an empty list in v%i files',
    async (schemaVersion) => {
      const regular = await boards.create('schedule');
      const story = schemaVersion >= 2 ? await stories.create() : undefined;
      const old = new Blob([
        JSON.stringify({
          ...empty,
          boards: [regular],
          stories: story ? [story] : undefined,
          schemaVersion,
          talkBoards: undefined,
        }),
      ]);
      await backups.clearAll();
      const repo = TestBed.inject(TalkBoardRepository);
      const talk = await repo.create();
      await backups.importBackup(old, 'merge');
      expect(await repo.get(talk.id)).toEqual(talk);
      expect(await boards.get(regular.id)).toEqual(regular);
      expect(await stories.list()).toEqual(story ? [story] : []);
      await db.stories.clear();
      await backups.importBackup(old, 'replace');
      expect(await stories.list()).toEqual(story ? [story] : []);
      expect(await repo.get(talk.id)).toBeUndefined();
      expect(await boards.list()).toEqual([regular]);
    },
  );

  it('counts talk boards and round-trips hidden cells, colours and speech preferences', async () => {
    const repo = TestBed.inject(TalkBoardRepository);
    await db.symbols.add(photo);
    const regular = await boards.create('choice');
    const story = await stories.create();
    const board = await repo.create();
    board.cells[9] = { label: 'дай', group: 'requests', symbolId: photo.id };
    const saved = await repo.save({ ...board, size: '2×2', sound: false, sentence: true });
    const file = await backups.exportBackup();
    const counts = {
      boards: 1,
      stories: 1,
      talkBoards: 1,
      scales: 0,
      keyringSets: 0,
      worksheets: 0,
      symbols: 1,
      profiles: 0,
    };
    expect(await backups.inspectBackup(file)).toMatchObject({
      ...counts,
      recordings: 0,
      passports: 0,
      recordingsOmitted: 0,
      photosMissing: 1,
      kidTiles: 0,
      kidSets: 0,
    });
    expect(await backups.localCounts()).toEqual({ ...counts, recordings: 0, passports: 0 });
    const newer = await repo.save({ ...saved, title: 'Змінено' });
    await backups.importBackup(file, 'merge');
    expect(await repo.get(board.id)).toEqual(newer);
    await backups.clearAll();
    await backups.importBackup(file, 'merge');
    expect(await repo.get(board.id)).toEqual(saved);
    expect(await boards.list()).toEqual([regular]);
    expect(await stories.list()).toEqual([story]);
    await backups.clearAll();
    await repo.create('Зайва дошка');
    await backups.importBackup(file, 'replace');
    expect(await boards.list()).toEqual([regular]);
    expect(await stories.list()).toEqual([story]);
    expect(await db.talkBoards.count()).toBe(1);
    expect(await repo.get(board.id)).toEqual(saved);
  });

  it.each([
    { size: '5×9' },
    { cells: [] },
    { sentence: 'false' },
    { cells: Array(12).fill({ symbolId: 'p', label: 'А', group: 'bad' }) },
  ])('rejects malformed grids before replacement (%#)', async (patch) => {
    const repo = TestBed.inject(TalkBoardRepository);
    const board = await repo.create();
    const bad = new Blob([JSON.stringify({ ...empty, talkBoards: [{ ...board, ...patch }] })]);
    await expect(backups.importBackup(bad, 'replace')).rejects.toThrow('пошкоджено');
    expect(await repo.get(board.id)).toEqual(board);
  });

  it('round-trips every table, including exact bytes, MIME types and uncached symbols', async () => {
    const bytes = Uint8Array.from({ length: 75001 }, (_, i) => i % 256);
    bytes.set([0xff, 0xd8, 0xff]);
    const jpeg = new Blob([bytes], { type: 'image/jpeg' });
    const png = imageBlob('image/png', [0, 255, 128]);
    const pictogram: SymbolRecord = {
      id: 'arasaac:2248',
      source: 'arasaac',
      sourceId: '2248',
      labelUk: 'вода',
      keywords: ['вода'],
      imageUrl: 'https://static.arasaac.org/pictograms/2248/2248_500.png',
      attribution: ARASAAC_ATTRIBUTION,
    };
    await db.symbols.bulkAdd([
      { ...photo, imageBlob: jpeg },
      { ...pictogram, imageBlob: png },
      { ...pictogram, id: 'arasaac:123', sourceId: '123' },
    ]);
    const board = await boards.create('token');
    board.reward = { symbolId: photo.id, done: true };
    board.childProfileId = 'child';
    const savedBoard = await boards.save(board);
    const story = await stories.create({}, (s) => ({
      ...s,
      title: 'Я мию руки',
      childProfileId: 'child',
      pages: [{ symbolIds: [pictogram.id, photo.id], text: 'Я мию руки з милом.' }],
    }));
    const profile = {
      id: 'child',
      displayName: 'Саша',
      favouriteRewardSymbolIds: [photo.id],
      preferredSymbolSize: 'M' as const,
      boardColor: '#ff0000',
    };
    await db.childProfiles.add(profile);
    const settings = { ...(await TestBed.inject(SettingsService).load()), pageMarginMm: 12 };
    await db.settings.add(settings);

    const file = await backups.exportBackup();
    expect(file.type).toBe('application/json');
    const json: BackupFile = JSON.parse(await file.text());
    expect(json.app).toBe('visual-supports-ua');
    expect(json.schemaVersion).toBe(BACKUP_BASE_SCHEMA_VERSION);
    expect(json.symbols.find((s) => s.id === photo.id)?.imageBase64).toMatch(
      /^data:image\/jpeg;base64,/,
    );
    expect(json.symbols.every((symbol) => !('imageBlob' in symbol))).toBe(true);
    await Promise.all(db.tables.map((table) => table.clear()));
    await boards.create('choice');
    await backups.importBackup(file, 'replace');
    expect(await boards.list()).toEqual([savedBoard]);
    expect(await stories.list()).toEqual([story]);
    expect(await db.childProfiles.toArray()).toEqual([profile]);
    expect(await db.settings.toArray()).toEqual([settings]);
    const restored = await db.symbols.get(photo.id);
    expect(restored).toMatchObject(photo);
    expect(restored?.imageBlob?.type).toBe('image/jpeg');
    expect(await restored?.imageBlob?.arrayBuffer()).toEqual(bytes.buffer);
    const image = (await db.symbols.get(pictogram.id))?.imageBlob;
    expect(image?.type).toBe('image/png');
    expect(await image?.arrayBuffer()).toEqual(await png.arrayBuffer());
    expect((await db.symbols.get('arasaac:123'))?.imageBlob).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('imports legacy boards unchanged and round-trips optional print preferences', async () => {
    const legacy = await boards.create('firstThen');
    const custom = await boards.create('schedule');
    custom.style.printFormat = 'whiteboard';
    custom.style.printCardMode = 'cards2';
    custom.style.printCopies = 2;
    custom.style.paperSize = 'a3';
    custom.style.fitSheet = false;
    const saved = await boards.save(custom);
    const file = await backups.exportBackup();
    await backups.clearAll();
    await backups.importBackup(file, 'replace');
    expect(await boards.get(legacy.id)).toEqual(legacy);
    expect((await boards.get(legacy.id))?.style.printFormat).toBeUndefined();
    expect(await boards.get(saved.id)).toEqual(saved);
  });

  it.each([
    { printFormat: 'a3' },
    { printCardMode: 'cards4' },
    { paperSize: 'a0' },
    { fitSheet: 'yes' },
    { printCopies: 0 },
    { printCopies: 1.5 },
  ])('rejects invalid print preferences %o', async (patch) => {
    const board = await boards.create('choice');
    Object.assign(board.style, patch);
    const file = new Blob([JSON.stringify({ ...empty, boards: [board] })]);
    await expect(backups.inspectBackup(file)).rejects.toThrow('пошкоджено');
  });

  it('round-trips every schedule show mode and rejects an unknown one', async () => {
    for (const showMode of ['all', 'nowNext', 'step'] as const) {
      const board = await boards.create('schedule');
      board.style.showMode = showMode;
      const saved = await boards.save(board);
      const file = await backups.exportBackup();
      await backups.clearAll();
      await backups.importBackup(file, 'replace');
      expect((await boards.get(saved.id))?.style.showMode).toBe(showMode);
    }
    const board = await boards.create('schedule');
    (board.style as { showMode: string }).showMode = 'carousel';
    const file = new Blob([JSON.stringify({ ...empty, boards: [board] })]);
    await expect(backups.inspectBackup(file)).rejects.toThrow('пошкоджено');
  });

  it('validates and counts a backup without writing, and clears every table on request', async () => {
    await boards.create('token');
    await db.symbols.add(photo);
    await db.settings.add(await TestBed.inject(SettingsService).load());
    await db.childProfiles.add({
      id: 'p',
      displayName: 'Лев',
      preferredSymbolSize: 'M',
      boardColor: '#ffffff',
      favouriteRewardSymbolIds: [],
    });
    await db.voiceClips.add({
      file: 'abc.mp3',
      blob: new Blob(['ID3voice'], { type: 'audio/mpeg' }),
    });
    const file = await backups.exportBackup();
    expect(JSON.parse(await file.text())).not.toHaveProperty('voiceClips');
    await backups.clearAll();
    expect(await backups.inspectBackup(file)).toMatchObject({
      boards: 1,
      stories: 0,
      talkBoards: 0,
      scales: 0,
      keyringSets: 0,
      worksheets: 0,
      profiles: 1,
      symbols: 1,
      recordings: 0,
      passports: 0,
      recordingsOmitted: 0,
      photosMissing: 1,
      kidTiles: 0,
      kidSets: 0,
      merge: { fresh: 1, differing: [] },
    });
    await expect(backups.inspectBackup(new Blob(['{']))).rejects.toThrow('пошкоджено');
    for (const table of db.tables) expect(await table.count()).toBe(0);
  });

  it('ignores voice clips in an imported backup and preserves local downloads', async () => {
    await db.voiceClips.add({
      file: 'local.mp3',
      blob: new Blob(['ID3voice'], { type: 'audio/mpeg' }),
    });
    const legacy = await boards.create('firstThen');
    const file = new Blob([
      JSON.stringify({
        ...empty,
        boards: [legacy],
        voiceClips: [{ file: 'foreign.mp3', blob: 'untrusted' }],
      }),
    ]);
    await backups.importBackup(file, 'replace');
    expect(await boards.get(legacy.id)).toEqual(legacy);
    expect(await db.voiceClips.toCollection().primaryKeys()).toEqual(['local.mp3']);
  });

  it('merges by id, preserves missing settings and clears omitted data on replace', async () => {
    const original = await boards.create('choice');
    const file = await backups.exportBackup();
    const extra = await boards.create('token');
    const newer = await boards.rename(original.id, 'Зміна');
    await db.symbols.add(photo);
    await db.settings.add(await TestBed.inject(SettingsService).load());
    await backups.importBackup(file, 'merge');
    expect(await boards.get(original.id)).toEqual(newer);
    expect(await boards.get(extra.id)).toEqual(extra);
    expect(await db.settings.count()).toBe(1);
    expect(await db.symbols.count()).toBe(1);
    await backups.importBackup(file, 'replace');
    expect(await boards.list()).toEqual([original]);
    expect(await db.settings.count()).toBe(0);
    expect(await db.symbols.count()).toBe(0);
  });

  it('drops references to missing profiles and keeps local profiles on merge', async () => {
    const board = { ...(await boards.create('choice')), childProfileId: 'gone' };
    const profile = {
      id: 'p1',
      displayName: 'Сонечко',
      favouriteRewardSymbolIds: [],
      preferredSymbolSize: 'L' as const,
      boardColor: '#fff',
    };
    const file = new Blob([
      JSON.stringify({
        ...empty,
        boards: [{ ...board, updatedAt: Date.now() + 1000 }],
        childProfiles: [
          { ...profile, displayName: 'Стара назва' },
          { ...profile, id: 'p2' },
        ],
      }),
    ]);
    await db.childProfiles.add(profile);
    await backups.importBackup(file, 'merge');
    expect((await boards.get(board.id))?.childProfileId).toBeUndefined();
    expect((await db.childProfiles.get('p1'))?.displayName).toBe('Сонечко');
    expect(await db.childProfiles.get('p2')).toBeTruthy();
    await backups.importBackup(file, 'replace');
    expect((await boards.get(board.id))?.childProfileId).toBeUndefined();
    expect(await backups.localCounts()).toEqual({
      boards: 1,
      stories: 0,
      talkBoards: 0,
      scales: 0,
      keyringSets: 0,
      worksheets: 0,
      symbols: 0,
      profiles: 2,
      recordings: 0,
      passports: 0,
    });
  });

  it('takes newer imported boards and keeps the local board on ties', async () => {
    const local = await boards.create('token');
    const newer = { ...local, title: 'Імпорт', updatedAt: local.updatedAt + 1 };
    const file = (board: typeof local) => new Blob([JSON.stringify({ ...empty, boards: [board] })]);
    await backups.importBackup(file(newer), 'merge');
    expect(await boards.get(local.id)).toEqual(newer);
    await backups.importBackup(file({ ...newer, title: 'Інша назва' }), 'merge');
    expect(await boards.get(local.id)).toEqual(newer);
  });

  it('keeps the local image and newer local edits on a matching symbol', async () => {
    const imageBlob = new Blob(['cached'], { type: 'image/png' });
    const local = { ...photo, labelUk: 'дім', favourite: false, lastUsedAt: 501 };
    await db.symbols.add({ ...local, imageBlob, imageVersion: 'cached' });
    const file = new Blob([JSON.stringify({ ...empty, symbols: [photo] })]);
    await backups.importBackup(file, 'merge');
    const merged = await db.symbols.get(local.id);
    expect(merged).toMatchObject({ ...local, imageVersion: 'cached' });
    expect(await merged?.imageBlob?.text()).toBe('cached');
  });

  it('leaves the record of an unreadable local photo alone, and keeps the address of a pictogram', async () => {
    const lost = new Blob(['cached'], { type: 'image/png' });
    lost.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotFoundError'));
    const pictogram: SymbolRecord = {
      ...photo,
      id: 'arasaac:2349',
      source: 'arasaac',
      sourceId: '2349',
      imageUrl: 'https://static.arasaac.org/pictograms/2349/2349_500.png',
    };
    const stored = [photo, pictogram].map((symbol) => ({
      ...symbol,
      lastUsedAt: 1,
      imageBlob: lost,
      imageVersion: 'cached',
    }));
    await db.symbols.bulkAdd(stored);
    vi.spyOn(db.symbols, 'bulkGet').mockResolvedValueOnce(stored);
    const file = new Blob([JSON.stringify({ ...empty, symbols: [photo, pictogram] })]);
    await backups.importBackup(file, 'merge');
    vi.restoreAllMocks();
    const [keptPhoto, keptPictogram] = await db.symbols.bulkGet([photo.id, pictogram.id]);
    expect(keptPhoto).toMatchObject({ lastUsedAt: 1, imageVersion: 'cached' });
    expect(await keptPhoto?.imageBlob?.text()).toBe('cached');
    expect(keptPictogram).toMatchObject({ lastUsedAt: 500, imageUrl: pictogram.imageUrl });
    expect(keptPictogram?.imageBlob).toBeUndefined();
  });

  it('restores an unreadable local photo from the backup', async () => {
    const bytes = await imageBlob('image/jpeg').arrayBuffer();
    const lost = new Blob([bytes], { type: 'image/jpeg' });
    lost.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotFoundError'));
    vi.spyOn(db.symbols, 'bulkGet').mockResolvedValueOnce([{ ...photo, imageBlob: lost }]);
    const imageBase64 = `data:image/jpeg;base64,${btoa(String.fromCharCode(...new Uint8Array(bytes)))}`;
    const file = new Blob([JSON.stringify({ ...empty, symbols: [{ ...photo, imageBase64 }] })]);
    await backups.importBackup(file, 'merge');
    expect(await db.symbols.toCollection().primaryKeys()).toEqual([photo.id]);
    expect(await (await db.symbols.get(photo.id))?.imageBlob?.arrayBuffer()).toEqual(bytes);
  });

  describe('a photo that can no longer be read', () => {
    const jpeg = imageBlob('image/jpeg', [1, 2, 3]);
    const gone = () =>
      Object.assign(new Blob([jpeg], { type: 'image/jpeg' }), {
        arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotFoundError')),
      });
    const good: SymbolRecord = { ...photo, id: 'photo:good', labelUk: 'школа' };

    /** Exports a board with a lost photo beside a good one, as the browser would read them. */
    async function exportWithLostPhoto(retried?: SymbolRecord) {
      await db.symbols.bulkAdd([
        { ...photo, imageBlob: jpeg, imageVersion: '1' },
        { ...good, imageBlob: jpeg, imageVersion: '1' },
      ]);
      const created = await boards.create('firstThen');
      const [first, then] = created.items;
      created.items = [
        { ...first, symbolId: photo.id },
        { ...then, symbolId: good.id },
      ];
      const board = await boards.save(created);
      const records = await db.symbols.toArray();
      const lost = records.map((record) =>
        record.id === photo.id ? { ...record, imageBlob: gone() } : record,
      );
      vi.spyOn(db.symbols, 'toArray').mockResolvedValueOnce(lost);
      vi.spyOn(db.symbols, 'get').mockResolvedValueOnce(
        retried ?? lost.find(({ id }) => id === photo.id),
      );
      const onUnreadable = vi.fn();
      const file = await backups.exportBackup({ onUnreadable });
      vi.restoreAllMocks();
      return { board, file, onUnreadable };
    }

    it('does not stop the backup: its label stays in the file and the teacher is told', async () => {
      const { file, onUnreadable } = await exportWithLostPhoto();
      expect(onUnreadable.mock.calls).toEqual([[{ photos: ['фото'], recordings: 0 }]]);
      const { symbols }: BackupFile = JSON.parse(await file.text());
      const lost = symbols.find(({ id }) => id === photo.id);
      expect(lost).toEqual(photo);
      expect(symbols.find(({ id }) => id === good.id)?.imageBase64).toMatch(/^data:image\/jpeg/);
      expect(await backups.inspectBackup(file)).toMatchObject({ symbols: 2, photosMissing: 1 });
    });

    it('is read once more, because another tab may have written it again meanwhile', async () => {
      const { file, onUnreadable } = await exportWithLostPhoto({ ...photo, imageBlob: jpeg });
      expect(onUnreadable).not.toHaveBeenCalled();
      expect(await backups.inspectBackup(file)).toMatchObject({ photosMissing: 0 });
    });

    it('comes back from a full restore as a picture with only a label', async () => {
      const { board, file } = await exportWithLostPhoto();
      await backups.importBackup(file, 'replace');
      expect(await boards.get(board.id)).toEqual(board);
      expect(await db.symbols.get(photo.id)).toEqual(photo);
      expect((await db.symbols.get(good.id))?.imageBlob?.size).toBe(jpeg.size);
    });

    it('merges into an empty device, and never replaces the picture where one still is', async () => {
      const { board, file } = await exportWithLostPhoto();
      await backups.importBackup(file, 'merge');
      expect((await db.symbols.get(photo.id))?.imageBlob?.size).toBe(jpeg.size);
      expect(await db.symbols.count()).toBe(2);

      await backups.clearAll();
      await backups.importBackup(file, 'merge');
      expect(await boards.get(board.id)).toEqual(board);
      expect(await db.symbols.get(photo.id)).toEqual(photo);
    });
  });

  it('keeps a local rename while taking newer imported usage, favourite and image', async () => {
    await db.symbols.add({ ...photo, labelUk: 'дім', favourite: false, lastUsedAt: 499 });
    const incoming = { ...photo, imageBase64: 'data:image/jpeg;base64,/9j/4AAQ' };
    const file = new Blob([JSON.stringify({ ...empty, symbols: [incoming] })]);
    await backups.importBackup(file, 'merge');
    const merged = await db.symbols.get(photo.id);
    expect(merged).toMatchObject({ ...photo, labelUk: 'дім', imageVersion: expect.any(String) });
    expect([...new Uint8Array((await merged?.imageBlob?.arrayBuffer()) ?? [])]).toEqual([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10,
    ]);
  });

  it('keeps local settings on merge and restores imported settings on replace', async () => {
    const settings = TestBed.inject(SettingsService);
    const local = await settings.load();
    const imported = { ...local, skin: 'black', hair: 'darkBrown', pageMarginMm: 25 };
    const file = new Blob([JSON.stringify({ ...empty, settings: imported })]);
    await settings.save(local);
    await backups.importBackup(file, 'merge');
    expect(await settings.load()).toEqual(local);
    await backups.importBackup(file, 'replace');
    expect(await settings.load()).toEqual(imported);
  });

  it.each([{ skin: 'pink' }, { hair: 'purple' }, { skin: null }])(
    'rejects invalid appearance settings %o',
    async (options) => {
      const settings = { ...(await TestBed.inject(SettingsService).load()), ...options };
      const file = new Blob([JSON.stringify({ ...empty, settings })]);
      await expect(backups.importBackup(file, 'merge')).rejects.toThrow('пошкоджено');
    },
  );

  it.each([
    'https://static.arasaac.org.evil.test/',
    'http://api.arasaac.org/x',
    'javascript:alert(1)',
  ])('rejects untrusted image URL %s', async (imageUrl) => {
    const file = new Blob([JSON.stringify({ ...empty, symbols: [{ ...photo, imageUrl }] })]);
    await expect(backups.importBackup(file, 'merge')).rejects.toThrow('пошкоджено');
  });

  it('drops a broken picture but restores the symbol and the rest of the file', async () => {
    const board = await boards.create('schedule');
    const exported = JSON.parse(await (await backups.exportBackup()).text());
    const file = new Blob([
      JSON.stringify({
        ...exported,
        symbols: [{ ...photo, imageBase64: 'data:image/jpeg;base64,???' }],
      }),
    ]);
    await backups.importBackup(file, 'replace');
    expect((await boards.list()).map((saved) => saved.id)).toEqual([board.id]);
    const symbol = await db.symbols.get(photo.id);
    expect(symbol?.labelUk).toBe(photo.labelUk);
    expect(symbol?.imageBlob).toBeUndefined();
  });

  it.each([undefined, null, '1', 0, -1, 1.5])(
    'rejects invalid schema version %s',
    async (schemaVersion) => {
      const file = new Blob([JSON.stringify({ ...empty, schemaVersion })]);
      await expect(backups.importBackup(file, 'replace')).rejects.toThrow('пошкоджено');
    },
  );

  it.each([
    ['{', 'пошкоджено'],
    [JSON.stringify({ ...empty, app: 'other' }), 'не є резервною копією'],
    [
      JSON.stringify({ ...empty, schemaVersion: BACKUP_SCHEMA_VERSION + 1 }),
      'Файл створено новішою версією застосунку',
    ],
    [JSON.stringify({ ...empty, boards: [{ id: 'broken' }] }), 'пошкоджено'],
    [
      JSON.stringify({
        ...empty,
        symbols: [{ ...photo, imageBase64: 42 }],
      }),
      'пошкоджено',
    ],
    [JSON.stringify({ ...empty, symbols: [photo, photo] }), 'пошкоджено'],
  ])('rejects an invalid file before replacement (#%#)', async (data, message) => {
    const board = await boards.create('schedule');
    await expect(backups.importBackup(new Blob([data]), 'replace')).rejects.toThrow(message);
    expect(await boards.list()).toEqual([board]);
  });

  it('imports legacy v1 backups without stories in both merge and replace modes', async () => {
    const board = await boards.create('firstThen');
    const localStory = await stories.create({}, (s) => ({ ...s, title: 'Локальна історія' }));
    const v1 = new Blob([
      JSON.stringify({
        app: 'visual-supports-ua',
        schemaVersion: 1,
        exportedAt: '2026-12-11T00:00:00.000Z',
        symbols: [],
        boards: [{ ...board, title: 'З v1', updatedAt: board.updatedAt + 10 }],
        childProfiles: [],
      }),
    ]);

    expect(await backups.inspectBackup(v1)).toMatchObject({
      boards: 1,
      stories: 0,
      talkBoards: 0,
      scales: 0,
      keyringSets: 0,
      worksheets: 0,
      symbols: 0,
      profiles: 0,
      recordings: 0,
      passports: 0,
      recordingsOmitted: 0,
      photosMissing: 0,
      kidTiles: 0,
      kidSets: 0,
    });
    await backups.importBackup(v1, 'merge');
    expect((await boards.get(board.id))?.title).toBe('З v1');
    expect(await stories.get(localStory.id)).toEqual(localStory);

    await backups.importBackup(v1, 'replace');
    expect((await boards.get(board.id))?.title).toBe('З v1');
    expect(await stories.list()).toEqual([]);
  });

  it('merges stories by updatedAt, drops missing profile references, and rejects invalid stories', async () => {
    const local = await stories.create({}, (s) => ({ ...s, title: 'Стара' }));
    const newer = {
      ...local,
      title: 'Новіша',
      childProfileId: 'missing-profile',
      updatedAt: local.updatedAt + 10,
    };
    const stale = { ...local, title: 'Застаріла', updatedAt: local.updatedAt };
    const extra = { ...local, id: 'story-2', title: 'Друга', updatedAt: local.updatedAt + 1 };

    await backups.importBackup(
      new Blob([JSON.stringify({ ...empty, stories: [newer, extra] })]),
      'merge',
    );
    expect((await stories.get(local.id))?.title).toBe('Новіша');
    expect((await stories.get(local.id))?.childProfileId).toBeUndefined();
    expect((await stories.get('story-2'))?.title).toBe('Друга');

    await backups.importBackup(new Blob([JSON.stringify({ ...empty, stories: [stale] })]), 'merge');
    expect((await stories.get(local.id))?.title).toBe('Новіша');

    const badPages = {
      ...local,
      pages: [{ symbolIds: ['a', 'b', 'c'], text: 'Забагато картинок' }],
    };
    await expect(
      backups.inspectBackup(new Blob([JSON.stringify({ ...empty, stories: [badPages] })])),
    ).rejects.toThrow('пошкоджено');

    const badStyle = { ...local, style: { fontSize: 'XXL', letterCase: 'asTyped' } };
    await expect(
      backups.inspectBackup(new Blob([JSON.stringify({ ...empty, stories: [badStyle] })])),
    ).rejects.toThrow('пошкоджено');

    const emptyPages = { ...local, pages: [] };
    await expect(
      backups.inspectBackup(new Blob([JSON.stringify({ ...empty, stories: [emptyPages] })])),
    ).rejects.toThrow('пошкоджено');

    const tooManyPages = {
      ...local,
      pages: Array.from({ length: 21 }, (_, i) => ({ symbolIds: [], text: `Сторінка ${i + 1}` })),
    };
    await expect(
      backups.inspectBackup(new Blob([JSON.stringify({ ...empty, stories: [tooManyPages] })])),
    ).rejects.toThrow('пошкоджено');

    const maxValidPages = {
      ...local,
      id: 'story-20',
      pages: Array.from({ length: 20 }, (_, i) => ({ symbolIds: [], text: `Сторінка ${i + 1}` })),
    };
    expect(
      await backups.inspectBackup(
        new Blob([JSON.stringify({ ...empty, stories: [maxValidPages] })]),
      ),
    ).toMatchObject({ stories: 1 });
  });

  it('rolls back the entire replacement on a write failure', async () => {
    const board = await boards.create('choice');
    const file = new Blob([JSON.stringify({ ...empty, symbols: [photo] })]);
    vi.spyOn(db.boards, 'bulkPut').mockImplementationOnce(() => {
      throw new Error('quota');
    });
    await expect(backups.importBackup(file, 'replace')).rejects.toThrow('quota');
    expect(await boards.list()).toEqual([board]);
    expect(await db.symbols.count()).toBe(0);
  });
});
