import { TestBed } from '@angular/core/testing';
import { VOCABULARY_UK } from '../../data/vocabulary-uk';
import { DictionaryAudioService, normalizeSpeechText } from './dictionary-audio.service';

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
  const alias = entry.aliases![0];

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

  it('maps an alias to the voiced label', async () => {
    stubManifest({ [normalizeSpeechText(entry.uk)]: 'abc123.mp3' });
    const service = TestBed.inject(DictionaryAudioService);
    await service.load();
    expect(service.urlFor(alias)).toBe('audio/uk/abc123.mp3');
  });

  it('prefers an exact manifest entry over an alias', async () => {
    stubManifest({
      [normalizeSpeechText(entry.uk)]: 'label.mp3',
      [normalizeSpeechText(alias)]: 'alias.mp3',
    });
    const service = TestBed.inject(DictionaryAudioService);
    await service.load();
    expect(service.urlFor(alias)).toBe('audio/uk/alias.mp3');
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
