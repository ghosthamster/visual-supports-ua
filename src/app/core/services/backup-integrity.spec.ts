import { TestBed } from '@angular/core/testing';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDb } from '../db';
import { BACKUP_SCHEMA_VERSION, type BackupFile, type SymbolRecord } from '../models';
import { assertIntegrity } from '../testing/integrity';
import {
  audioBlob,
  PHOTO_ID,
  photoRecord,
  PICTOGRAM_ID,
  pictogramRecord,
  seedRichData,
  snapshot,
  webmBytes,
} from '../testing/seed';
import { BackupService } from './backup.service';
import { newId } from './record-utils';
import { RecordingRepository } from './recording-repository';
import { SettingsService } from './settings.service';
import { StoryRepository } from './story-repository';
import { worksheetSymbolIds } from '../worksheet';
import { setupTestDb } from './test-db';
import { PNG_SIGNATURE } from '../testing/image-fixtures';

/**
 * Gaps the other backup specs leave open: where a merge remaps picture ids, shared clips,
 * idempotency, import of files that refer to missing pictures, rejected files, and the upgrade
 * from the first database version. Each test ends with the shared integrity check where it can.
 *
 * Tests titled `[B-n]` are known bugs, kept as `it.fails`: they pass while the bug exists and
 * start failing (so somebody must turn them into plain `it`) the day it is fixed.
 */
