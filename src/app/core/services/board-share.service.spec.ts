import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDb } from '../db';
import type { Board, Story, SymbolRecord } from '../models';
import {
  decodeLinkParam,
  decodeShareFile,
  isKeyringShare,
  isScaleShare,
  isStoryShare,
  isTalkShare,
  isWorksheetShare,
  linkParamOf,
  ShareError,
  type SharePayload,
} from '../share/board-share';
import { KEYRING_SET_DEFAULTS, validKeyringSet, type KeyringSet } from '../keyring';
import { defaultScaleLevels, validScale, type Scale } from '../scale';
import { validTalkBoard, type TalkBoard } from '../talk-board';
import { cleanWorksheet, type Worksheet } from '../worksheet';
import { ArasaacClient } from './arasaac-client';
import { BoardShareService, shareFileName } from './board-share.service';
import { setupTestDb } from './test-db';
import { boardShare } from '../testing/share-fixtures';

const PNG = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
const JPEG = new Blob([new Uint8Array([255, 216, 255, 224, 0, 16])], { type: 'image/jpeg' });

function symbol(id: string, labelUk: string, extra: Partial<SymbolRecord> = {}): SymbolRecord {
  const arasaac = id.startsWith('arasaac:');
  return {
    id,
    source: arasaac ? 'arasaac' : 'photo',
    sourceId: arasaac ? id.split(':')[1] : '',
    labelUk,
    keywords: [labelUk],
    attribution: '',
    ...extra,
  };
}

