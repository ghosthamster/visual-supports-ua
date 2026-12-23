import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { starter, TOPICS } from '../../features/talk/topics';
import type { AppDb } from '../db';
import { PNG_SIGNATURE } from '../testing/image-fixtures';
import {
  ArasaacAnswerError,
  ArasaacClient,
  ArasaacTimeoutError,
  PictureGoneError,
} from './arasaac-client';
import { BackupService } from './backup.service';
import { PictureBackfill } from './picture-backfill';
import { TalkBoardRepository } from './talk-board-repository';
import { setupTestDb } from './test-db';

// Dexie captures the Blob constructor at module load (see symbol-library.service.spec).
await vi.hoisted(async () => {
  vi.stubGlobal('Blob', (await new Response().blob()).constructor);
});

describe('PictureBackfill', () => {
  let db: AppDb;
  let fetchImageBlob: ReturnType<typeof vi.fn>;
  let onLine: boolean;
  const topic = TOPICS.find((t) => t.title === 'Урок')!;

  beforeEach(() => {
    localStorage.clear();
    db = setupTestDb();
    onLine = true;
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => onLine);
    fetchImageBlob = vi.fn(
      async () => new Blob([new Uint8Array(PNG_SIGNATURE)], { type: 'image/png' }),
    );
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ArasaacClient,
          useValue: { imageUrl: (id: number) => `https://x/${id}`, fetchImageBlob },
        },
      ],
    });
  });
  afterEach(async () => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    localStorage.clear();
    await db.delete();
  });

  const createBoard = () => {
    const { cells, pictures } = starter(topic);
    return TestBed.inject(TalkBoardRepository).create(topic.title, cells, pictures);
  };
  const blank = async () => (await db.symbols.toArray()).filter((s) => !s.imageBlob).length;
  const backfill = () => TestBed.inject(PictureBackfill);

  it('stores the pictures of a board made from a ready set, so a backup carries them', async () => {
    backfill().start();
    await createBoard();
    expect(await blank()).toBeGreaterThan(0);
    await vi.waitFor(async () => expect(await blank()).toBe(0), { timeout: 4000 });

    const file = JSON.parse(await (await TestBed.inject(BackupService).exportBackup()).text());
    expect(file.symbols.every((s: { imageBase64?: string }) => s.imageBase64)).toBe(true);
  });

  it('stores the pictures a restored backup has only the address of', async () => {
    await createBoard();
    const file = await TestBed.inject(BackupService).exportBackup();
    await db.symbols.clear();
    backfill().start();
    await TestBed.inject(BackupService).importBackup(file, 'replace');
    expect(await blank()).toBeGreaterThan(0);
    await vi.waitFor(async () => expect(await blank()).toBe(0), { timeout: 4000 });
  });

  it('waits offline and goes on when the device is online again', async () => {
    onLine = false;
    await createBoard();
    backfill().start();
    await backfill().run();
    expect(fetchImageBlob).not.toHaveBeenCalled();
    onLine = true;
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(async () => expect(await blank()).toBe(0), { timeout: 4000 });
  });

  it('loads at most two pictures at a time', async () => {
    await createBoard();
    let active = 0;
    let most = 0;
    fetchImageBlob.mockImplementation(async () => {
      most = Math.max(most, ++active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active--;
      return new Blob(['x'], { type: 'image/png' });
    });
    await backfill().run();
    expect(most).toBe(2);
    expect(await blank()).toBe(0);
  });

  it('asks for a picture that is gone once, not at every start', async () => {
    await createBoard();
    const first = (await db.symbols.toCollection().first())!;
    fetchImageBlob.mockImplementation(async (url: string) => {
      if (url === first.imageUrl) throw new PictureGoneError();
      return new Blob(['x'], { type: 'image/png' });
    });
    await backfill().run();
    expect(await blank()).toBe(1);
    fetchImageBlob.mockClear();
    // The next start has a new service and only what the browser stored.
    await TestBed.runInInjectionContext(() => new PictureBackfill()).run();
    expect(fetchImageBlob).not.toHaveBeenCalled();
  });

  it('goes past pictures ARASAAC refuses, and does not ask for them at every start', async () => {
    await createBoard();
    const refused = (await db.symbols.limit(4).toArray()).map((s) => s.imageUrl);
    fetchImageBlob.mockImplementation(async (url: string) => {
      if (refused.includes(url)) throw new ArasaacAnswerError('500');
      return new Blob(['x'], { type: 'image/png' });
    });
    await backfill().run();
    expect(await blank()).toBe(4);
    fetchImageBlob.mockClear();
    const nextStart = () => TestBed.runInInjectionContext(() => new PictureBackfill()).run();
    await nextStart();
    expect(fetchImageBlob).not.toHaveBeenCalled();
    // The trouble may have passed by the next day.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 25 * 60 * 60 * 1000);
    await nextStart();
    expect(fetchImageBlob).toHaveBeenCalledTimes(4);
  });

  it('loads nothing in the background while the device saves mobile data', async () => {
    await createBoard();
    vi.stubGlobal(
      'navigator',
      Object.assign(Object.create(navigator), { connection: { saveData: true } }),
    );
    await backfill().run();
    vi.unstubAllGlobals();
    expect(fetchImageBlob).not.toHaveBeenCalled();
  });

  it.each([
    ['a timeout', () => new ArasaacTimeoutError(), 2],
    ['failures in a row', () => new Error('offline'), 4],
    ['a full disk', () => new DOMException('full', 'QuotaExceededError'), 2],
  ])('gives up for now after %s', async (_name, error, atMost) => {
    await createBoard();
    fetchImageBlob.mockImplementation(async () => {
      throw error();
    });
    await backfill().run();
    expect(fetchImageBlob.mock.calls.length).toBeLessThanOrEqual(atMost);
    expect(await blank()).toBeGreaterThan(atMost);
  });
});