describe('backup integrity gaps', () => {
  let db: AppDb;
  let backups: BackupService;
  let recordings: RecordingRepository;
  let stories: StoryRepository;

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    db = setupTestDb();
    backups = TestBed.inject(BackupService);
    recordings = TestBed.inject(RecordingRepository);
    stories = TestBed.inject(StoryRepository);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  const asBlob = (file: unknown) => new Blob([JSON.stringify(file)], { type: 'application/json' });
  async function exportFile(options?: { recordings?: 'include' | 'omit' }): Promise<BackupFile> {
    return JSON.parse(await (await backups.exportBackup(options)).text());
  }
  const toBase64 = (bytes: Uint8Array) =>
    btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
  const backupClip = (id: string, bytes: Uint8Array) => ({
    id,
    mimeType: 'audio/webm',
    durationMs: 1000,
    createdAt: 1,
    audioBase64: 'data:audio/webm;base64,' + toBase64(bytes),
  });
  /** Pretends the exporting device edited every row of these kinds after this device did. */
  function editedLater(
    file: BackupFile,
    kinds: (
      'boards' | 'stories' | 'talkBoards' | 'scales' | 'passports' | 'keyringSets' | 'worksheets'
    )[],
  ) {
    for (const kind of kinds) {
      for (const row of file[kind] ?? []) row.updatedAt += 1000;
    }
  }

  /** Every place a record stores a symbol id, as `owner:id`. */
  async function symbolRefs(): Promise<{ owner: string; id: string }[]> {
    const refs: { owner: string; id: string }[] = [];
    const add = (owner: string, id: string | null | undefined) => {
      if (id) refs.push({ owner, id });
    };
    for (const board of await db.boards.toArray()) {
      board.items.forEach((item) => add('board item', item.symbolId));
      add('board reward', board.reward?.symbolId);
      if (board.style.tokenShape !== 'star' && board.style.tokenShape !== 'smiley') {
        add('board tokenShape', board.style.tokenShape);
      }
    }
    for (const story of await db.stories.toArray()) {
      story.pages.forEach((page) => page.symbolIds.forEach((id) => add('story page', id)));
    }
    for (const board of await db.talkBoards.toArray()) {
      board.cells.forEach((cell) => add('talk cell', cell?.symbolId));
    }
    for (const scale of await db.scales.toArray()) {
      scale.levels.forEach((level) => add('scale level', level.symbolId));
    }
    for (const passport of await db.passports.toArray()) {
      add('passport photo', passport.photoId);
      for (const items of Object.values(passport.sections)) {
        items.forEach((item) => add('passport item', item.symbolId));
      }
    }
    for (const set of await db.keyringSets.toArray()) {
      set.cards.forEach((card) => add('keyring card', card.symbolId));
    }
    for (const sheet of await db.worksheets.toArray()) {
      worksheetSymbolIds(sheet).forEach((id) => add('worksheet', id));
    }
    for (const profile of await db.childProfiles.toArray()) {
      profile.favouriteRewardSymbolIds.forEach((id) => add('profile favourite', id));
    }
    return refs;
  }
  const OWNERS_OF_PHOTO = [
    'board item',
    'board reward',
    'board tokenShape',
    'keyring card',
    'passport item',
    'passport photo',
    'profile favourite',
    'scale level',
    'story page',
    'talk cell',
    'worksheet',
  ];
  const ownersOf = (refs: { owner: string; id: string }[], id: string) =>
    [...new Set(refs.filter((ref) => ref.id === id).map((ref) => ref.owner))].sort();

  describe('photo-id remap on merge import', () => {
    const localPhoto = (): SymbolRecord => ({ ...photoRecord(99), imageVersion: 'local' });

    it('reaches every owner of a photo whose id collides with a different local photo', async () => {
      await seedRichData(db, { favourites: true });
      const file = await exportFile();
      await backups.clearAll();
      await db.symbols.put(localPhoto());

      await backups.importBackup(asBlob(file), 'merge');

      const moved = PHOTO_ID + '-2';
      const refs = await symbolRefs();
      expect(ownersOf(refs, PHOTO_ID)).toEqual([]);
      expect(ownersOf(refs, moved)).toEqual(OWNERS_OF_PHOTO);
      // A pictogram never collides, so its references stay where they were.
      expect(ownersOf(refs, PICTOGRAM_ID)).toContain('board item');
      // Both photos are kept, each with its own bytes.
      const [mine, theirs] = await Promise.all([db.symbols.get(PHOTO_ID), db.symbols.get(moved)]);
      expect([...new Uint8Array(await mine!.imageBlob!.arrayBuffer())]).toEqual([
        ...PNG_SIGNATURE,
        1,
        2,
        3,
        99,
      ]);
      expect([...new Uint8Array(await theirs!.imageBlob!.arrayBuffer())]).toEqual([
        ...PNG_SIGNATURE,
        1,
        2,
        3,
        7,
      ]);
      await assertIntegrity(db);
    });

    it('reaches every owner that replaces a local row, and leaves local rows that win alone', async () => {
      await seedRichData(db, { favourites: true });
      const file = await exportFile();
      editedLater(file, [
        'boards',
        'stories',
        'talkBoards',
        'scales',
        'passports',
        'keyringSets',
        'worksheets',
      ]);
      await db.symbols.put(localPhoto());

      await backups.importBackup(asBlob(file), 'merge');

      const moved = PHOTO_ID + '-2';
      const refs = await symbolRefs();
      // Profiles have no revision: the local one wins and keeps pointing at the local photo.
      expect(ownersOf(refs, PHOTO_ID)).toEqual(['profile favourite']);
      expect(ownersOf(refs, moved)).toEqual(
        OWNERS_OF_PHOTO.filter((owner) => owner !== 'profile favourite'),
      );
      await assertIntegrity(db);
    });

    it('leaves rows that lose the merge pointing at the local photo', async () => {
      await seedRichData(db);
      const file = await exportFile();
      await db.symbols.put(localPhoto());
      await backups.importBackup(asBlob(file), 'merge');
      // Equal revisions: the local rows win, so none of them is rewritten.
      const refs = await symbolRefs();
      expect(ownersOf(refs, PHOTO_ID)).toEqual(
        OWNERS_OF_PHOTO.filter((owner) => owner !== 'profile favourite'),
      );
      await assertIntegrity(db);
    });
  });

  describe('a story and its duplicate share one recording clip', () => {
    async function twoStories() {
      const clip = await recordings.add(audioBlob(1500, 5), 1000);
      const original = await stories.create({}, (story) => ({
        ...story,
        pages: [{ symbolIds: [], text: 'Привіт', recordingId: clip }],
      }));
      const copy = await stories.duplicate(original.id);
      expect(copy.pages[0].recordingId).toBe(clip);
      return { clip, original, copy };
    }

    it.each([
      ['replace', 'original'],
      ['replace', 'copy'],
      ['merge', 'original'],
      ['merge', 'copy'],
    ] as const)(
      'export → %s import → delete the %s: the other story keeps its clip',
      async (mode, doomed) => {
        const { clip, original, copy } = await twoStories();
        const file = await exportFile();
        expect(file.recordings).toHaveLength(1);
        if (mode === 'merge') await backups.clearAll();

        await backups.importBackup(asBlob(file), mode);
        expect(await db.recordings.count()).toBe(1);
        await assertIntegrity(db);

        const [gone, kept] = doomed === 'original' ? [original, copy] : [copy, original];
        await stories.delete(gone.id);
        expect((await stories.get(kept.id))?.pages[0].recordingId).toBe(clip);
        expect(await recordings.get(clip)).toBeDefined();
        await assertIntegrity(db);

        await stories.delete(kept.id);
        expect(await db.recordings.count()).toBe(0);
        await assertIntegrity(db);
      },
    );

    it('a colliding clip is given one new id that both stories share', async () => {
      const { clip, original, copy } = await twoStories();
      const file = await exportFile();
      await backups.clearAll();
      // This device already has a different clip under the same id (used by a talk board).
      await db.recordings.put({
        id: clip,
        blob: audioBlob(1500, 9),
        mimeType: 'audio/webm',
        durationMs: 500,
        createdAt: 2,
      });
      await db.talkBoards.put({
        id: 'local-talk',
        title: 'Моя',
        size: '2×2',
        cells: [{ symbolId: PICTOGRAM_ID, label: 'м’яч', recordingId: clip }, null, null, null],
        sound: true,
        sentence: false,
        createdAt: 1,
        updatedAt: 1,
      });
      await db.symbols.put(pictogramRecord());

      await backups.importBackup(asBlob(file), 'merge');

      const a = (await stories.get(original.id))!.pages[0].recordingId!;
      const b = (await stories.get(copy.id))!.pages[0].recordingId!;
      expect(a).toBe(b);
      expect(a).not.toBe(clip);
      expect(await db.recordings.count()).toBe(2);
      await stories.delete(original.id);
      expect((await stories.get(copy.id))?.pages[0].recordingId).toBe(a);
      expect(await recordings.get(a)).toBeDefined();
      expect((await db.talkBoards.get('local-talk'))?.cells[0]?.recordingId).toBe(clip);
      await assertIntegrity(db);
    });

    it('a newer imported story that drops the clip leaves it to the duplicate that still uses it', async () => {
      const { clip, original, copy } = await twoStories();
      const file = await exportFile();
      file.stories.find((story) => story.id === original.id)!.updatedAt += 1000;
      const next = backupClip('next-clip', webmBytes(1700));
      file.recordings = [...(file.recordings ?? []), next];
      file.stories.find((story) => story.id === original.id)!.pages[0].recordingId = next.id;

      await backups.importBackup(asBlob(file), 'merge');

      expect((await stories.get(original.id))?.pages[0].recordingId).toBe(next.id);
      expect((await stories.get(copy.id))?.pages[0].recordingId).toBe(clip);
      expect(await recordings.get(clip)).toBeDefined();
      await assertIntegrity(db);
    });
  });

  describe('idempotency', () => {
    async function populate() {
      await seedRichData(db, { favourites: true });
      const settings = TestBed.inject(SettingsService);
      await settings.save({ ...(await settings.load()), pageMarginMm: 12 });
    }

    it('merging the same file twice changes nothing, and equals what was exported', async () => {
      await populate();
      const original = await snapshot(db);
      const file = await exportFile();
      await backups.clearAll();

      await backups.importBackup(asBlob(file), 'merge');
      const once = await snapshot(db);
      await backups.importBackup(asBlob(file), 'merge');

      expect(await snapshot(db)).toEqual(once);
      // Merge keeps local settings, so only the settings row differs from the original.
      expect({ ...once, settings: [] }).toEqual({ ...original, settings: [] });
      await assertIntegrity(db);
    });

    it('merging a file into the database it came from changes nothing', async () => {
      await populate();
      const before = await snapshot(db);
      await backups.importBackup(asBlob(await exportFile()), 'merge');
      expect(await snapshot(db)).toEqual(before);
      await assertIntegrity(db);
    });

    it('merging the same photo-bearing file twice does not keep a second copy of the photo', async () => {
      await populate();
      const file = await exportFile();
      await backups.clearAll();
      await db.symbols.put({ ...photoRecord(99), imageVersion: 'local' });
      await backups.importBackup(asBlob(file), 'merge');
      const once = await snapshot(db);
      await backups.importBackup(asBlob(file), 'merge');
      expect(await snapshot(db)).toEqual(once);
      expect(await db.symbols.where('source').equals('photo').count()).toBe(2);
      await assertIntegrity(db);
    });

    it.each([
      ['with image versions', false],
      ['from an older file without image versions', true],
    ])('export → replace import → export gives the same file (%s)', async (_label, legacy) => {
      await populate();
      const first = await exportFile();
      if (legacy) for (const symbol of first.symbols) delete symbol.imageVersion;
      await backups.importBackup(asBlob(first), 'replace');
      const second = await exportFile();
      // The export time and the image versions generated on import are the only differences.
      const normalise = (file: BackupFile) => {
        const copy: Partial<BackupFile> = { ...file };
        delete copy.exportedAt;
        copy.symbols = file.symbols.map(({ imageVersion, ...symbol }) =>
          legacy ? symbol : { ...symbol, imageVersion },
        );
        return copy;
      };
      expect(normalise(second)).toEqual(normalise(first));
      await assertIntegrity(db);
    });

    it('merging an older file without image versions only churns the generated version', async () => {
      await populate();
      const file = await exportFile();
      for (const symbol of file.symbols) delete symbol.imageVersion;
      await backups.clearAll();
      await backups.importBackup(asBlob(file), 'merge');
      const once = await snapshot(db, ['imageVersion']);
      await backups.importBackup(asBlob(file), 'merge');
      expect(await snapshot(db, ['imageVersion'])).toEqual(once);
    });
  });

  describe('merge import of a file exported without recordings', () => {
    async function omitFile() {
      const world = await seedRichData(db);
      const file = await exportFile({ recordings: 'omit' });
      // The file was exported on another device that has the same rows but no clips.
      expect(file.recordingsIncluded).toBe(false);
      expect(file.recordingsOmitted).toBe(3);
      expect(file.recordings).toEqual([]);
      expect(JSON.stringify(file)).not.toContain('recordingId');
      return { world, file };
    }
    const referencedClips = async () => ({
      story: (await db.stories.toArray())[0].pages[0].recordingId,
      talk: (await db.talkBoards.toArray())[0].cells[0]?.recordingId,
      scale: (await db.scales.toArray())[0].levels[0].recordingId,
      stored: await db.recordings.count(),
    });

    it('keeps the local clips while the local rows win', async () => {
      const { world, file } = await omitFile();
      await backups.importBackup(asBlob(file), 'merge');
      expect(await referencedClips()).toEqual({ ...world.clips, stored: 3 });
      await assertIntegrity(db);
    });

    it('[B-1] a newer row from a recordings-omitted file keeps the local clips of that row', async () => {
      const { world, file } = await omitFile();
      editedLater(file, ['stories', 'talkBoards', 'scales']);

      await backups.importBackup(asBlob(file), 'merge');

      await assertIntegrity(db);
      expect(await referencedClips()).toEqual({ ...world.clips, stored: 3 });
    });

    it('[B-1] a clip is not kept on a row whose words changed, and it is not deleted on the spot', async () => {
      const { world, file } = await omitFile();
      editedLater(file, ['stories', 'talkBoards', 'scales']);
      file.stories[0].pages[0].text = 'Зовсім інший текст';
      file.talkBoards[0].cells[0]!.label = 'інше слово';
      file.scales[0].levels[0].label = 'Інша назва';

      await backups.importBackup(asBlob(file), 'merge');

      // The new words would be voiced by the old recording, so no row keeps its clip. The file
      // says nothing about recordings, so none is deleted now: the start-up sweep removes them.
      expect(await referencedClips()).toEqual({
        story: undefined,
        talk: undefined,
        scale: undefined,
        stored: 3,
      });
      await assertIntegrity(db, { allowOrphanRecordings: true });
      const swept = await recordings.sweepOrphans(Date.now() + 25 * 60 * 60 * 1000);
      expect(swept.sort()).toEqual(Object.values(world.clips).sort());
      await assertIntegrity(db);
    });

    it('a file that does carry recordings still removes a clip its newer row dropped', async () => {
      const { world } = await omitFile();
      const full = await exportFile();
      editedLater(full, ['stories']);
      delete full.stories[0].pages[0].recordingId;

      await backups.importBackup(asBlob(full), 'merge');

      expect((await db.stories.toArray())[0].pages[0].recordingId).toBeUndefined();
      expect(await recordings.get(world.clips.story)).toBeUndefined();
      await assertIntegrity(db);
    });
  });

  describe('import prunes dangling symbol ids, except on talk cells', () => {
    async function fileWithoutSymbols() {
      await seedRichData(db, { favourites: true });
      const file = await exportFile();
      file.symbols = [];
      return file;
    }

    it('passports and keyring sets lose the missing pictures (they keep their texts)', async () => {
      const file = await fileWithoutSymbols();
      await backups.importBackup(asBlob(file), 'replace');
      const refs = await symbolRefs();
      expect(refs.filter((ref) => ref.owner.startsWith('passport'))).toEqual([]);
      expect(refs.filter((ref) => ref.owner.startsWith('keyring'))).toEqual([]);
      expect((await db.keyringSets.toArray())[0].cards.map((card) => card.label)).toEqual([
        'фото',
        'м’яч',
        'без картинки',
      ]);
    });

    it.each(['replace', 'merge'] as const)(
      'a symbol missing from the file but present on this device is fine (%s)',
      async (mode) => {
        const file = await fileWithoutSymbols();
        const keep = await db.symbols.toArray();
        await backups.clearAll();
        await db.symbols.bulkPut(keep);
        await backups.importBackup(asBlob(file), mode);
        // «replace» clears the library first, so the symbols are gone; merge keeps them.
        if (mode === 'merge') await assertIntegrity(db);
        else expect(await db.symbols.count()).toBe(0);
      },
    );

    /** Everything that names a picture, except talk cells (those keep a missing one on purpose). */
    const refsExceptTalk = async () =>
      (await symbolRefs()).filter((ref) => ref.owner !== 'talk cell');

    it('[B-2] replace import drops symbol ids of boards, stories, scales and profiles that the file lacks', async () => {
      const file = await fileWithoutSymbols();
      await backups.importBackup(asBlob(file), 'replace');
      await assertIntegrity(db);
      expect(await refsExceptTalk()).toEqual([]);
      // Texts, labels and the board's other settings survive; a token shape falls back to a star.
      expect((await db.stories.toArray())[0].pages[0].text).toBeTruthy();
      expect((await db.boards.toArray()).find((b) => b.type === 'token')?.style.tokenShape).toBe(
        'star',
      );
    });

    it('[B-2] a talk cell whose picture is missing keeps its label, group and recording (replace)', async () => {
      const file = await fileWithoutSymbols();
      const [first, second] = file.talkBoards[0].cells;
      expect(first?.recordingId).toBeTruthy();
      await backups.importBackup(asBlob(file), 'replace');
      await assertIntegrity(db);
      const cells = (await db.talkBoards.toArray())[0].cells;
      // The picture id stays (the model needs one); nothing resolves it, so only the label shows.
      expect(cells[0]).toEqual(first);
      expect(cells[1]).toEqual(second);
      expect(await db.symbols.count()).toBe(0);
      // All three clips (the talk cell's, a story page's, a scale level's) are restored.
      expect(await db.recordings.count()).toBe(3);
      expect(await db.recordings.get(first!.recordingId!)).toBeDefined();
    });

    it('[B-2] merge import drops symbol ids that neither the file nor this device has', async () => {
      const file = await fileWithoutSymbols();
      await backups.clearAll();
      await backups.importBackup(asBlob(file), 'merge');
      await assertIntegrity(db);
      expect(await refsExceptTalk()).toEqual([]);
      // A talk cell keeps its label and its recording.
      const cells = (await db.talkBoards.toArray())[0].cells;
      expect(cells[0]).toMatchObject({ label: 'фото', symbolId: PHOTO_ID });
      expect(cells[0]?.recordingId).toBeTruthy();
      expect(await db.recordings.get(cells[0]!.recordingId!)).toBeDefined();
    });

    it('[B-2] the preview counts the clips that the import then restores', async () => {
      const file = await fileWithoutSymbols();
      const preview = await backups.inspectBackup(asBlob(file));
      await backups.importBackup(asBlob(file), 'replace');
      expect(preview.recordings).toBe(3);
      expect(await db.recordings.count()).toBe(preview.recordings);
    });

    it('[B-2] merge import keeps a pictogram the file lacks but this device has', async () => {
      const file = await fileWithoutSymbols();
      await backups.clearAll();
      await db.symbols.put(pictogramRecord());
      await backups.importBackup(asBlob(file), 'merge');
      await assertIntegrity(db);
      const refs = await symbolRefs();
      expect(ownersOf(refs, PICTOGRAM_ID)).toContain('board item');
      // The photo came only from the file's id space: it is not bound to anything local. Only a
      // talk cell still names it, and nothing resolves it.
      expect(ownersOf(refs, PHOTO_ID)).toEqual(['talk cell']);
      expect(await db.symbols.get(PHOTO_ID)).toBeUndefined();
    });

    it('[B-2] pruning does not change the revision of the rows it cleans', async () => {
      await seedRichData(db, { favourites: true });
      const file = await exportFile();
      file.symbols = [];
      const revisions = file.boards.map((board) => board.updatedAt);
      await backups.importBackup(asBlob(file), 'replace');
      expect((await db.boards.toArray()).map((board) => board.updatedAt).sort()).toEqual(
        revisions.sort(),
      );
    });
  });

  describe('files that must be rejected without touching existing data', () => {
    async function validText() {
      await seedRichData(db, { favourites: true });
      return JSON.stringify(await exportFile());
    }
    const cases: [string, (text: string) => string][] = [
      ['truncated in the middle', (text) => text.slice(0, Math.floor(text.length / 2))],
      ['truncated by one character', (text) => text.slice(0, -1)],
      ['empty', () => ''],
      ['not JSON', () => 'це не резервна копія'],
      ['JSON null', () => 'null'],
      ['a JSON array', () => '[]'],
      ['another app', (text) => text.replace('"visual-supports-ua"', '"other-app"')],
      ['schema 0', (text) => text.replace(/"schemaVersion":\d+/, '"schemaVersion":0')],
      [
        'a newer schema',
        (text) =>
          text.replace(/"schemaVersion":\d+/, `"schemaVersion":${BACKUP_SCHEMA_VERSION + 1}`),
      ],
      [
        'a text schema number',
        (text) => text.replace(/"schemaVersion":\d+/, '"schemaVersion":"9"'),
      ],
      [
        'a fractional schema number',
        (text) => text.replace(/"schemaVersion":\d+/, '"schemaVersion":8.5'),
      ],
      ['boards: null', (text) => JSON.stringify({ ...JSON.parse(text), boards: null })],
      [
        'no profiles list',
        (text) => JSON.stringify({ ...JSON.parse(text), childProfiles: undefined }),
      ],
      ['settings: null', (text) => JSON.stringify({ ...JSON.parse(text), settings: null })],
      [
        'an unreadable export time',
        (text) => JSON.stringify({ ...JSON.parse(text), exportedAt: 'вчора' }),
      ],
      [
        'a symbol whose image is not text',
        (text) => {
          const file = JSON.parse(text);
          file.symbols[0].imageBase64 = 42;
          return JSON.stringify(file);
        },
      ],
      [
        'two boards with one id',
        (text) => {
          const file: BackupFile = JSON.parse(text);
          file.boards.push({ ...file.boards[0] });
          return JSON.stringify(file);
        },
      ],
    ];

    it.each(cases)('%s', async (_label, damage) => {
      const bad = damage(await validText());
      const before = await snapshot(db);
      for (const mode of ['merge', 'replace'] as const) {
        await expect(backups.importBackup(new Blob([bad]), mode)).rejects.toThrow();
        expect(await snapshot(db)).toEqual(before);
      }
      await expect(backups.inspectBackup(new Blob([bad]))).rejects.toThrow();
      await assertIntegrity(db);
    });
  });

  describe('upgrading a database created by the first app version', () => {
    it('keeps every row, builds the later tables and keeps the old indexes working', async () => {
      const name = 'upgrade-' + newId();
      const first = new Dexie(name);
      first.version(1).stores({
        symbols: 'id, source, labelUk, *keywords, favourite, lastUsedAt',
        boards: 'id, type, updatedAt, childProfileId',
        childProfiles: 'id',
        settings: 'id',
      });
      const picture = {
        id: 'photo:old',
        source: 'photo',
        sourceId: '',
        labelUk: 'фото',
        keywords: ['фото', 'старе'],
        attribution: '',
        imageBlob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
      };
      const profile = {
        id: 'profile',
        displayName: 'Лев',
        favouriteRewardSymbolIds: ['photo:old'],
        preferredSymbolSize: 'M',
        boardColor: '#ffffff',
      };
      const board = {
        id: 'board',
        type: 'firstThen',
        title: 'Спочатку / Потім',
        items: [
          { symbolId: 'photo:old', done: false, heading: 'Спочатку' },
          { symbolId: null, done: false, heading: 'Потім' },
        ],
        style: {
          fontFamily: 'Nunito',
          letterCase: 'asTyped',
          labelPosition: 'below',
          symbolSize: 'M',
          boardColor: '#ffffff',
          highContrast: false,
        },
        childProfileId: 'profile',
        createdAt: 1,
        updatedAt: 2,
      };
      const settings = { id: 'app', fontFamily: 'Nunito', pageMarginMm: 10 };
      await first.table('symbols').put(picture);
      await first.table('childProfiles').put(profile);
      await first.table('boards').put(board);
      await first.table('settings').put(settings);
      first.close();

      const upgraded = new AppDb(name);
      try {
        await upgraded.open();
        expect(upgraded.tables.map((table) => table.name).sort()).toEqual([
          'boards',
          'childProfiles',
          'keyringSets',
          'passports',
          'recordings',
          'scales',
          'settings',
          'stories',
          'symbols',
          'talkBoards',
          'voiceClips',
          'worksheets',
        ]);
        expect(await upgraded.boards.toArray()).toEqual([board]);
        expect(await upgraded.childProfiles.toArray()).toEqual([profile]);
        expect(await upgraded.settings.toArray()).toEqual([settings]);
        const [kept] = await upgraded.symbols.toArray();
        expect({ ...kept, imageBlob: undefined }).toEqual({ ...picture, imageBlob: undefined });
        expect(kept.imageBlob?.size).toBe(3);
        // The version-1 indexes still answer queries, including the multi-entry one.
        expect(await upgraded.boards.where('childProfileId').equals('profile').count()).toBe(1);
        expect(await upgraded.symbols.where('keywords').equals('старе').count()).toBe(1);
        await assertIntegrity(upgraded);
        // The tables added later are usable, and an older row can be referenced from them.
        await upgraded.keyringSets.add({
          id: 'set',
          title: 'Набір',
          cards: [{ id: 'card', symbolId: 'photo:old', label: 'фото' }],
          size: 'M',
          labelPosition: 'below',
          letterCase: 'asTyped',
          fontFamily: 'Nunito',
          holeCorner: 'tl',
          rounded: true,
          sides: 'single',
          createdAt: 1,
          updatedAt: 1,
        });
        await assertIntegrity(upgraded);
      } finally {
        upgraded.close();
        await Dexie.delete(name);
      }
    });
  });
});
