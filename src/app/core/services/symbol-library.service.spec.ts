import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { setupTestDb } from './test-db';
import type { AppDb } from '../db';
import { ARASAAC_ATTRIBUTION } from '../models';
import { storageErrorKind } from '../storage-errors';
import { SymbolLibraryService } from './symbol-library.service';
import { BoardRepository } from './board-repository';
import { PassportRepository } from './passport-repository';
import { KeyringRepository } from './keyring-repository';
import { ScaleRepository } from './scale-repository';
import { StoryRepository } from './story-repository';
import { TalkBoardRepository } from './talk-board-repository';
import type { SymbolSearchResult } from './symbol-search.service';

// Dexie captures the Blob constructor at module load. It must recognize the
// native Blobs returned by fetch and structuredClone when updating a record.
await vi.hoisted(async () => {
  vi.stubGlobal('Blob', (await new Response().blob()).constructor);
});

describe('SymbolLibraryService', () => {
  let db: AppDb;
  let library: SymbolLibraryService;
  const pick: SymbolSearchResult = {
    arasaacId: 2248,
    labelUk: 'вода',
    matchedBy: 'pinned',
    imageUrl: 'https://static.arasaac.org/pictograms/2248/2248_500.png',
  };
  const request = vi.fn<typeof fetch>();
  beforeEach(() => {
    db = setupTestDb();
    library = TestBed.inject(SymbolLibraryService);
    vi.stubGlobal(
      'fetch',
      request
        .mockReset()
        .mockImplementation(
          async () => new Response('png', { headers: { 'Content-Type': 'image/png' } }),
        ),
    );
  });
  afterEach(async () => {
    library.ngOnDestroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  it('gives the pictures’ words for a search, and follows a rename', async () => {
    const { id } = await library.save(pick);
    let words: ReadonlyMap<string, string> | undefined;
    const sub = library.pictureWords.subscribe((next) => (words = next));
    try {
      await vi.waitFor(() => expect(words?.get(id)).toBe('вода'));
      await library.rename(id, 'пити');
      await vi.waitFor(() => expect(words?.get(id)).toBe('пити'));
    } finally {
      sub.unsubscribe();
    }
  });

  it('rejects a stale talk board snapshot even when the usage count stays the same', async () => {
    const talk = TestBed.inject(TalkBoardRepository);
    const { id } = await library.save(pick);
    const cell = { symbolId: id, label: 'вода' };
    const first = await talk.create('Перша', [cell]);
    const usage = await library.findUsage(id);
    expect(usage.talkBoardIds).toEqual([first.id]);
    await expect(library.delete(id)).rejects.toMatchObject({ talkBoardIds: [first.id] });
    await talk.delete(first.id);
    const second = await talk.create('Друга', [cell]);
    await expect(
      library.deleteSafely(id, { confirmedTalkBoardIds: usage.talkBoardIds }),
    ).rejects.toMatchObject({ talkBoards: 1, talkBoardIds: [second.id] });
    expect(await talk.get(second.id)).toEqual(second);
    expect(await library.get(id)).toBeDefined();
  });

  it('reports passports that use a symbol, as the photo or on an item, and clears them on delete', async () => {
    const passports = TestBed.inject(PassportRepository);
    const { id } = await library.save(pick);
    const other = await library.save({ ...pick, arasaacId: 1, labelUk: 'інше' });
    const onPhoto = await passports.create({ name: 'Фото', photoId: id });
    const onItem = await passports.create({
      name: 'Пункт',
      sections: {
        likes: [
          { text: 'Вода', symbolId: id },
          { text: 'Інше', symbolId: other.id },
        ],
        calming: [{ text: '', symbolId: id }],
      },
    });
    const unrelated = await passports.create({
      name: 'Без картинок',
      sections: { likes: [{ text: 'Вода', symbolId: null }] },
    });

    const usage = await library.findUsage(id);
    expect([...usage.passportIds].sort()).toEqual([onPhoto.id, onItem.id].sort());
    expect(await library.findUsage(other.id)).toMatchObject({ passportIds: [onItem.id] });

    // Without the confirmation of exactly these passports the symbol stays.
    await expect(library.delete(id)).rejects.toMatchObject({ passports: 2 });
    await expect(
      library.deleteSafely(id, { confirmedPassportIds: [onPhoto.id] }),
    ).rejects.toMatchObject({ passportIds: expect.arrayContaining([onPhoto.id, onItem.id]) });
    expect(await library.get(id)).toBeDefined();

    await library.deleteSafely(id, { confirmedPassportIds: usage.passportIds });
    expect(await library.get(id)).toBeUndefined();
    expect(await db.passports.get(onPhoto.id)).toMatchObject({ photoId: null });
    const cleared = await db.passports.get(onItem.id);
    expect(cleared?.sections.likes).toEqual([
      { text: 'Вода', symbolId: null },
      { text: 'Інше', symbolId: other.id },
    ]);
    expect(cleared?.sections.calming).toEqual([]);
    expect(cleared!.updatedAt).toBeGreaterThan(onItem.updatedAt);
    expect(await db.passports.get(unrelated.id)).toEqual(unrelated);
    expect(await library.get(other.id)).toBeDefined();
  });

  it('rolls back reference clearing in every table if symbol deletion fails', async () => {
    const { id } = await library.save(pick);
    const board = await TestBed.inject(BoardRepository).create('choice', {}, (b) => ({
      ...b,
      items: [{ symbolId: id, done: true }],
    }));
    const story = await TestBed.inject(StoryRepository).create({}, (s) => ({
      ...s,
      pages: [{ symbolIds: [id], text: 'Вода' }],
    }));
    const talk = await TestBed.inject(TalkBoardRepository).create('Напої', [
      { symbolId: id, label: 'вода' },
    ]);
    const scale = await TestBed.inject(ScaleRepository).create({
      title: 'Стан',
      levelCount: 3,
      levels: [
        { number: 1, color: '#246b42', label: 'Добре', symbolId: id },
        { number: 2, color: '#8c5a0b', label: 'Трохи складно', symbolId: null },
        { number: 3, color: '#b8332a', label: 'Потрібна допомога', symbolId: null },
      ],
    });
    const passport = await TestBed.inject(PassportRepository).create({
      name: 'Марійка',
      photoId: id,
      sections: { likes: [{ text: 'Вода', symbolId: id }] },
    });
    const keyring = await TestBed.inject(KeyringRepository).create({
      title: 'Прохання',
      cards: [{ symbolId: id, label: 'Пити' }],
    });
    vi.spyOn(db.symbols, 'delete').mockImplementationOnce(() => {
      throw new Error('write failed');
    });
    await expect(
      library.deleteSafely(id, {
        confirmedBoardIds: [board.id],
        confirmedStoryIds: [story.id],
        confirmedTalkBoardIds: [talk.id],
        confirmedScaleIds: [scale.id],
        confirmedPassportIds: [passport.id],
        confirmedKeyringSetIds: [keyring.id],
      }),
    ).rejects.toThrow('write failed');
    expect(await db.boards.get(board.id)).toEqual(board);
    expect(await db.stories.get(story.id)).toEqual(story);
    expect(await db.talkBoards.get(talk.id)).toEqual(talk);
    expect(await db.scales.get(scale.id)).toEqual(scale);
    expect(await db.passports.get(passport.id)).toEqual(passport);
    expect(await db.keyringSets.get(keyring.id)).toEqual(keyring);
    expect(await library.get(id)).toBeDefined();
  });

  it('reports keyring sets in findUsage, refuses to delete a used symbol, and keeps the card label', async () => {
    const { id } = await library.save(pick);
    const keyring = await TestBed.inject(KeyringRepository).create({
      title: 'Прохання',
      cards: [
        { symbolId: id, label: 'Пити' },
        { symbolId: null, label: 'Стоп' },
      ],
    });
    expect(await library.findUsage(id)).toMatchObject({ keyringSetIds: [keyring.id] });
    const error = await library.delete(id).catch((e: unknown) => e);
    expect(error).toMatchObject({ keyringSets: 1, keyringSetIds: [keyring.id] });
    expect(await library.get(id)).toBeDefined();

    await library.deleteSafely(id, { confirmedKeyringSetIds: [keyring.id] });
    const after = (await db.keyringSets.get(keyring.id))!;
    expect(after.cards.map((card) => [card.symbolId, card.label])).toEqual([
      [null, 'Пити'],
      [null, 'Стоп'],
    ]);
    expect(after.updatedAt).toBeGreaterThan(keyring.updatedAt);
    expect(await library.get(id)).toBeUndefined();
  });

  it('reports passports and keyring sets together and clears both when the symbol is deleted', async () => {
    const { id } = await library.save(pick);
    const passport = await TestBed.inject(PassportRepository).create({
      name: 'Марійка',
      photoId: id,
    });
    const keyring = await TestBed.inject(KeyringRepository).create({
      title: 'Прохання',
      cards: [{ symbolId: id, label: 'Пити' }],
    });
    const usage = await library.findUsage(id);
    expect(usage).toMatchObject({ passportIds: [passport.id], keyringSetIds: [keyring.id] });
    // Confirming only one of the two features is not enough.
    await expect(
      library.deleteSafely(id, { confirmedPassportIds: [passport.id] }),
    ).rejects.toMatchObject({ passports: 1, keyringSets: 1 });
    await expect(
      library.deleteSafely(id, { confirmedKeyringSetIds: [keyring.id] }),
    ).rejects.toMatchObject({ passports: 1, keyringSets: 1 });
    expect(await library.get(id)).toBeDefined();

    await library.deleteSafely(id, {
      confirmedPassportIds: usage.passportIds,
      confirmedKeyringSetIds: usage.keyringSetIds,
      confirmedWorksheetIds: usage.worksheetIds,
    });
    expect(await db.passports.get(passport.id)).toMatchObject({ photoId: null });
    expect((await db.keyringSets.get(keyring.id))!.cards[0]).toMatchObject({
      symbolId: null,
      label: 'Пити',
    });
    expect(await library.get(id)).toBeUndefined();
  });

  it('refuses to delete when the confirmed keyring sets are out of date', async () => {
    const { id } = await library.save(pick);
    await TestBed.inject(KeyringRepository).create({
      title: 'Прохання',
      cards: [{ symbolId: id, label: 'Пити' }],
    });
    await expect(library.deleteSafely(id, { confirmedKeyringSetIds: [] })).rejects.toMatchObject({
      keyringSets: 1,
    });
    expect(await library.get(id)).toBeDefined();
  });

  it('caches the image, keeps edits on reselection, and stores distinct variants', async () => {
    const symbol = await library.save(pick);
    expect(symbol).toMatchObject({
      id: 'arasaac:2248',
      source: 'arasaac',
      sourceId: '2248',
      labelUk: 'вода',
      attribution: ARASAAC_ATTRIBUTION,
      imageUrl: pick.imageUrl,
    });
    expect(await (await library.get(symbol.id))?.imageBlob?.text()).toBe('png');
    await library.rename(symbol.id, ' водичка ');
    await library.toggleFavourite(symbol.id);
    const again = await library.save(pick);
    expect(request).toHaveBeenCalledOnce();
    expect(await again.imageBlob?.text()).toBe('png');
    expect(again.imageVersion).toBe(symbol.imageVersion);
    expect(again.labelUk).toBe('водичка');
    expect((await library.favourites()).map((record) => record.id)).toEqual([symbol.id]);
    await library.toggleFavourite(symbol.id);
    expect(await library.favourites()).toEqual([]);
    const updated = await library.save(
      { ...pick, imageUrl: 'https://api.arasaac.org/v1/pictograms/2248?hair=red&skin=black' },
      ' пити  ',
    );
    expect(updated.labelUk).toBe('пити');
    expect(request).toHaveBeenCalledTimes(2);
    expect(updated.id).toBe('arasaac:2248:black:red');
    expect((await library.get(symbol.id))?.labelUk).toBe('водичка');
    const skin = await library.save({ ...pick, imageUrl: pick.imageUrl + '?skin=black' });
    const hair = await library.save({ ...pick, imageUrl: pick.imageUrl + '?hair=black' });
    expect(skin.id).toBe('arasaac:2248:black:default');
    expect(hair.id).toBe('arasaac:2248:default:black');
    expect(await db.symbols.count()).toBe(4);
  });

  it('keeps only the address where the browser cannot store pictures (Safari private browsing)', async () => {
    const refuse = (_: unknown, record: { imageBlob?: Blob }) => {
      if (record.imageBlob) {
        throw new DOMException(
          'Error preparing Blob/File data to be stored in object store',
          'UnknownError',
        );
      }
    };
    db.symbols.hook('creating', refuse);
    const saved = await library.save(pick, 'водичка');
    expect(saved.imageBlob).toBeUndefined();
    expect(await library.get(saved.id)).toMatchObject({
      labelUk: 'водичка',
      imageUrl: pick.imageUrl,
    });
    // This one ships with the app.
    expect(library.acquireObjectUrl(saved)).toMatch(/^http.*\/pictograms\/2248\.png$/);
  });

  it('returns the 20 most recently used records, including photos', async () => {
    const records = Array.from({ length: 22 }, (_, i) => ({
      id: String(i),
      labelUk: 'фото',
      source: 'photo' as const,
      sourceId: '',
      attribution: '',
      keywords: [],
      lastUsedAt: i,
    }));
    await db.symbols.bulkAdd(records);
    await library.touch('0');
    const recent = await library.recent();
    expect(recent).toHaveLength(20);
    expect(recent[0].id).toBe('0');
    expect(recent[1].id).toBe('21');
    expect(recent[19].id).toBe('3');
    expect(await library.photos()).toHaveLength(22);
  });

  it('rejects blank labels without downloading or overwriting existing data', async () => {
    await expect(library.save(pick, '  ')).rejects.toThrow('Введіть підпис.');
    await expect(library.save({ ...pick, labelUk: '' })).rejects.toThrow('Введіть підпис.');
    expect(request).not.toHaveBeenCalled();
    const symbol = await library.save(pick);
    await expect(library.rename(symbol.id, '  ')).rejects.toThrow('Введіть підпис.');
    expect((await library.get(symbol.id))?.labelUk).toBe('вода');
  });

  it('lists every symbol and deletes one without touching the others', async () => {
    const water = await library.save(pick);
    const juice = await library.save({ ...pick, arasaacId: 1, labelUk: 'сік' });
    expect((await library.all()).map((record) => record.id).sort()).toEqual(
      [juice.id, water.id].sort(),
    );
    await library.delete(water.id);
    expect(await library.get(water.id)).toBeUndefined();
    expect((await library.all()).map((record) => record.id)).toEqual([juice.id]);
    await library.delete('missing');
    expect(await library.all()).toHaveLength(1);
  });

  it('shares one URL across recent reads until the final release', async () => {
    const symbol = await library.save(pick);
    const createObjectURL = vi.fn().mockReturnValue('blob:1');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const imageUrl = pick.imageUrl.replaceAll('2248', '1');
    expect(library.acquireObjectUrl({ ...symbol, imageBlob: undefined, imageUrl })).toBe(imageUrl);
    expect(library.acquireObjectUrl((await library.recent())[0])).toBe('blob:1');
    await db.symbols.update(symbol.id, { lastUsedAt: 1 });
    await library.touch(symbol.id);
    expect(library.acquireObjectUrl((await library.recent())[0])).toBe('blob:1');
    expect(createObjectURL).toHaveBeenCalledOnce();
    library.releaseObjectUrl(symbol.id);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    library.releaseObjectUrl(symbol.id);
    library.releaseObjectUrl(symbol.id);
    expect(revokeObjectURL.mock.calls).toEqual([['blob:1']]);
  });

  it('replaces an equal-size image on version change and cleans up on destruction', async () => {
    const symbol = await library.save(pick);
    const changed = await library.save({ ...pick, imageUrl: pick.imageUrl.replace('500', '300') });
    expect(changed.imageVersion).not.toBe(symbol.imageVersion);
    const createObjectURL = vi.fn().mockReturnValueOnce('blob:1').mockReturnValueOnce('blob:2');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    expect(library.acquireObjectUrl(symbol)).toBe('blob:1');
    expect(library.acquireObjectUrl(changed)).toBe('blob:2');
    library.releaseObjectUrl(symbol.id);
    expect(revokeObjectURL.mock.calls).toEqual([['blob:1']]);
    library.ngOnDestroy();
    expect(revokeObjectURL.mock.calls).toEqual([['blob:1'], ['blob:2']]);
  });

  describe('pictures that Safari keeps as files', () => {
    const lost = () =>
      Object.assign(new Blob(['png'], { type: 'image/png' }), {
        arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotFoundError')),
      });

    it('never stores a Blob again that was read from the database', async () => {
      const { id } = await library.save(pick);
      const read = vi.spyOn(db.symbols, 'get');
      const put = vi.spyOn(db.symbols, 'put');
      await library.rename(id, 'водичка');
      await library.toggleFavourite(id);
      await library.touch(id);
      await library.save(pick);
      const records = await Promise.all(read.mock.results.map(({ value }) => value));
      const blobs = new Set(records.map((record) => record.imageBlob));
      expect(put).toHaveBeenCalledTimes(4);
      for (const [record] of put.mock.calls) {
        expect(await record.imageBlob?.text()).toBe('png');
        expect(blobs.has(record.imageBlob)).toBe(false);
      }
      expect(await library.get(id)).toMatchObject({ labelUk: 'водичка', favourite: true });
      expect(request).toHaveBeenCalledOnce();
    });

    it('leaves only the address of a pictogram whose file is gone, and downloads it on reuse', async () => {
      const symbol = await library.save(pick);
      const record = (await library.get(symbol.id))!;
      vi.spyOn(db.symbols, 'get').mockResolvedValueOnce({ ...record, imageBlob: lost() });
      await library.rename(symbol.id, 'водичка');
      const renamed = await library.get(symbol.id);
      expect(renamed).toMatchObject({ labelUk: 'водичка', imageUrl: pick.imageUrl });
      expect(renamed?.imageBlob).toBeUndefined();

      vi.spyOn(db.symbols, 'get').mockResolvedValueOnce({ ...record, imageBlob: lost() });
      expect(await (await library.save(pick)).imageBlob?.text()).toBe('png');
      expect(request).toHaveBeenCalledTimes(2);
    });

    it('refuses to change a photo that cannot be read, and leaves its record alone', async () => {
      const { imageUrl, ...pictogram } = await library.save(pick);
      expect(imageUrl).toBeTruthy();
      const photo = { ...pictogram, id: 'photo:1', source: 'photo' as const };
      await db.symbols.add(photo);
      vi.spyOn(db.symbols, 'get').mockResolvedValueOnce({ ...photo, imageBlob: lost() });
      await expect(library.rename(photo.id, 'Тато')).rejects.toThrow(
        'Не вдалося прочитати це фото',
      );
      expect((await library.get(photo.id))?.labelUk).toBe('вода');
    });

    describe('an image that did not load', () => {
      let revokeObjectURL: MockInstance<typeof URL.revokeObjectURL>;
      beforeEach(() => {
        let count = 0;
        vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:' + ++count);
        revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
      });

      it('is read again once, for every view that shows it', async () => {
        const symbol = await library.save(pick);
        library.acquireObjectUrl(symbol);
        library.acquireObjectUrl(symbol);
        const [first, second] = [
          library.replacementFor('blob:1'),
          library.replacementFor('blob:1'),
        ];
        expect(await first).toBe('blob:2');
        // A second view reports the same address a moment later, or after the replacement.
        expect(await (second ?? library.replacementFor('blob:1'))).toBe('blob:2');
        expect(revokeObjectURL.mock.calls).toEqual([['blob:1']]);
        expect(library.replacementFor('blob:2')).toBeUndefined();
        expect(library.replacementFor('blob:other')).toBeUndefined();
        expect(library.acquireObjectUrl(symbol)).toBe('blob:2');
        for (let views = 0; views < 3; views++) library.releaseObjectUrl(symbol.id);
        expect(revokeObjectURL.mock.calls).toEqual([['blob:1'], ['blob:2']]);
        expect(request).toHaveBeenCalledOnce();
      });

      it('is downloaded and stored again when its file is gone', async () => {
        const symbol = await library.save(pick);
        await db.symbols.update(symbol.id, { imageVersion: 'lost' });
        library.acquireObjectUrl({ ...symbol, imageVersion: 'lost' });
        const get = vi.spyOn(db.symbols, 'get').mockResolvedValue({ ...symbol, imageBlob: lost() });
        expect(await library.replacementFor('blob:1')).toBe('blob:2');
        get.mockRestore();
        expect(request).toHaveBeenCalledTimes(2);
        expect((await library.get(symbol.id))?.imageVersion).not.toBe('lost');
      });

      it('shows the new picture when another view brought one during the read', async () => {
        const symbol = await library.save(pick);
        library.acquireObjectUrl(symbol);
        const fresh = library.replacementFor('blob:1');
        library.acquireObjectUrl({ ...symbol, imageVersion: 'newer' });
        expect(await fresh).toBe('blob:2');
        expect(await library.replacementFor('blob:1')).toBe('blob:2');
      });

      it('stays broken when the record is gone, and leaks no address', async () => {
        const symbol = await library.save(pick);
        library.acquireObjectUrl(symbol);
        await db.symbols.delete(symbol.id);
        expect(await library.replacementFor('blob:1')).toBeUndefined();
        library.releaseObjectUrl(symbol.id);
        expect(revokeObjectURL.mock.calls).toEqual([['blob:1']]);
      });
    });
  });

  describe('ensureImage', () => {
    const starter = {
      id: 'arasaac:2248',
      source: 'arasaac' as const,
      sourceId: '2248',
      labelUk: 'вода',
      keywords: ['вода'],
      imageUrl: pick.imageUrl,
      attribution: ARASAAC_ATTRIBUTION,
    };

    it('stores the image of a record that has only an address', async () => {
      await db.symbols.add(starter);
      expect(await library.ensureImage(starter.id)).toBe(true);
      const stored = await db.symbols.get(starter.id);
      expect(stored?.imageBlob).toBeDefined();
      expect(stored?.imageVersion).toBeTruthy();
      expect(stored?.labelUk).toBe('вода');
      expect(request).toHaveBeenCalledTimes(1);
    });

    it('does not fetch again when the image is already there', async () => {
      await library.save(pick);
      request.mockClear();
      expect(await library.ensureImage('arasaac:2248')).toBe(true);
      expect(request).not.toHaveBeenCalled();
    });

    it('is false, and changes nothing, for a missing record, one without an address, or a failed fetch', async () => {
      expect(await library.ensureImage('arasaac:1')).toBe(false);
      const bare: Omit<typeof starter, 'imageUrl'> & { imageUrl?: string } = { ...starter };
      delete bare.imageUrl;
      await db.symbols.add(bare);
      expect(await library.ensureImage(bare.id)).toBe(false);
      await db.symbols.clear();
      await db.symbols.add(starter);
      request.mockRejectedValue(new TypeError('offline'));
      expect(await library.ensureImage(starter.id)).toBe(false);
      expect((await db.symbols.get(starter.id))?.imageBlob).toBeUndefined();
    });

    it('hands back the error of a full disk, so the caller can tell it from a missing picture', async () => {
      await db.symbols.add(starter);
      const full = new DOMException('full', 'QuotaExceededError');
      vi.spyOn(db.symbols, 'update').mockRejectedValue(full);
      const result = await library.storeImage(starter.id);
      expect(result.stored).toBe(false);
      expect(storageErrorKind(result.error)).toBe('quota');
      expect(await library.ensureImage(starter.id)).toBe(false);
    });

    it('keeps an image another tab stored while this one fetched', async () => {
      await db.symbols.add(starter);
      const theirs = new Blob(['theirs'], { type: 'image/png' });
      request.mockImplementation(async () => {
        await db.symbols.update(starter.id, { imageBlob: theirs, imageVersion: 'theirs' });
        return new Response('png', { headers: { 'Content-Type': 'image/png' } });
      });
      expect(await library.ensureImage(starter.id)).toBe(true);
      expect((await db.symbols.get(starter.id))?.imageVersion).toBe('theirs');
    });
  });
});
