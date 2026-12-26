import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../../core/db';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { setupTestDb } from '../../core/services/test-db';
import { StorageHealthService } from '../../core/services/storage-health.service';
import { DictionaryAudioService } from '../../core/services/dictionary-audio.service';
import { VOCABULARY_LOADER } from '../../core/services/vocabulary.service';
import { OfflineAppService, type OfflineAppState } from '../../core/services/offline-app.service';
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
  const dictionary = { ready: true, load: vi.fn(async () => undefined), fileFor: vi.fn() };
  const fetchClip = vi.fn();
  const mp3 = (blob = 'ID3voice') =>
    new Response(blob, { headers: { 'content-type': 'audio/mpeg' } });
  const requestPersistence = vi.fn(async () => true);
  const appState = signal<OfflineAppState | undefined>('stored');
  const prepareApp = vi.fn(async () => undefined);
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
    appState.set('stored');
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
    dictionary.ready = true;
    dictionary.fileFor.mockReset().mockImplementation((text: string) => `${text.length}.mp3`);
    fetchClip.mockReset().mockImplementation(() => Promise.resolve(mp3()));
    vi.stubGlobal('fetch', fetchClip);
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
        { provide: DictionaryAudioService, useValue: dictionary },
        { provide: StorageHealthService, useValue: { requestPersistence } },
        { provide: OfflineAppService, useValue: { state: appState, prepare: prepareApp } },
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

  /** The words as if their pictures did not ship with the app, like those of a set of one's own. */
  const useOwnPictures = () =>
    db.symbols.toCollection().modify((record) => {
      record.imageUrl = record.imageUrl!.replace(/(\d+)\/\d+_/, '9$1/9$1_');
    });

  it('does not miss a picture that ships with the app', async () => {
    const readiness = TestBed.inject(ShelterReadiness);
    fetchImageBlob.mockRejectedValue(new Error('offline'));
    await readiness.prepare();
    expect(await withoutImage(await packSymbols())).toBeGreaterThan(0);
    expect(readiness.status()).toEqual({ kind: 'ready' });
  });

  it('misses a picture of a chosen skin, which would wait for a network that hangs', async () => {
    const [id] = await packSymbols();
    await db.symbols.update(id, {
      imageUrl: 'https://api.arasaac.org/v1/pictograms/2248?skin=black&download=false',
    });
    const readiness = TestBed.inject(ShelterReadiness);
    fetchImageBlob.mockRejectedValue(new Error('offline'));
    await readiness.prepare();
    expect(readiness.status()).toEqual({ kind: 'incomplete', pictures: 1, voices: 0 });
  });

  it('counts the pictures that have no image yet', async () => {
    await useOwnPictures();
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.check();
    const missing = await withoutImage(await packSymbols());
    expect(missing).toBeGreaterThan(0);
    expect(readiness.status()).toEqual({
      kind: 'incomplete',
      pictures: missing,
      voices: new Set(dictionary.fileFor.mock.results.map(({ value }) => value)).size,
    });
    expect(fetchImageBlob).not.toHaveBeenCalled();
    expect(fetchClip).not.toHaveBeenCalled();
  });

  it('stores the missing images and voice files, then says it is ready', async () => {
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(await withoutImage(await packSymbols())).toBe(0);
    expect(fetchImageBlob).toHaveBeenCalled();
    expect(await db.voiceClips.count()).toBeGreaterThan(0);
    fetchClip.mockClear();
    await readiness.prepare();
    expect(fetchClip).not.toHaveBeenCalled();
    expect(readiness.status()).toEqual({ kind: 'ready' });
    expect(readiness.phase()).toBe('done');
    expect(requestPersistence).toHaveBeenCalled();
  });

  it('is not ready before the app itself is stored', async () => {
    appState.set(undefined);
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(prepareApp).toHaveBeenCalled();
    expect(readiness.status()).toBeUndefined();
    for (const state of ['saving', 'failed', 'unsupported'] as const) {
      appState.set(state);
      expect(readiness.status()).toEqual({ kind: `app-${state}` });
    }
    appState.set('stored');
    expect(readiness.status()).toEqual({ kind: 'ready' });
  });

  it("asks only for the files of the pack's own texts, not the dictionary", async () => {
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    const asked = dictionary.fileFor.mock.calls.map(([text]) => text);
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
    expect(fetchClip).not.toHaveBeenCalled();
    expect(readiness.status()?.kind).toBe('incomplete');
  });

  it('keeps going when a picture cannot be fetched, and succeeds on «Спробувати ще»', async () => {
    await useOwnPictures();
    const readiness = TestBed.inject(ShelterReadiness);
    fetchImageBlob.mockRejectedValue(new Error('offline'));
    await readiness.prepare();
    const missing = await withoutImage(await packSymbols());
    expect(missing).toBeGreaterThan(0);
    expect(readiness.status()).toEqual({ kind: 'incomplete', pictures: missing, voices: 0 });
    fetchImageBlob.mockImplementation(async () => new Blob(['png'], { type: 'image/png' }));
    await readiness.prepare();
    expect(readiness.status()).toEqual({ kind: 'ready' });
  });

  it('reports a clip that was never stored or was removed, then stores it on retry', async () => {
    fetchClip.mockImplementation(async (url: URL) =>
      url.pathname.endsWith('/8.mp3') ? new Response(null, { status: 404 }) : mp3(),
    );
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(readiness.status()).toEqual({ kind: 'incomplete', pictures: 0, voices: 1 });

    fetchClip.mockImplementation(async () => mp3());
    await readiness.prepare();
    expect(readiness.status()).toEqual({ kind: 'ready' });
    await db.voiceClips.delete('8.mp3');
    await readiness.check();
    expect(readiness.status()).toEqual({ kind: 'incomplete', pictures: 0, voices: 1 });
  });

  it('reports the unresolved texts when the manifest cannot be read', async () => {
    dictionary.ready = false;
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(readiness.status()?.kind).toBe('incomplete');
    expect(fetchClip).not.toHaveBeenCalled();
  });

  it('does not count a picture that was deleted: nothing can be stored for it', async () => {
    const ids = await packSymbols();
    await db.symbols.bulkDelete(ids);
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(readiness.status()).toEqual({ kind: 'ready' });
  });

  it.each([true, false])(
    'resolves a recording reference before checking its dictionary clip (%s)',
    async (hasRecording) => {
      const pack = (await TestBed.inject(ShelterPackService).read())!;
      const talk = (await db.talkBoards.get(pack.talkBoardId!))!;
      const first = talk.cells.find((cell) => cell?.label.trim())!;
      await db.talkBoards.put({
        ...talk,
        cells: talk.cells.map((cell) => (cell === first ? { ...cell, recordingId: 'rec' } : cell)),
      });
      if (hasRecording) {
        await db.recordings.put({
          id: 'rec',
          blob: new Blob(['ID3', new Uint8Array(1024)], { type: 'audio/mpeg' }),
          mimeType: 'audio/mpeg',
          durationMs: 200,
          createdAt: 1,
        });
      }
      dictionary.fileFor.mockImplementation((text: string) =>
        text === first.label ? 'recorded.mp3' : 'everyoneelse.mp3',
      );
      fetchClip.mockImplementation(async (url: URL) =>
        url.pathname.endsWith('/recorded.mp3') ? new Response(null, { status: 404 }) : mp3(),
      );
      const readiness = TestBed.inject(ShelterReadiness);
      await readiness.prepare();
      expect(readiness.status()).toEqual(
        hasRecording ? { kind: 'ready' } : { kind: 'incomplete', pictures: 0, voices: 1 },
      );
      expect(dictionary.fileFor.mock.calls.some(([text]) => text === first.label)).toBe(
        !hasRecording,
      );

      // When the manifest has no clip either, a dangling reference needs the device voice.
      dictionary.fileFor.mockImplementation((text: string) =>
        text === first.label ? undefined : 'everyoneelse.mp3',
      );
      await readiness.check();
      expect(readiness.status()).toEqual(
        hasRecording ? { kind: 'ready' } : { kind: 'device-voice', count: 1 },
      );
    },
  );

  it.each([
    ['too small to be a recording', { size: 1, mimeType: 'audio/mpeg', durationMs: 200 }],
    ['not audio', { size: 1024, mimeType: 'text/html', durationMs: 200 }],
    ['of an impossible length', { size: 1024, mimeType: 'audio/mpeg', durationMs: -5 }],
  ])('does not count a stored recording that is %s', async (_, bad) => {
    const pack = (await TestBed.inject(ShelterPackService).read())!;
    const talk = (await db.talkBoards.get(pack.talkBoardId!))!;
    const first = talk.cells.find((cell) => cell?.label.trim())!;
    await db.talkBoards.put({
      ...talk,
      cells: talk.cells.map((cell) => (cell === first ? { ...cell, recordingId: 'rec' } : cell)),
    });
    await db.recordings.put({
      id: 'rec',
      blob: new Blob([new Uint8Array(bad.size)], { type: bad.mimeType }),
      mimeType: bad.mimeType,
      durationMs: bad.durationMs,
      createdAt: 1,
    });
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    // The clip of the text is stored instead, so it plays.
    expect(readiness.status()).toEqual({ kind: 'ready' });
    expect(dictionary.fileFor.mock.calls.some(([text]) => text === first.label)).toBe(true);
    expect(await db.voiceClips.get(`${first.label.length}.mp3`)).toBeDefined();
  });

  it('gives storage advice when a clip cannot be saved because the disk is full', async () => {
    vi.spyOn(db.voiceClips, 'put').mockRejectedValue(
      new DOMException('full', 'QuotaExceededError'),
    );
    const readiness = TestBed.inject(ShelterReadiness);
    await readiness.prepare();
    expect(readiness.error()).toContain('закінчилося місце');
    expect(readiness.status()?.kind).toBe('incomplete');
    expect(await db.voiceClips.count()).toBe(0);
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
    expect(fetchClip).toHaveBeenCalledTimes(await db.voiceClips.count());
    expect(readiness.status()).toEqual({ kind: 'ready' });
  });
});
