import { TestBed } from '@angular/core/testing';
import type { RecordingRecord } from '../recording';
import type { AppDb } from '../db';
import { backupSchemaVersionFor, type BackupFile, type Story, type StoryPage } from '../models';
import { BackupService } from './backup.service';
import { RecordingRepository } from './recording-repository';
import { SymbolLibraryService } from './symbol-library.service';
import { StoryConflictError, StoryRepository } from './story-repository';
import { TalkBoardRepository } from './talk-board-repository';
import { setupTestDb } from './test-db';

/** Teacher recordings on story pages: ownership, clean-up, failed saves and backups. */
describe('story page recordings', () => {
  let db: AppDb;
  let backups: BackupService;
  let recordings: RecordingRepository;
  let stories: StoryRepository;
  let talk: TalkBoardRepository;

  const withoutClip = (page: StoryPage): StoryPage => ({
    symbolIds: page.symbolIds,
    text: page.text,
  });
  const webmBytes = (size = 1500) => {
    const bytes = new Uint8Array(size);
    bytes.set([0x1a, 0x45, 0xdf, 0xa3]);
    return bytes;
  };
  const toBase64 = (bytes: Uint8Array) =>
    btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
  const audio = (size = 1500) => new Blob([webmBytes(size)], { type: 'audio/webm;codecs=opus' });
  const backupClip = (id: string, bytes = webmBytes()) => ({
    id,
    mimeType: 'audio/webm',
    durationMs: 1000,
    createdAt: 1,
    audioBase64: 'data:audio/webm;base64,' + toBase64(bytes),
  });
  /** The picture the talk cells below refer to; imports drop ids of pictures they do not have. */
  const cellSymbol = {
    id: 's',
    source: 'arasaac' as const,
    sourceId: 's',
    labelUk: 'мама',
    keywords: [],
    attribution: '',
  };
  const file = (patch: Partial<BackupFile>) =>
    new Blob(
      [
        JSON.stringify({
          app: 'visual-supports-ua',
          schemaVersion: 7,
          exportedAt: '2026-12-13T00:00:00.000Z',
          symbols: [cellSymbol],
          boards: [],
          stories: [],
          talkBoards: [],
          scales: [],
          childProfiles: [],
          recordings: [],
          ...patch,
        }),
      ],
      { type: 'application/json' },
    );

  /** A story whose pages carry the given recordings (`undefined` = page without one). */
  async function storyWith(...clips: (string | undefined)[]): Promise<Story> {
    return stories.create({}, (draft) => ({
      ...draft,
      pages: clips.map((recordingId, i) => ({
        symbolIds: [],
        text: `Сторінка ${i + 1}`,
        ...(recordingId ? { recordingId } : {}),
      })),
    }));
  }

  beforeEach(async () => {
    // fake-indexeddb uses Node's structuredClone, which only preserves native Blobs.
    vi.stubGlobal('Blob', (await new Response().blob()).constructor);
    db = setupTestDb();
    await db.symbols.put(cellSymbol);
    backups = TestBed.inject(BackupService);
    recordings = TestBed.inject(RecordingRepository);
    stories = TestBed.inject(StoryRepository);
    talk = TestBed.inject(TalkBoardRepository);
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await db.delete();
  });

  describe('ownership and clean-up', () => {
    it('keeps the recording id on saved pages, and on a duplicate', async () => {
      const clip = await recordings.add(audio(), 10);
      const story = await storyWith(clip, undefined);
      const saved = await stories.save(story);
      expect(saved.pages.map((page) => page.recordingId)).toEqual([clip, undefined]);
      expect('recordingId' in saved.pages[1]).toBe(false);
      const copy = await stories.duplicate(story.id);
      expect(copy.pages[0].recordingId).toBe(clip);
    });

    it('a save that clears a page recording deletes it in the same step', async () => {
      const clip = await recordings.add(audio(), 10);
      const story = await storyWith(clip);
      const bare = withoutClip(story.pages[0]);
      await stories.save({ ...story, pages: [bare] });
      expect(await recordings.get(clip)).toBeUndefined();
    });

    it('a save that replaces a recording deletes the old one only', async () => {
      const old = await recordings.add(audio(), 10);
      const next = await recordings.add(audio(1700), 10);
      const story = await storyWith(old);
      await stories.save({ ...story, pages: [{ ...story.pages[0], recordingId: next }] });
      expect(await recordings.get(old)).toBeUndefined();
      expect(await recordings.get(next)).toBeDefined();
    });

    it('removing a page deletes its recording but keeps the others', async () => {
      const a = await recordings.add(audio(), 10);
      const b = await recordings.add(audio(1700), 10);
      const story = await storyWith(a, b);
      await stories.save({ ...story, pages: [story.pages[1]] });
      expect(await recordings.get(a)).toBeUndefined();
      expect(await recordings.get(b)).toBeDefined();
    });

    it('moving a page moves its recording with it and deletes nothing', async () => {
      const a = await recordings.add(audio(), 10);
      const b = await recordings.add(audio(1700), 10);
      const story = await storyWith(a, b);
      const saved = await stories.save({ ...story, pages: [story.pages[1], story.pages[0]] });
      expect(saved.pages.map((page) => page.recordingId)).toEqual([b, a]);
      expect(await db.recordings.count()).toBe(2);
    });

    it.each([true, false])(
      'undo restores audio without leaving persistent orphans (shared: %s)',
      async (shared) => {
        const drafts = new Map<string, RecordingRecord>();
        const clip = await recordings.add(audio(), 10);
        const story = await storyWith(clip);
        const copy = shared ? await stories.duplicate(story.id) : undefined;
        const read = vi.spyOn(db.recordings, 'bulkGet');
        const cleared = await stories.save(
          { ...story, pages: [withoutClip(story.pages[0])] },
          story.updatedAt,
          { drafts },
        );
        // Safari cannot store a Blob again once the record it was read from is deleted.
        const [stored] = (await read.mock.results[0].value) as RecordingRecord[];
        expect(drafts.get(clip)!.blob).not.toBe(stored.blob);
        read.mockRestore();
        if (copy) {
          expect(await recordings.get(clip)).toBeDefined();
          await stories.delete(copy.id);
        }
        expect(await recordings.get(clip)).toBeUndefined();
        const restored = await stories.save({ ...cleared, pages: story.pages }, cleared.updatedAt, {
          drafts,
        });
        expect(restored.pages[0].recordingId).toBe(clip);
        expect((await recordings.get(clip))?.blob.size).toBe(1500);
      },
    );

    it('commits a staged recording only with its story and supports retry after a failed write', async () => {
      const drafts = new Map<string, RecordingRecord>();
      const old = await recordings.add(audio(), 10);
      const story = await storyWith(old);
      const id = await recordings.add(audio(1700), 10, drafts);
      const next = { ...story, pages: [{ ...story.pages[0], recordingId: id }] };
      expect(await recordings.get(id)).toBeUndefined();
      vi.spyOn(db.stories, 'put').mockRejectedValueOnce(new Error('disk full'));
      await expect(stories.save(next, story.updatedAt, { drafts })).rejects.toThrow('disk full');
      expect(await recordings.get(id)).toBeUndefined();
      expect(await recordings.get(old)).toBeDefined();
      await stories.save(next, story.updatedAt, { drafts });
      expect((await recordings.get(id))?.blob.size).toBe(1700);
      expect(await recordings.get(old)).toBeUndefined();
    });

    it('deleting a story deletes the recordings only it uses', async () => {
      const solo = await recordings.add(audio(), 10);
      const loose = await recordings.add(audio(1700), 10);
      const story = await storyWith(solo);
      await stories.delete(story.id);
      expect(await recordings.get(solo)).toBeUndefined();
      expect(await recordings.get(loose)).toBeDefined();
    });

    it('a recording shared with another story, a duplicate or a talk board survives deletion', async () => {
      const clip = await recordings.add(audio(), 10);
      const story = await storyWith(clip);
      const copy = await stories.duplicate(story.id);
      await stories.delete(story.id);
      expect(await recordings.get(clip)).toBeDefined();
      const board = await talk.create('Дошка', [{ symbolId: 's', label: 'а', recordingId: clip }]);
      await stories.delete(copy.id);
      expect(await recordings.get(clip)).toBeDefined();
      await talk.delete(board.id);
      expect(await recordings.get(clip)).toBeUndefined();
    });

    it('a talk board holding the clip keeps it when the story clears the page', async () => {
      const clip = await recordings.add(audio(), 10);
      await talk.create('Дошка', [{ symbolId: 's', label: 'а', recordingId: clip }]);
      const story = await storyWith(clip);
      const bare = withoutClip(story.pages[0]);
      await stories.save({ ...story, pages: [bare] });
      expect(await recordings.get(clip)).toBeDefined();
    });

    it('deleteUnreferenced never deletes a clip a story page uses', async () => {
      const clip = await recordings.add(audio(), 10);
      const loose = await recordings.add(audio(1700), 10);
      await storyWith(clip);
      await recordings.deleteUnreferenced([clip, loose]);
      expect(await recordings.get(clip)).toBeDefined();
      expect(await recordings.get(loose)).toBeUndefined();
    });

    it('renaming keeps the recordings', async () => {
      const clip = await recordings.add(audio(), 10);
      const story = await storyWith(clip);
      const renamed = await stories.rename(story.id, 'Нова назва');
      expect(renamed.pages[0].recordingId).toBe(clip);
      expect(await recordings.get(clip)).toBeDefined();
    });

    it('clearing a symbol from a page leaves the page recording alone', async () => {
      const clip = await recordings.add(audio(), 10);
      await db.symbols.add({
        id: 'sym',
        source: 'arasaac',
        sourceId: '1',
        labelUk: 'а',
        keywords: [],
        attribution: '',
      });
      const story = await stories.create({}, (draft) => ({
        ...draft,
        pages: [{ symbolIds: ['sym'], text: 'Текст', recordingId: clip }],
      }));
      await TestBed.inject(SymbolLibraryService).deleteSafely('sym', {
        confirmedStoryIds: [story.id],
      });
      const stored = await stories.get(story.id);
      expect(stored?.pages[0]).toEqual({ symbolIds: [], text: 'Текст', recordingId: clip });
      expect(await recordings.get(clip)).toBeDefined();
    });
  });

  describe('a failed save never loses the old clip', () => {
    it('keeps it when the title is invalid', async () => {
      const old = await recordings.add(audio(), 10);
      const next = await recordings.add(audio(1700), 10);
      const story = await storyWith(old);
      await expect(
        stories.save({ ...story, title: '  ', pages: [{ ...story.pages[0], recordingId: next }] }),
      ).rejects.toThrow('назву');
      expect(await recordings.get(old)).toBeDefined();
      expect(await recordings.get(next)).toBeDefined();
      expect((await stories.get(story.id))?.pages[0].recordingId).toBe(old);
    });

    it('keeps it when another tab changed the story first', async () => {
      const old = await recordings.add(audio(), 10);
      const story = await storyWith(old);
      await stories.save({ ...story, title: 'Інша вкладка' });
      const bare = withoutClip(story.pages[0]);
      await expect(stories.save({ ...story, pages: [bare] })).rejects.toBeInstanceOf(
        StoryConflictError,
      );
      expect(await recordings.get(old)).toBeDefined();
    });

    it('keeps it when the story write itself fails', async () => {
      const old = await recordings.add(audio(), 10);
      const story = await storyWith(old);
      const bare = withoutClip(story.pages[0]);
      vi.spyOn(db.stories, 'put').mockRejectedValueOnce(new Error('disk full'));
      await expect(stories.save({ ...story, pages: [bare] })).rejects.toThrow('disk full');
      expect(await recordings.get(old)).toBeDefined();
      expect((await stories.get(story.id))?.pages[0].recordingId).toBe(old);
    });

    it('keeps it when the clean-up step fails, because the save is rolled back', async () => {
      const old = await recordings.add(audio(), 10);
      const story = await storyWith(old);
      const bare = withoutClip(story.pages[0]);
      vi.spyOn(db.recordings, 'bulkDelete').mockRejectedValueOnce(new Error('boom'));
      await expect(stories.save({ ...story, pages: [bare] })).rejects.toThrow('boom');
      expect(await recordings.get(old)).toBeDefined();
      expect((await stories.get(story.id))?.pages[0].recordingId).toBe(old);
    });

    it('drops a reference to a recording that no longer exists instead of saving a dangling id', async () => {
      const clip = await recordings.add(audio(), 10);
      const story = await storyWith(undefined);
      await recordings.delete(clip);
      const saved = await stories.save({
        ...story,
        pages: [{ ...story.pages[0], recordingId: clip }],
      });
      expect('recordingId' in saved.pages[0]).toBe(false);
    });
  });

  describe('backup', () => {
    it('round-trips story recordings and the auto-read setting', async () => {
      const clip = await recordings.add(audio(), 1234);
      const story = await storyWith(clip, undefined);
      await stories.save({ ...story, autoRead: true });
      const exported = await backups.exportBackup();
      const json: BackupFile = JSON.parse(await exported.text());
      expect(json.schemaVersion).toBe(7);
      expect(json.recordings?.map((item) => item.id)).toEqual([clip]);
      expect(json.stories[0].autoRead).toBe(true);
      expect(await backups.inspectBackup(exported)).toMatchObject({ recordings: 1, stories: 1 });

      await backups.clearAll();
      await backups.importBackup(exported, 'replace');
      const restored = await stories.get(story.id);
      expect(restored?.autoRead).toBe(true);
      expect(restored?.pages.map((page) => page.recordingId)).toEqual([clip, undefined]);
      expect((await recordings.get(clip))?.blob.size).toBe(1500);
    });

    it('does not export a recording no story page uses any more', async () => {
      const clip = await recordings.add(audio(), 10);
      const story = await storyWith(clip);
      const bare = withoutClip(story.pages[0]);
      await stories.save({ ...story, pages: [bare] });
      await recordings.add(audio(1700), 10);
      const json: BackupFile = JSON.parse(await (await backups.exportBackup()).text());
      expect(json.recordings).toEqual([]);
      expect(json.schemaVersion).toBe(5);
    });

    it('keeps the old schema version when no story carries a recording', async () => {
      await storyWith(undefined);
      expect(JSON.parse(await (await backups.exportBackup()).text()).schemaVersion).toBe(5);
      expect(backupSchemaVersionFor([], [{ pages: [{}] }])).toBe(5);
      expect(backupSchemaVersionFor([{ type: 'week' }], [{ pages: [{}] }])).toBe(6);
      expect(backupSchemaVersionFor([{ type: 'week' }], [{ pages: [{ recordingId: 'r' }] }])).toBe(
        7,
      );
    });

    it('an export without recordings strips the page references and the new version', async () => {
      const clip = await recordings.add(audio(), 10);
      await storyWith(clip);
      const json: BackupFile = JSON.parse(
        await (await backups.exportBackup({ recordings: 'omit' })).text(),
      );
      expect(json.recordings).toEqual([]);
      expect(json.recordingsIncluded).toBe(false);
      expect(json.schemaVersion).toBe(5);
      expect(json.stories[0].pages[0]).not.toHaveProperty('recordingId');
    });

    it('drops page references to recordings that are not in the file', async () => {
      const story = await storyWith(undefined);
      await backups.importBackup(
        file({ stories: [{ ...story, pages: [{ ...story.pages[0], recordingId: 'ghost' }] }] }),
        'replace',
      );
      expect((await stories.get(story.id))?.pages[0]).not.toHaveProperty('recordingId');
    });

    it('imports older backups (schema 5 and 6) that have no story recordings', async () => {
      const story = await storyWith(undefined);
      for (const schemaVersion of [5, 6]) {
        await backups.clearAll();
        await backups.importBackup(file({ schemaVersion, stories: [story] }), 'merge');
        expect((await stories.get(story.id))?.pages[0].text).toBe('Сторінка 1');
      }
    });

    it('rejects a page whose recordingId is not a string', async () => {
      const story = await storyWith(undefined);
      const broken = { ...story, pages: [{ ...story.pages[0], recordingId: 5 }] };
      await expect(
        backups.importBackup(file({ stories: [broken as never] }), 'replace'),
      ).rejects.toThrow('пошкоджено');
      const badFlag = { ...story, autoRead: 'yes' };
      await expect(
        backups.importBackup(file({ stories: [badFlag as never] }), 'replace'),
      ).rejects.toThrow('пошкоджено');
    });

    describe('merge import', () => {
      it('takes the recordings of a story it imports, not of one it skips', async () => {
        const clip = await recordings.add(audio(), 10);
        const story = await storyWith(clip);
        const exported = await backups.exportBackup();
        // The local story is newer, so the imported one (and its recording) is skipped.
        await db.recordings.clear();
        await db.stories.put({
          ...story,
          pages: [{ symbolIds: [], text: 'x' }],
          updatedAt: story.updatedAt + 100,
        });
        await backups.importBackup(exported, 'merge');
        expect(await db.recordings.count()).toBe(0);
        await db.stories.clear();
        await backups.importBackup(exported, 'merge');
        expect(await recordings.get(clip)).toBeDefined();
        expect((await stories.get(story.id))?.pages[0].recordingId).toBe(clip);
      });

      it.each([true, false])(
        'remaps the id when the local clip with that id has different bytes (identical: %s)',
        async (identical) => {
          const clip = await recordings.add(audio(), 10);
          const local = await storyWith(clip);
          const bytes = webmBytes();
          if (!identical) bytes[1499] = 123;
          const incoming = file({
            stories: [
              {
                ...local,
                id: 'incoming',
                pages: [{ symbolIds: [], text: 'Чужа', recordingId: clip }],
              },
            ],
            recordings: [backupClip(clip, bytes)],
          });
          await backups.importBackup(incoming, 'merge');
          expect((await stories.get(local.id))?.pages[0].recordingId).toBe(clip);
          const importedId = (await stories.get('incoming'))!.pages[0].recordingId!;
          expect(importedId === clip).toBe(identical);
          expect(await db.recordings.count()).toBe(identical ? 1 : 2);
          expect(
            new Uint8Array(await (await recordings.get(importedId))!.blob.arrayBuffer()),
          ).toEqual(bytes);
          // The local clip's audio is untouched.
          expect(new Uint8Array(await (await recordings.get(clip))!.blob.arrayBuffer())).toEqual(
            webmBytes(),
          );
        },
      );

      it('remaps once for a clip shared by an incoming story page and an incoming talk cell', async () => {
        const clip = await recordings.add(audio(), 10);
        await storyWith(clip);
        const bytes = webmBytes();
        bytes[1499] = 7;
        const board = await talk.create('Дошка');
        await backups.importBackup(
          file({
            stories: [
              {
                ...(await storyWith(undefined)),
                id: 's2',
                pages: [{ symbolIds: [], text: 'т', recordingId: clip }],
              },
            ],
            talkBoards: [
              {
                ...board,
                id: 'tb2',
                cells: [{ symbolId: 's', label: 'а', recordingId: clip }, ...board.cells.slice(1)],
              },
            ],
            recordings: [backupClip(clip, bytes)],
          }),
          'merge',
        );
        const pageClip = (await stories.get('s2'))!.pages[0].recordingId!;
        const cellClip = (await talk.get('tb2'))!.cells[0]!.recordingId!;
        expect(pageClip).not.toBe(clip);
        expect(pageClip).toBe(cellClip);
      });

      it('deletes the clips of a local story the newer imported one replaces', async () => {
        const old = await recordings.add(audio(), 10);
        const local = await storyWith(old);
        const next = await recordings.add(audio(1700), 10);
        const incoming = file({
          stories: [
            {
              ...local,
              title: 'Новіша',
              updatedAt: local.updatedAt + 100,
              pages: [{ symbolIds: [], text: 'нова', recordingId: next }],
            },
          ],
          recordings: [backupClip(next, webmBytes(1700))],
        });
        await db.recordings.delete(next);
        await backups.importBackup(incoming, 'merge');
        expect(await recordings.get(old)).toBeUndefined();
        expect(await recordings.get(next)).toBeDefined();
        expect((await stories.get(local.id))?.pages[0].recordingId).toBe(next);
      });

      it('keeps the old clip when the imported story that replaces it shares it', async () => {
        const clip = await recordings.add(audio(), 10);
        const local = await storyWith(clip);
        const exported = await backups.exportBackup();
        const json: BackupFile = JSON.parse(await exported.text());
        json.stories[0].updatedAt += 100;
        await backups.importBackup(file({ ...json, schemaVersion: 7 }), 'merge');
        expect(await recordings.get(clip)).toBeDefined();
        expect((await stories.get(local.id))?.pages[0].recordingId).toBe(clip);
      });

      it('keeps a replaced local story clip that a talk board also uses', async () => {
        const clip = await recordings.add(audio(), 10);
        await talk.create('Дошка', [{ symbolId: 's', label: 'а', recordingId: clip }]);
        const local = await storyWith(clip);
        await backups.importBackup(
          file({
            stories: [
              {
                ...local,
                updatedAt: local.updatedAt + 100,
                pages: [{ symbolIds: [], text: 'нова' }],
              },
            ],
          }),
          'merge',
        );
        expect(await recordings.get(clip)).toBeDefined();
      });
    });

    it('excludes unreferenced audio from the restore preview and replacement', async () => {
      const story = await storyWith(undefined);
      const incoming = file({
        stories: [{ ...story, pages: [{ ...story.pages[0], recordingId: 'used' }] }],
        recordings: [backupClip('used'), backupClip('unused')],
      });
      expect(await backups.inspectBackup(incoming)).toMatchObject({ recordings: 1 });
      await backups.importBackup(incoming, 'replace');
      expect(await db.recordings.toCollection().primaryKeys()).toEqual(['used']);
    });

    it('replacing everything on import leaves only the imported recordings', async () => {
      const clip = await recordings.add(audio(), 10);
      await storyWith(clip);
      await backups.importBackup(file({}), 'replace');
      expect(await recordings.get(clip)).toBeUndefined();
    });
  });

  it('clear-all removes story recordings with everything else', async () => {
    const clip = await recordings.add(audio(), 10);
    await storyWith(clip);
    await backups.clearAll();
    expect(await db.recordings.count()).toBe(0);
  });
});