function board(overrides: Partial<Board> = {}): Board {
  return {
    id: 'b1',
    type: 'schedule',
    title: 'Розклад: «школа»?',
    items: [
      { symbolId: 'arasaac:2248', done: true, label: 'Руки' },
      { symbolId: 'photo:p1', done: false },
      { symbolId: 'arasaac:6061:black:red', done: false },
    ],
    style: {
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'upper',
      fontFamily: 'Nunito',
      boardColor: '#ffffff',
      highContrast: false,
      orientation: 'vertical',
    },
    childProfileId: 'kid',
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

describe('BoardShareService', () => {
  let db: AppDb;
  let service: BoardShareService;
  let fetchImage: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    db = setupTestDb();
    fetchImage = vi.fn(async () => PNG);
    const client = new ArasaacClient();
    client.fetchImageBlob = fetchImage as never;
    TestBed.configureTestingModule({ providers: [{ provide: ArasaacClient, useValue: client }] });
    service = TestBed.inject(BoardShareService);
    await db.symbols.bulkAdd([
      symbol('arasaac:2248', 'мити руки', { imageBlob: PNG }),
      symbol('arasaac:6061:black:red', 'пити'),
      symbol('photo:p1', 'Мама', { imageBlob: JPEG }),
    ]);
  });
  afterEach(async () => {
    await db.delete();
  });

  it('builds a file without photos by default and with them on request', async () => {
    expect(await service.countPhotos(board())).toBe(1);
    const plain = await service.buildFile(board(), false);
    expect(plain.fileName).toBe('Розклад «школа».vsboard.json');
    expect(plain.photoSlots).toBe(1);
    const decoded = boardShare(decodeShareFile(await plain.blob.text()));
    expect(decoded.board.items[1]).toEqual({ symbolId: null, done: false, label: 'Мама' });
    expect(decoded.symbols.map((s) => s.id).sort()).toEqual([
      'arasaac:2248',
      'arasaac:6061:black:red',
    ]);
    expect(await plain.blob.text()).not.toContain('child');

    const withPhotos = await service.buildFile(board(), true);
    const full = boardShare(decodeShareFile(await withPhotos.blob.text()));
    expect(full.board.items[1].symbolId).toBe('photo:p1');
    expect(full.symbols.find((s) => s.id === 'photo:p1')?.imageBase64).toMatch(
      /^data:image\/jpeg;base64,/,
    );
  });

  it('builds a link that never contains photos and says how many cards were emptied', async () => {
    const link = await service.buildLink(board());
    expect(link.photoSlots).toBe(1);
    expect(link.tooLong).toBe(false);
    const url = new URL(link.url);
    expect(url.pathname).toBe('/import');
    const decoded = boardShare(
      await decodeLinkParam(linkParamOf(url.searchParams.get('b'), url.hash)!),
    );
    expect(decoded.board.items[1].symbolId).toBeNull();
    expect(JSON.stringify(decoded)).not.toContain('base64');
  });

  it('shares the rest when a photo can no longer be read', async () => {
    const records = await db.symbols.toArray();
    const lost = records.map((record) => ({
      ...record,
      ...(record.imageBlob && {
        imageBlob: Object.assign(new Blob(['x'], { type: record.imageBlob.type }), {
          arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotFoundError')),
        }),
      }),
    }));
    const find = (id: string) => lost.find((record) => record.id === id);
    vi.spyOn(db.symbols, 'bulkGet').mockImplementation(((ids: string[]) =>
      Promise.resolve(ids.map(find))) as never);
    vi.spyOn(db.symbols, 'get').mockImplementation(((id: string) =>
      Promise.resolve(find(id))) as never);
    const file = await service.buildFile(board(), true);
    vi.restoreAllMocks();
    expect(file.photoSlots).toBe(1);
    const { board: shared } = boardShare(await service.readFile(file.blob));
    expect(shared.items[0]).toMatchObject({ symbolId: 'arasaac:2248' });
    expect(shared.items[1].symbolId).toBeNull();
  });

  it('round-trips day boundaries, labels and notes with the usual file and link privacy rules', async () => {
    const days = [1, 0, 0, 1, 1].map((count) => ({ count, note: 'Школа' }));
    const original = board({ type: 'week', days });
    const file = await service.buildFile(original, true);
    const payload = boardShare(await service.readFile(file.blob));
    const saved = await service.importBoard(payload);
    expect(saved.days).toEqual(days);
    expect(saved.items[0]).toMatchObject({ done: false, label: 'Руки' });
    expect(saved.items[1].symbolId).toMatch(/^photo:/);
    expect(saved.items[1].symbolId).not.toBe('photo:p1');
    const link = await service.buildLink(original);
    const linkUrl = new URL(link.url);
    const decoded = boardShare(
      await decodeLinkParam(linkParamOf(linkUrl.searchParams.get('b'), linkUrl.hash)!),
    );
    expect(decoded.board.days).toEqual(days);
    expect(decoded.board.items[1].symbolId).toBeNull();
    payload.board.days![0].count = 9;
    expect(() => decodeShareFile(JSON.stringify(payload))).toThrow(ShareError);
  });

  it('accepts a full week with 56 distinct symbols', async () => {
    const symbols = Array.from({ length: 56 }, (_, i) => symbol('arasaac:' + (i + 1), 'Дія ' + i));
    await db.symbols.bulkAdd(symbols);
    const original = board({
      type: 'week',
      days: Array(7).fill({ count: 8 }),
      items: symbols.map((s) => ({ symbolId: s.id, done: false })),
    });
    const file = await service.buildFile(original, false);
    expect(boardShare(await service.readFile(file.blob)).symbols).toHaveLength(56);
  });

  it('flags a link that is too long', async () => {
    // Boards are small by design, so only an unusually long address can reach the limit.
    const long = TestBed.runInInjectionContext(() => new BoardShareService());
    Object.defineProperty(long, 'document', {
      value: { baseURI: 'https://example.test/' + 'a'.repeat(8000) + '/' },
    });
    const link = await long.buildLink(board());
    expect(link.tooLong).toBe(true);
    expect(link.length).toBeGreaterThan(8000);
    expect((await service.buildLink(board())).tooLong).toBe(false);
  });

  it('imports as a new board, adds missing pictures and keeps local labels', async () => {
    const file = await service.buildFile(board(), true);
    const payload = boardShare(decodeShareFile(await file.blob.text()));
    // The receiver already has one of the symbols under their own name.
    await db.symbols.clear();
    await db.symbols.add(symbol('arasaac:2248', 'Миємо руки', { imageBlob: PNG }));

    const saved = await service.importBoard(payload);
    expect(saved.id).not.toBe('b1');
    expect(saved).toMatchObject({ title: 'Розклад: «школа»?', type: 'schedule' });
    expect(saved.childProfileId).toBeUndefined();
    expect(saved.items.every((item) => !item.done)).toBe(true);
    expect(await db.boards.get(saved.id)).toEqual(saved);

    expect((await db.symbols.get('arasaac:2248'))?.labelUk).toBe('Миємо руки');
    const variant = await db.symbols.get('arasaac:6061:black:red');
    expect(variant).toMatchObject({ source: 'arasaac', sourceId: '6061', labelUk: 'пити' });
    expect(variant?.imageUrl).toContain('skin=black');
    expect(variant?.imageUrl).toContain('hair=red');
    // The photo is stored under a fresh id (the board follows it), never the sender's.
    expect(await db.symbols.get('photo:p1')).toBeUndefined();
    const photo = await db.symbols.get(saved.items[1].symbolId!);
    expect(photo?.source).toBe('photo');
    expect(photo?.imageBlob?.type).toBe('image/jpeg');
    expect(photo?.imageVersion).toBeTruthy();
  });

  it('gives imported photos fresh ids, even when the same id exists locally', async () => {
    const own = await db.symbols.get('photo:p1');
    const payload = boardShare(
      decodeShareFile(await (await service.buildFile(board(), true)).blob.text()),
    );
    // The receiver has a different child's photo under the very same id.
    await db.symbols.put({ ...own!, labelUk: 'Чужа дитина', imageBlob: PNG });
    const saved = await service.importBoard(payload);

    const photoId = saved.items[1].symbolId!;
    expect(photoId).toMatch(/^photo:[A-Za-z0-9-]+$/);
    expect(photoId).not.toBe('photo:p1');
    expect((await db.symbols.get('photo:p1'))?.labelUk).toBe('Чужа дитина');
    expect((await db.symbols.get('photo:p1'))?.imageBlob?.type).toBe('image/png');
    const imported = await db.symbols.get(photoId);
    expect(imported).toMatchObject({ source: 'photo', labelUk: 'Мама' });
    expect(imported?.imageBlob?.type).toBe('image/jpeg');
    // Importing again mints another id.
    const again = await service.importBoard(payload);
    expect(again.items[1].symbolId).not.toBe(photoId);
  });

  it('remaps photo ids in the reward and the token shape too', async () => {
    const tokens = board({
      type: 'token',
      items: Array.from({ length: 3 }, () => ({ symbolId: null, done: false })),
      reward: { symbolId: 'photo:p1', done: false },
      style: { ...board().style, tokenCount: 3, tokenShape: 'photo:p1' },
    });
    const payload = boardShare(
      decodeShareFile(await (await service.buildFile(tokens, true)).blob.text()),
    );
    expect(payload.symbols.map((s) => s.id)).toEqual(['photo:p1']);
    const saved = await service.importBoard(payload);
    const fresh = saved.reward?.symbolId;
    expect(fresh).toMatch(/^photo:/);
    expect(fresh).not.toBe('photo:p1');
    expect(saved.style.tokenShape).toBe(fresh);
    expect(await db.symbols.get(fresh!)).toBeTruthy();
    // Both references share one new photo record.
    expect((await db.symbols.where('source').equals('photo').toArray()).length).toBe(2);
  });

  it.each([
    ['broken base64', 'data:image/jpeg;base64,A'],
    ['text that only claims to be a picture', 'data:image/png;base64,aGVsbG8gdGhlcmUh'],
  ])('fails with a decoding error, not a storage one, for %s', async (_, image) => {
    const payload = boardShare(
      decodeShareFile(await (await service.buildFile(board(), true)).blob.text()),
    );
    payload.symbols.find((s) => s.source === 'photo')!.imageBase64 = image;
    const boards = await db.boards.count();
    const symbols = await db.symbols.count();
    await expect(service.importBoard(payload)).rejects.toMatchObject({ code: 'image' });
    expect(await db.boards.count()).toBe(boards);
    expect(await db.symbols.count()).toBe(symbols);
  });

  it('never overwrites: importing twice makes two boards and leaves the old one alone', async () => {
    await db.boards.add(board({ id: 'mine', title: 'Моя' }));
    const file = await service.buildFile(board(), false);
    const payload = boardShare(decodeShareFile(await file.blob.text()));
    const first = await service.importBoard(payload);
    const second = await service.importBoard(payload);
    expect(new Set([first.id, second.id, 'mine']).size).toBe(3);
    expect((await db.boards.get('mine'))?.title).toBe('Моя');
    expect(await db.boards.count()).toBe(3);
  });

  it('rebuilds the picture address and ignores a hostile one', async () => {
    const payload = boardShare(
      decodeShareFile(await (await service.buildFile(board(), false)).blob.text()),
    );
    (payload.symbols[0] as unknown as Record<string, string>)['imageUrl'] =
      'https://evil.test/x.png';
    await db.symbols.clear();
    await service.importBoard(payload);
    const urls = (await db.symbols.toArray()).map((record) => record.imageUrl);
    expect(urls.every((url) => url?.includes('arasaac.org'))).toBe(true);
  });

  it('caches the new pictures in the background', async () => {
    const payload = boardShare(
      decodeShareFile(await (await service.buildFile(board(), false)).blob.text()),
    );
    await db.symbols.clear();
    await service.importBoard(payload);
    await vi.waitFor(async () => {
      expect((await db.symbols.get('arasaac:2248'))?.imageBlob).toBeTruthy();
    });
    expect(fetchImage).toHaveBeenCalledTimes(2);
  });

  it('keeps the board when the picture cannot be downloaded', async () => {
    fetchImage.mockRejectedValue(new Error('offline'));
    const payload = boardShare(
      decodeShareFile(await (await service.buildFile(board(), false)).blob.text()),
    );
    await db.symbols.clear();
    const saved = await service.importBoard(payload);
    expect(await db.boards.get(saved.id)).toBeTruthy();
    expect((await db.symbols.get('arasaac:2248'))?.imageUrl).toContain('static.arasaac.org');
  });

  it('reads files strictly', async () => {
    await expect(service.readFile(new Blob(['nope']))).rejects.toBeInstanceOf(ShareError);
    const file = await service.buildFile(board(), false);
    expect(boardShare(await service.readFile(file.blob)).board.title).toBe('Розклад: «школа»?');
  });

  it('hands a file over to the import page exactly once', () => {
    const payload = { app: 'x' } as unknown as SharePayload;
    service.handOver(payload);
    expect(service.takeHandedOver()).toBe(payload);
    expect(service.takeHandedOver()).toBeNull();
  });

  it('makes safe file names', () => {
    expect(shareFileName('  a/b\\c:d*e?f"g<h>i|j  ')).toBe('abcdefghij.vsboard.json');
    expect(shareFileName('///')).toBe('дошка.vsboard.json');
    expect(shareFileName('///', 'scale')).toBe('шкала.vsscale.json');
    expect(shareFileName('я'.repeat(100)).length).toBeLessThan(80);
  });

  describe('social stories', () => {
    const story = (overrides: Partial<Story> = {}): Story => ({
      id: 's1',
      title: 'Я мию руки',
      pages: [
        { symbolIds: ['arasaac:2248', 'photo:p1'], text: 'Я мию руки.', recordingId: 'my-voice' },
        { symbolIds: ['gone'], text: 'Руки чисті.' },
      ],
      style: { fontSize: 'L', letterCase: 'asTyped', fontFamily: 'Andika' },
      childProfileId: 'kid',
      autoRead: true,
      createdAt: 1,
      updatedAt: 2,
      ...overrides,
    });

    async function received(file: Blob) {
      const payload = await service.readFile(file);
      if (!isStoryShare(payload)) throw new Error('Expected a story');
      return payload;
    }

    it('sends the pages without photos, voice, child or local ids', async () => {
      const file = await service.buildFile(story(), false);
      expect(file.fileName).toBe('Я мию руки.vsstory.json');
      expect(file.photoSlots).toBe(1);
      const text = await file.blob.text();
      for (const secret of ['kid', 'my-voice', 's1', 'base64', 'photo:']) {
        expect(text).not.toContain(secret);
      }
      expect((await received(file.blob)).story).toEqual({
        title: 'Я мию руки',
        pages: [
          { symbolIds: ['arasaac:2248'], text: 'Я мию руки.' },
          { symbolIds: [], text: 'Руки чисті.' },
        ],
        style: { fontSize: 'L', letterCase: 'asTyped', fontFamily: 'Andika' },
        autoRead: true,
      });
    });

    it('saves a received story as a new one, with photos under fresh ids', async () => {
      await db.stories.add(story({ childProfileId: undefined }));
      const file = await service.buildFile(story(), true);
      const saved = await service.importStory(await received(file.blob));
      expect(saved.id).not.toBe('s1');
      expect(await db.stories.count()).toBe(2);
      const [known, photoId] = saved.pages[0].symbolIds;
      expect(known).toBe('arasaac:2248');
      expect(photoId).toMatch(/^photo:/);
      expect(photoId).not.toBe('photo:p1');
      expect((await db.symbols.get(photoId))?.labelUk).toBe('Мама');
      expect(saved.autoRead).toBe(true);
      expect(saved).not.toHaveProperty('childProfileId');
    });

    it('fits a link, which never carries photos', async () => {
      const link = await service.buildLink(story());
      const url = new URL(link.url);
      const payload = await decodeLinkParam(linkParamOf(url.searchParams.get('b'), url.hash)!);
      expect(isStoryShare(payload) && payload.story.pages).toHaveLength(2);
      expect(JSON.stringify(payload)).not.toContain('photo:');
      expect(link.photoSlots).toBe(1);
    });
  });

  describe('communication boards', () => {
    const talk: TalkBoard = {
      id: 't1',
      title: 'Урок',
      size: '2×2',
      cells: [
        { symbolId: 'arasaac:2248', label: 'мити', group: 'actions', recordingId: 'my-voice' },
        { symbolId: 'photo:p1', label: 'мама' },
        { symbolId: 'gone', label: 'малювати' },
        null,
        // Hidden by the size: the sender does not see it.
        { symbolId: 'arasaac:6061:black:red', label: 'прихована' },
        null,
      ],
      sound: true,
      sentence: false,
      createdAt: 1,
      updatedAt: 2,
    };

    async function received(file: Blob) {
      const payload = await service.readFile(file);
      if (!isTalkShare(payload)) throw new Error('Expected a communication board');
      return payload;
    }

    it('sends the visible words, without photos, voice, hidden cells or local ids', async () => {
      const file = await service.buildFile(talk, false);
      expect(file.photoSlots).toBe(1);
      const text = await file.blob.text();
      for (const secret of ['my-voice', 't1', 'photo:', 'прихована', '6061']) {
        expect(text).not.toContain(secret);
      }
      expect((await received(file.blob)).talkBoard.cells).toEqual([
        { symbolId: 'arasaac:2248', label: 'мити', group: 'actions' },
        { symbolId: null, label: 'мама' },
        { symbolId: null, label: 'малювати' },
        null,
      ]);
    });

    it('saves a valid new board; a word whose picture did not travel stays', async () => {
      const file = await service.buildFile(talk, false);
      const saved = await service.importTalkBoard(await received(file.blob));
      expect(validTalkBoard(saved)).toBe(true);
      expect(saved.id).not.toBe('t1');
      expect(saved.cells.map((cell) => cell?.label)).toEqual([
        'мити',
        'мама',
        'малювати',
        undefined,
      ]);
      expect(await db.symbols.get(saved.cells[1]!.symbolId)).toBeUndefined();
      // Sending it on must not offer photos that are not here.
      expect(await service.countPhotos(saved)).toBe(0);
      expect(await db.talkBoards.get(saved.id)).toEqual(saved);
    });

    it('brings photos in a file on request, under fresh ids', async () => {
      const file = await service.buildFile(talk, true);
      const saved = await service.importTalkBoard(await received(file.blob));
      const id = saved.cells[1]!.symbolId;
      expect(id).not.toBe('photo:p1');
      expect((await db.symbols.get(id))?.labelUk).toBe('Мама');
    });
  });

  describe('scales', () => {
    const scale: Scale = {
      id: 's1',
      title: 'Мій стан',
      levelCount: 3,
      levels: defaultScaleLevels(3).map((level, i) => ({
        ...level,
        symbolId: ['arasaac:2248', 'photo:p1', 'gone'][i],
        ...(i === 0 ? { strategy: 'Дихаю', recordingId: 'my-voice' } : {}),
      })),
      orientation: 'vertical',
      sound: true,
      createdAt: 1,
      updatedAt: 2,
    };

    async function received(file: Blob) {
      const payload = await service.readFile(file);
      if (!isScaleShare(payload)) throw new Error('Expected a scale');
      return payload;
    }

    it('sends the levels without photos, voice or local ids, and saves a valid new scale', async () => {
      const file = await service.buildFile(scale, false);
      expect(file.photoSlots).toBe(1);
      expect(file.fileName).toBe('Мій стан.vsscale.json');
      const text = await file.blob.text();
      for (const secret of ['my-voice', 's1', 'photo:', 'gone']) expect(text).not.toContain(secret);
      const saved = await service.importScale(await received(file.blob));
      expect(validScale(saved)).toBe(true);
      expect(saved.id).not.toBe('s1');
      expect(saved.levels.map((level) => level.symbolId)).toEqual(['arasaac:2248', null, null]);
      expect(saved.levels[0].strategy).toBe('Дихаю');
      expect(await db.scales.get(saved.id)).toEqual(saved);
    });

    it('brings photos in a file on request, under fresh ids', async () => {
      const file = await service.buildFile(scale, true);
      const saved = await service.importScale(await received(file.blob));
      const id = saved.levels[1].symbolId!;
      expect(id).not.toBe('photo:p1');
      expect((await db.symbols.get(id))?.labelUk).toBe('Мама');
    });
  });

  it('saves received keyring cards as a valid new set, with photos only on request', async () => {
    const set: KeyringSet = {
      ...KEYRING_SET_DEFAULTS,
      id: 'k1',
      title: 'Мої потреби',
      cards: [
        { id: 'c1', symbolId: 'arasaac:2248', label: 'мити' },
        { id: 'c2', symbolId: 'photo:p1', label: 'мама' },
      ],
      createdAt: 1,
      updatedAt: 2,
    };
    const send = async (photos: boolean) => {
      const file = await service.buildFile(set, photos);
      expect(file.fileName).toBe('Мої потреби.vskeyring.json');
      const payload = await service.readFile(file.blob);
      if (!isKeyringShare(payload)) throw new Error('Expected keyring cards');
      return service.importKeyring(payload);
    };
    const words = await send(false);
    expect(validKeyringSet(words)).toBe(true);
    expect(words.id).not.toBe('k1');
    expect(words.cards.map((card) => card.symbolId)).toEqual(['arasaac:2248', null]);
    expect(await db.keyringSets.get(words.id)).toEqual(words);

    const photo = (await send(true)).cards[1].symbolId!;
    expect(photo).not.toBe('photo:p1');
    expect((await db.symbols.get(photo))?.labelUk).toBe('Мама');
  });

  it('saves a received worksheet as a valid new one, with photos only on request', async () => {
    const sheet: Worksheet = {
      id: 'w1',
      title: 'Мій ранок',
      kind: 'sequence',
      pictures: [],
      settings: {
        count: 4,
        labels: true,
        seed: 7,
        sequencing: {
          source: 'custom',
          presetId: 'wash-hands',
          customSteps: [
            { key: 'photo:p1', label: 'мама' },
            { key: 'arasaac:2248', label: 'мити' },
            { key: 'word:їсти', label: 'снідати' },
            { key: 'photo:gone', label: 'немає' },
          ],
          cardNumbers: false,
          answerKey: true,
          size: 'large',
        },
      },
      createdAt: 1,
      updatedAt: 2,
    };
    expect(await service.countPhotos(sheet)).toBe(1);
    const send = async (photos: boolean) => {
      const file = await service.buildFile(sheet, photos);
      expect(file.fileName).toBe('Мій ранок.vsworksheet.json');
      expect(file.photoSlots).toBe(photos ? 0 : 1);
      const payload = await service.readFile(file.blob);
      if (!isWorksheetShare(payload)) throw new Error('Expected a worksheet');
      return service.importWorksheet(payload);
    };
    const plain = await send(false);
    expect(cleanWorksheet(plain)).toEqual(plain);
    expect(plain.id).not.toBe('w1');
    expect(plain.settings.sequencing!.customSteps).toEqual(
      sheet.settings.sequencing!.customSteps.slice(1, 3),
    );
    expect(await db.worksheets.get(plain.id)).toEqual(plain);

    const [photo, ...rest] = (await send(true)).settings.sequencing!.customSteps;
    expect(rest).toEqual(sheet.settings.sequencing!.customSteps.slice(1, 3));
    expect(photo.key).not.toBe('photo:p1');
    expect((await db.symbols.get(photo.key))?.labelUk).toBe('Мама');
    expect(await db.worksheets.count()).toBe(2);
  });

  it('gives «Потім» of a received «Моя робота» its new photo, and leaves it empty without one', async () => {
    const sheet: Worksheet = {
      id: 'w2',
      title: 'Моя робота',
      kind: 'work',
      pictures: ['word:коло', 'arasaac:2248'],
      settings: {
        count: 2,
        labels: true,
        seed: 1,
        work: { then: 'photo:p1', direction: 'across' },
      },
      createdAt: 1,
      updatedAt: 2,
    };
    expect(await service.countPhotos(sheet)).toBe(1);
    const send = async (photos: boolean) => {
      const payload = await service.readFile((await service.buildFile(sheet, photos)).blob);
      if (!isWorksheetShare(payload)) throw new Error('Expected a worksheet');
      return service.importWorksheet(payload);
    };
    const plain = await send(false);
    expect(plain).toMatchObject({ kind: 'work', pictures: sheet.pictures });
    expect(plain.settings.work).toEqual({ then: null, direction: 'across' });
    const { then } = (await send(true)).settings.work!;
    expect(then).not.toBe('photo:p1');
    expect((await db.symbols.get(then!))?.labelUk).toBe('Мама');
  });
});
