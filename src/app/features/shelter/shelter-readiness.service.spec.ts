import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../../core/db';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { setupTestDb } from '../../core/services/test-db';
import { StorageHealthService } from '../../core/services/storage-health.service';
import { VoiceDownloadService } from '../../core/services/voice-download.service';
import { VOCABULARY_LOADER } from '../../core/services/vocabulary.service';
import { ShelterPackService } from '../../core/services/shelter-pack.service';
import { ShelterPackBuilder } from './shelter-pack-builder';
import { ShelterReadiness } from './shelter-readiness.service';
import { shelterVoiceTexts } from './shelter-readiness';

// Dexie captures the Blob constructor at module load (see symbol-library.service.spec).
await vi.hoisted(async () => {
  vi.stubGlobal('Blob', (await new Response().blob()).constructor);
});

describe('ShelterReadiness', () => {
  let db: AppDb;
  let fetchImageBlob: ReturnType<typeof vi.fn>;
  const voice = {
    controlled: signal(true),
    filesForTexts: vi.fn(),
    missingOf: vi.fn(),
    fetchFiles: vi.fn(),
  };
  const requestPersistence = vi.fn(async () => true);
  let online = true;

  const packSymbols = async () => {
    const pack = (await TestBed.inject(ShelterPackService).read())!;
    const talk = await db.talkBoards.get(pack.talkBoardId!);
    const scale = await db.scales.get(pack.scaleId!);
    return [
      ...new Set([
        ...talk!.cells.flatMap((cell) => (cell ? [cell.symbolId] : [])),
        ...scale!.levels.map((level) => level.symbolId!),
      ]),
    ];
  };
  const withoutImage = async (ids: string[]) =>
    (await db.symbols.bulkGet(ids)).filter((record) => record && !record.imageBlob).length;

  beforeEach(async () => {
    online = true;
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
    voice.controlled.set(true);
    voice.filesForTexts.mockReset().mockImplementation(async (texts: Iterable<string>) => ({
      files: [...new Set([...texts].map((text) => `${text.length}.mp3`))],
      unvoiced: [],
    }));
    voice.missingOf.mockReset().mockResolvedValue({ checked: true, missing: [] });
    voice.fetchFiles.mockReset().mockResolvedValue({ checked: true, missing: [] });
    requestPersistence.mockClear();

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
        { provide: VoiceDownloadService, useValue: voice },
        { provide: StorageHealthService, useValue: { requestPersistence } },
      ],
    });
    await TestBed.inject(ShelterPackBuilder).createAll();
    // The talk board and the scale start with addresses only; the schedule and stories have images.
    fetchImageBlob.mockClear();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  it('counts the pictures that have no image yet', async () => {
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.check();
    const missing = await withoutImage(await packSymbols());
    expect(missing).toBeGreaterThan(0);
    expect(readiness.status()).toEqual({ kind: 'incomplete', count: missing });
    // Looking never uses the network.
    expect(fetchImageBlob).not.toHaveBeenCalled();
    expect(voice.fetchFiles).not.toHaveBeenCalled();
  });

  it('stores the missing images and voice files, then says it is ready', async () => {
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(await withoutImage(await packSymbols())).toBe(0);
    expect(fetchImageBlob).toHaveBeenCalled();
    expect(voice.fetchFiles).toHaveBeenCalledTimes(1);
    expect(readiness.status()).toEqual({ kind: 'ready' });
    expect(readiness.phase()).toBe('done');
    expect(requestPersistence).toHaveBeenCalled();
  });

  it("asks only for the files of the pack's own texts, not the dictionary", async () => {
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    const asked = voice.filesForTexts.mock.calls[0][0] as string[];
    const pack = (await TestBed.inject(ShelterPackService).read())!;
    const items = {
      talk: (await db.talkBoards.get(pack.talkBoardId!))!,
      scale: (await db.scales.get(pack.scaleId!))!,
      stories: await Promise.all(pack.storyIds!.map(async (id) => (await db.stories.get(id))!)),
    };
    expect(asked).toEqual(shelterVoiceTexts(items));
    expect(asked).toContain('Я тримаю дорослого за руку й дихаю повільно.');
    expect(asked).toContain('допоможи');
    expect(asked.length).toBeLessThan(300);
  });

  it('uses no network when the device is offline: it only reports what is stored', async () => {
    online = false;
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(fetchImageBlob).not.toHaveBeenCalled();
    expect(voice.fetchFiles).not.toHaveBeenCalled();
    expect(voice.missingOf).toHaveBeenCalled();
    expect(readiness.status()?.kind).toBe('incomplete');
  });

  it('keeps going when a picture cannot be fetched, and succeeds on «Спробувати ще»', async () => {
    const readiness = TestBed.inject(ShelterReadiness);
    fetchImageBlob.mockRejectedValue(new Error('offline'));
    await readiness.prepare();
    const missing = await withoutImage(await packSymbols());
    expect(missing).toBeGreaterThan(0);
    expect(readiness.status()).toEqual({ kind: 'incomplete', count: missing });
    fetchImageBlob.mockImplementation(async () => new Blob(['png'], { type: 'image/png' }));
    await readiness.prepare();
    expect(readiness.status()).toEqual({ kind: 'ready' });
  });

  it('is not ready while voice files are missing', async () => {
    voice.fetchFiles.mockResolvedValue({ checked: true, missing: ['a.mp3', 'b.mp3'] });
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(readiness.status()).toEqual({ kind: 'incomplete', count: 2 });
  });

  it('does not fail when the voice list cannot be read: the status says it is not saved', async () => {
    voice.filesForTexts.mockResolvedValue(undefined);
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(readiness.status()?.kind).toBe('incomplete');
  });

  it('says so, without «ready», when no service worker keeps voices yet', async () => {
    voice.controlled.set(false);
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(readiness.status()).toEqual({ kind: 'no-worker' });
    expect(voice.filesForTexts).not.toHaveBeenCalled();
  });

  it('does not count a picture that was deleted: nothing can be stored for it', async () => {
    const ids = await packSymbols();
    await db.symbols.bulkDelete(ids);
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(readiness.status()).toEqual({ kind: 'ready' });
  });

  it('is not ready while a spoken text has no voice file and no recording', async () => {
    voice.filesForTexts.mockImplementation(async (texts: Iterable<string>) => ({
      files: [],
      unvoiced: [...texts].slice(0, 2),
    }));
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(readiness.status()).toEqual({ kind: 'device-voice', count: 2 });
  });

  it("does not count a text that the teacher's own recording speaks", async () => {
    const pack = (await TestBed.inject(ShelterPackService).read())!;
    const talk = (await db.talkBoards.get(pack.talkBoardId!))!;
    const first = talk.cells.find((cell) => cell?.label.trim())!;
    await db.talkBoards.put({
      ...talk,
      cells: talk.cells.map((cell) => (cell === first ? { ...cell, recordingId: 'rec' } : cell)),
    });
    voice.filesForTexts.mockImplementation(async () => ({
      files: [],
      unvoiced: [first!.label],
    }));
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(readiness.status()).toEqual({ kind: 'ready' });
  });

  it('never keeps an earlier «ready» when a later check fails, and says what went wrong', async () => {
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(readiness.status()).toEqual({ kind: 'ready' });
    vi.spyOn(db.settings, 'get').mockRejectedValue(new DOMException('closed', 'InvalidStateError'));
    await readiness.check();
    expect(readiness.status()).toBeUndefined();
    expect(readiness.error()).toContain('Сховище браузера зараз недоступне');
    // A good pass clears it again.
    vi.restoreAllMocks();
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
    await readiness.check();
    expect(readiness.error()).toBe('');
    expect(readiness.status()).toEqual({ kind: 'ready' });
  });

  it('tells a full disk apart from a missing picture while storing images', async () => {
    const full = new DOMException('full', 'QuotaExceededError');
    vi.spyOn(db.symbols, 'update').mockRejectedValue(full);
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(readiness.error()).toContain('закінчилося місце');
    expect(readiness.status()?.kind).toBe('incomplete');
    // A plain network failure is only «missing», with no message of its own.
    vi.restoreAllMocks();
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
    fetchImageBlob.mockRejectedValue(new Error('offline'));
    await readiness.prepare();
    expect(readiness.error()).toBe('');
  });

  it('runs one pass for a burst of triggers, plus one more for what came in meanwhile', async () => {
    const readiness = TestBed.inject(ShelterReadiness);
    await Promise.all([readiness.prepare(), readiness.prepare(), readiness.prepare()]);
    // The first pass and one queued pass; a later trigger never starts a third.
    expect(voice.fetchFiles.mock.calls.length).toBeLessThanOrEqual(2);
    expect(readiness.status()).toEqual({ kind: 'ready' });
  });
});
