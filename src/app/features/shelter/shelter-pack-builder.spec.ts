import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../../core/db';
import { ArasaacClient, ArasaacTimeoutError } from '../../core/services/arasaac-client';
import { BoardRepository } from '../../core/services/board-repository';
import { ScaleRepository } from '../../core/services/scale-repository';
import { ShelterPackService } from '../../core/services/shelter-pack.service';
import { StoryRepository } from '../../core/services/story-repository';
import { setupTestDb } from '../../core/services/test-db';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { VocabularyService, VOCABULARY_LOADER } from '../../core/services/vocabulary.service';
import { storageErrorKind } from '../../core/storage-errors';
import { SHELTER_SLOTS, shelterSlotId } from '../../core/shelter-pack';
import { SHELTER_LOCK_NAME, ShelterPackBuilder } from './shelter-pack-builder';
import { SHELTER_SCALE_TEMPLATE } from './shelter-data';

// Dexie captures the Blob constructor at module load (see symbol-library.service.spec).
await vi.hoisted(async () => {
  vi.stubGlobal('Blob', (await new Response().blob()).constructor);
});

describe('ShelterPackBuilder', () => {
  let db: AppDb;
  let builder: ShelterPackBuilder;
  let pack: ShelterPackService;
  let fetchImageBlob: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    db = setupTestDb();
    fetchImageBlob = vi.fn(async () => new Blob(['png'], { type: 'image/png' }));
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ArasaacClient,
          useValue: {
            imageUrl: (id: number) => `https://static.arasaac.org/pictograms/${id}/${id}_500.png`,
            fetchImageBlob,
          },
        },
        { provide: VOCABULARY_LOADER, useValue: async () => [] },
      ],
    });
    builder = TestBed.inject(ShelterPackBuilder);
    pack = TestBed.inject(ShelterPackService);
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await db.delete();
  });

  const counts = async () => ({
    boards: await db.boards.count(),
    talk: await db.talkBoards.count(),
    scales: await db.scales.count(),
    stories: await db.stories.count(),
  });

  describe('create', () => {
    it('makes every slot: the schedule, the talk board, the scale and both stories', async () => {
      const result = await builder.createAll();
      expect(result.failed).toEqual([]);
      expect([...result.created]).toEqual([...SHELTER_SLOTS]);
      expect(await counts()).toEqual({ boards: 1, talk: 1, scales: 1, stories: 2 });

      const stored = await pack.read();
      const board = await db.boards.get(stored!.boardId!);
      expect(board?.title).toBe('Укриття під час тривоги');
      expect(board?.items.map((item) => item.label)).toContain('взяти навушники');
      expect((await db.talkBoards.get(stored!.talkBoardId!))?.title).toBe('Укриття');
      const [airRaid, inShelter] = await Promise.all(
        stored!.storyIds!.map((id) => db.stories.get(id)),
      );
      expect(airRaid?.title).toBe('Коли звучить тривога');
      expect(inShelter?.title).toBe('Ми в укритті');
      expect(stored!.storyIds).toHaveLength(2);
    });

    it('asks a stalled ARASAAC only for the first slot, and still makes every slot', async () => {
      const signals: AbortSignal[] = [];
      fetchImageBlob.mockImplementation(async (_url: string, signal: AbortSignal) => {
        if (!signal.aborted) signals.push(signal);
        signal.throwIfAborted();
        throw new ArasaacTimeoutError();
      });
      const result = await builder.createAll();
      expect(result.failed).toEqual([]);
      // Every request that really went out belongs to the schedule: at most one per step.
      const board = await db.boards.get((await pack.read())!.boardId!);
      expect(signals.length).toBeLessThanOrEqual(board!.items.length);
    });

    it('gives the scale its own title and steps, not the ones of «Моя тривога»', async () => {
      await builder.createAll();
      const scale = await db.scales.get((await pack.read())!.scaleId!);
      expect(scale?.title).toBe(SHELTER_SCALE_TEMPLATE.title);
      expect(scale?.title).not.toBe('Моя тривога');
      const steps = scale!.levels.map((level) => level.strategy).join(' ');
      expect(steps).not.toMatch(/куточок|перерв/);
      expect(steps).toMatch(/вдих/);
      expect(steps).toMatch(/за руку/);
      expect(steps).toMatch(/навушники/);
      expect(steps).toMatch(/іграшку/);
      expect(steps).toMatch(/воду/);
    });

    it('stores a pointer as soon as its item exists', async () => {
      const seen: (string | undefined)[] = [];
      const original = pack.setSlot.bind(pack);
      vi.spyOn(pack, 'setSlot').mockImplementation(async (slot, id) => {
        const result = await original(slot, id);
        seen.push(slot);
        // The item the pointer names is already stored when the pointer is.
        expect(await pack.exists(slot, id!)).toBe(true);
        return result;
      });
      await builder.createAll();
      expect(seen).toEqual([...SHELTER_SLOTS]);
    });

    it('keeps what was made when a later slot fails, and reports the failure', async () => {
      const boom = new DOMException('full', 'QuotaExceededError');
      vi.spyOn(TestBed.inject(TalkBoardRepository), 'create').mockRejectedValue(boom);
      const result = await builder.createAll();
      expect([...result.failed]).toEqual(['talk']);
      // Dexie wraps the error of a transaction; the original stays on `inner`.
      expect(storageErrorKind(result.error)).toBe('quota');
      expect([...result.created]).toEqual(['board', 'scale', 'story0', 'story1']);
      const stored = await pack.read();
      expect(stored?.talkBoardId).toBeUndefined();
      expect(await counts()).toEqual({ boards: 1, talk: 0, scales: 1, stories: 2 });
    });
  });

  describe('one transaction for the item and its pointer', () => {
    it('leaves no orphan copy when the pointer cannot be written, and a retry makes just one', async () => {
      const original = pack.update.bind(pack);
      const full = new DOMException('full', 'QuotaExceededError');
      let failures = 1;
      vi.spyOn(pack, 'update').mockImplementation((change) => {
        if (failures-- > 0) return Promise.reject(full);
        return original(change);
      });
      const first = await builder.recreate('scale');
      expect([...first.failed]).toEqual(['scale']);
      expect(storageErrorKind(first.error)).toBe('quota');
      // The scale that was made a moment ago went away with the failed pointer write.
      expect((await counts()).scales).toBe(0);
      expect((await pack.read())?.scaleId).toBeUndefined();

      const second = await builder.recreate('scale');
      expect([...second.created]).toEqual(['scale']);
      expect((await counts()).scales).toBe(1);
      expect(await pack.exists('scale', (await pack.read())!.scaleId!)).toBe(true);
    });

    it('does not overwrite an item another tab chose while this one was getting ready', async () => {
      const mine = await TestBed.inject(ScaleRepository).create({ title: 'Моя шкала' });
      vi.spyOn(TestBed.inject(VocabularyService), 'load').mockImplementation(async () => {
        // «Another tab» picks its own scale while the builder prepares the pack's one.
        await pack.choose('scale', mine.id);
        return [];
      });
      const result = await builder.createAll();
      expect(result.created).not.toContain('scale');
      expect((await pack.read())?.scaleId).toBe(mine.id);
      // Only the teacher's own scale exists: nothing was made and then orphaned.
      expect((await counts()).scales).toBe(1);
    });

    it('does not replace an existing pointer that «Створити знову» finds filled by then', async () => {
      await builder.createAll();
      const board = (await pack.read())!.boardId!;
      await TestBed.inject(BoardRepository).delete(board);
      const other = await TestBed.inject(BoardRepository).create('schedule');
      // Another tab points the slot at a new item just before the commit.
      const original = pack.fillSlot.bind(pack);
      vi.spyOn(pack, 'fillSlot').mockImplementation(async (slot, create, options) => {
        await pack.choose(slot, other.id);
        return original(slot, create, options);
      });
      const result = await builder.recreate('board');
      expect(result.created).toEqual([]);
      expect((await pack.read())?.boardId).toBe(other.id);
      expect((await counts()).boards).toBe(1);
    });
  });

  describe('idempotency', () => {
    it('a second «Створити набір» makes nothing new', async () => {
      await builder.createAll();
      const before = await pack.read();
      const second = await builder.createAll();
      expect(second.created).toEqual([]);
      expect(await pack.read()).toEqual(before);
      expect(await counts()).toEqual({ boards: 1, talk: 1, scales: 1, stories: 2 });
    });

    it('a double click shares one build', async () => {
      const [a, b] = await Promise.all([builder.createAll(), builder.createAll()]);
      expect(a).toBe(b);
      expect(await counts()).toEqual({ boards: 1, talk: 1, scales: 1, stories: 2 });
    });

    it('only fills the slots that are empty', async () => {
      const mine = await TestBed.inject(BoardRepository).create('schedule');
      await pack.choose('board', mine.id);
      const result = await builder.createAll();
      expect([...result.created]).toEqual(['talk', 'scale', 'story0', 'story1']);
      expect((await pack.read())?.boardId).toBe(mine.id);
      expect(await db.boards.count()).toBe(1);
    });

    it('a slot filled by another tab while this one waited is not made twice', async () => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const other = vi.fn(async (_name: string, work: () => Promise<unknown>) => {
        // «Another tab» finishes the schedule before this tab's turn comes.
        await held;
        const board = await TestBed.inject(BoardRepository).create('schedule');
        await pack.setSlot('board', board.id);
        return work();
      });
      vi.stubGlobal('navigator', { ...globalThis.navigator, locks: { request: other } });
      const run = builder.createAll();
      release();
      const result = await run;
      expect(result.created).not.toContain('board');
      expect(await db.boards.count()).toBe(1);
    });
  });

  describe('Web Lock', () => {
    it('builds inside the shelter lock', async () => {
      const request = vi.fn((_name: string, work: () => Promise<unknown>) => work());
      vi.stubGlobal('navigator', { ...globalThis.navigator, locks: { request } });
      await builder.createAll();
      expect(request).toHaveBeenCalledTimes(1);
      expect(request.mock.calls[0][0]).toBe(SHELTER_LOCK_NAME);
    });

    it("two tabs build one after the other, so the second finds the first one's work", async () => {
      // One lock shared by two builders, as two tabs share the browser's lock manager.
      let tail: Promise<unknown> = Promise.resolve();
      const request = (_name: string, work: () => Promise<unknown>) => {
        const run = tail.then(work);
        tail = run.catch(() => undefined);
        return run;
      };
      vi.stubGlobal('navigator', { ...globalThis.navigator, locks: { request } });
      const second = TestBed.runInInjectionContext(() => new ShelterPackBuilderForTab());
      const [a, b] = await Promise.all([builder.createAll(), second.createAll()]);
      expect(a.created.length + b.created.length).toBe(SHELTER_SLOTS.length);
      expect(await counts()).toEqual({ boards: 1, talk: 1, scales: 1, stories: 2 });
    });

    it('still builds where the browser has no Web Locks or refuses them', async () => {
      vi.stubGlobal('navigator', { ...globalThis.navigator, locks: undefined });
      expect((await builder.createAll()).failed).toEqual([]);
      await Promise.all(db.tables.map((table) => table.clear()));
      vi.stubGlobal('navigator', {
        ...globalThis.navigator,
        locks: {
          request: () => Promise.reject(new DOMException('insecure', 'SecurityError')),
        },
      });
      expect((await builder.createAll()).failed).toEqual([]);
      expect((await counts()).boards).toBe(1);
    });
  });

  describe('a deleted item', () => {
    it('shows as a slot that points at nothing, and «Створити знову» makes a new one', async () => {
      await builder.createAll();
      const old = (await pack.read())!.boardId!;
      await TestBed.inject(BoardRepository).delete(old);
      expect(await pack.exists('board', old)).toBe(false);
      // The pointer is kept: the page shows «Видалено» for it.
      expect((await pack.read())?.boardId).toBe(old);

      const result = await builder.recreate('board');
      expect([...result.created]).toEqual(['board']);
      const fresh = (await pack.read())!.boardId!;
      expect(fresh).not.toBe(old);
      expect(await pack.exists('board', fresh)).toBe(true);
      expect(await db.boards.count()).toBe(1);
    });

    it('«Створити знову» does nothing when the item is there', async () => {
      await builder.createAll();
      const before = await pack.read();
      expect((await builder.recreate('scale')).created).toEqual([]);
      expect(await pack.read()).toEqual(before);
      expect((await counts()).scales).toBe(1);
    });

    it('«Створити» fills a slot that was never made, for instance after a failed first run', async () => {
      await builder.createAll();
      await pack.setSlot('story1', undefined);
      expect(shelterSlotId(await pack.read(), 'story1')).toBeUndefined();
      await builder.recreate('story1');
      expect(shelterSlotId(await pack.read(), 'story1')).toBeTruthy();
      // The story whose pointer was removed is still the teacher's: only the slot gets a new one.
      expect((await counts()).stories).toBe(3);
    });

    it('a deleted story is made again from its own template', async () => {
      await builder.createAll();
      const stories = TestBed.inject(StoryRepository);
      const secondId = shelterSlotId(await pack.read(), 'story1')!;
      const title = (await db.stories.get(secondId))!.title;
      await stories.delete(secondId);
      await builder.recreate('story1');
      const fresh = (await db.stories.get(shelterSlotId(await pack.read(), 'story1')!))!;
      expect(fresh.title).toBe(title);
    });
  });

  describe('choose existing', () => {
    it("avoids a duplicate: the teacher's own scale is used and no second one is made", async () => {
      const mine = await TestBed.inject(ScaleRepository).create({ title: 'Моя шкала' });
      expect(await pack.choose('scale', mine.id)).toBe(true);
      await builder.createAll();
      expect((await pack.read())?.scaleId).toBe(mine.id);
      expect((await counts()).scales).toBe(1);
    });
  });
});

/** A second builder, as another tab would have: its own in-tab guard, the same database. */
class ShelterPackBuilderForTab extends ShelterPackBuilder {}
