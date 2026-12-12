import { TestBed } from '@angular/core/testing';
import { VOCABULARY_UK } from '../../data/vocabulary-uk';
import {
  aliasSoundsLikeLabel,
  DictionaryAudioService,
  normalizeSpeechText,
} from './dictionary-audio.service';

describe('normalizeSpeechText', () => {
  it('trims, lower-cases, collapses spaces, composes (NFC) and unifies apostrophes', () => {
    expect(normalizeSpeechText('  МʼЯЧ   Великий ')).toBe("м'яч великий");
    expect(normalizeSpeechText("м’'ясо")).toBe("м''ясо");
    expect(normalizeSpeechText('й')).toBe('й'); // и + combining breve → й
    expect(normalizeSpeechText('   ')).toBe('');
  });
});

describe('DictionaryAudioService', () => {
  const entry = VOCABULARY_UK.find((e) => e.aliases?.length && !e.aliases[0].includes(' '))!;
  function stubManifest(manifest: unknown, ok = true) {
    const fetchMock = vi.fn().mockResolvedValue({ ok, json: () => Promise.resolve(manifest) });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  afterEach(() => vi.unstubAllGlobals());

  it('finds a file by the normalised label, and nothing before it is loaded', async () => {
    stubManifest({ [normalizeSpeechText(entry.uk)]: 'abc123.mp3' });
    const service = TestBed.inject(DictionaryAudioService);
    expect(service.urlFor(entry.uk)).toBeUndefined();
    await service.load();
    expect(service.urlFor(entry.uk)).toBe('audio/uk/abc123.mp3');
    expect(service.urlFor(`  ${entry.uk.toUpperCase()} `)).toBe('audio/uk/abc123.mp3');
    expect(service.urlFor('точно немає такого слова')).toBeUndefined();
    expect(service.urlFor('')).toBeUndefined();
  });

  it('leaves unrelated aliases and inflections to the device voice', async () => {
    stubManifest({
      ножиці: 'scissors.mp3',
      цукор: 'sugar.mp3',
      пізно: 'late.mp3',
      роздягнутися: 'change.mp3',
    });
    const service = TestBed.inject(DictionaryAudioService);
    await service.load();
    for (const alias of ['ножичок', 'цукорниця', 'пізніше', 'роздягнутись']) {
      expect(service.urlFor(alias)).toBeUndefined();
    }
  });

  it('does not borrow the voice of a label whose meaning differs', async () => {
    const poison = VOCABULARY_UK.find((e) => e.uk === 'отрута')!;
    const school = VOCABULARY_UK.find((e) => e.uk === 'йти до школи')!;
    expect(poison.aliases).toContain('не пий це');
    expect(school.aliases).toContain('прийшов до школи');
    stubManifest({ отрута: 'poison.mp3', 'йти до школи': 'school.mp3' });
    const service = TestBed.inject(DictionaryAudioService);
    await service.load();
    expect(service.urlFor('отрута')).toBe('audio/uk/poison.mp3');
    expect(service.urlFor('не пий це')).toBeUndefined();
    expect(service.urlFor('прийшов до школи')).toBeUndefined();
    expect(service.urlFor('Прийшла до школи')).toBeUndefined();
    // The curated allowlist still maps a plain spelling variant.
    expect(service.urlFor('іти до школи')).toBe('audio/uk/school.mp3');
  });

  it('accepts only spelling variants and explicit alias/label pairs', () => {
    expect(aliasSoundsLikeLabel(' МʼЯЧ–антистрес ', "м'яч  антистрес")).toBe(true);
    expect(aliasSoundsLikeLabel('м’яч-антистрес', "м'яч‑антистрес")).toBe(true);
    expect(aliasSoundsLikeLabel('іти до школи', 'йти до школи')).toBe(true);
    expect(aliasSoundsLikeLabel('іти до школи', 'школа')).toBe(false);
    expect(aliasSoundsLikeLabel('роздягнутись', 'роздягнутися')).toBe(false);
    expect(aliasSoundsLikeLabel('ножичок', 'ножиці')).toBe(false);
    expect(aliasSoundsLikeLabel('цукорниця', 'цукор')).toBe(false);
    expect(aliasSoundsLikeLabel('пізніше', 'пізно')).toBe(false);
    expect(aliasSoundsLikeLabel('не пий це', 'отрута')).toBe(false);
    expect(aliasSoundsLikeLabel('прийшов до школи', 'йти до школи')).toBe(false);
    expect(aliasSoundsLikeLabel('мама', 'тато')).toBe(false);
    expect(aliasSoundsLikeLabel('мити', 'пити')).toBe(false);
  });

  it('prefers an exact manifest entry over an alias', async () => {
    stubManifest({
      'йти до школи': 'label.mp3',
      'іти до школи': 'alias.mp3',
    });
    const service = TestBed.inject(DictionaryAudioService);
    await service.load();
    expect(service.urlFor('іти до школи')).toBe('audio/uk/alias.mp3');
  });

  it('loads once and survives a failed or malformed manifest', async () => {
    const fetchMock = stubManifest({ a: 'x.mp3' });
    const service = TestBed.inject(DictionaryAudioService);
    await Promise.all([service.load(), service.load()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    TestBed.resetTestingModule();
    stubManifest({}, false);
    const missing = TestBed.inject(DictionaryAudioService);
    await missing.load();
    expect(missing.urlFor(entry.uk)).toBeUndefined();

    TestBed.resetTestingModule();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const offline = TestBed.inject(DictionaryAudioService);
    await expect(offline.load()).resolves.toBeUndefined();
    expect(offline.urlFor(entry.uk)).toBeUndefined();
  });

  describe('a failed load is not remembered', () => {
    it('is retried by the next load() and tells when it is ready', async () => {
      const fetchMock = vi
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue({ ok: true, json: () => Promise.resolve({ мама: 'ok.mp3' }) });
      vi.stubGlobal('fetch', fetchMock);
      const service = TestBed.inject(DictionaryAudioService);
      await service.load();
      expect(service.ready).toBe(false);
      expect(service.loadingNow).toBe(false);
      expect(service.urlFor('мама')).toBeUndefined();
      await service.load();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(service.ready).toBe(true);
      expect(service.urlFor('мама')).toBe('audio/uk/ok.mp3');
      await service.load();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('is retried when the browser comes back online, after an HTTP error too', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, json: () => Promise.resolve({}) })
        .mockResolvedValue({ ok: true, json: () => Promise.resolve({ мама: 'ok.mp3' }) });
      vi.stubGlobal('fetch', fetchMock);
      const service = TestBed.inject(DictionaryAudioService);
      await service.load();
      expect(service.ready).toBe(false);
      window.dispatchEvent(new Event('online'));
      await vi.waitFor(() => expect(service.ready).toBe(true));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      // Once loaded, going online again does nothing.
      window.dispatchEvent(new Event('online'));
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  it('ignores manifest values that are not plain file names', async () => {
    stubManifest({ мама: '../../evil.js', тато: 'ok.mp3', баба: 5, __proto__: 'x.mp3' });
    const service = TestBed.inject(DictionaryAudioService);
    await service.load();
    expect(service.urlFor('мама')).toBeUndefined();
    expect(service.urlFor('баба')).toBeUndefined();
    expect(service.urlFor('тато')).toBe('audio/uk/ok.mp3');
    expect(service.urlFor('__proto__')).toBeUndefined();
  });
});
