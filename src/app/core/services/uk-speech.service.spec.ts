import { TestBed } from '@angular/core/testing';
import { APP_DB } from './app-db';
import { DictionaryAudioService } from './dictionary-audio.service';
import { FIRST_TAP_WAIT_MS, UkSpeechService } from './uk-speech.service';
import { VOICE_STORAGE_KEY, VoiceSettingsService } from './voice-settings.service';

const voice = (name: string, extra: Partial<SpeechSynthesisVoice> = {}) =>
  ({
    name,
    lang: 'uk-UA',
    voiceURI: name,
    localService: true,
    default: false,
    ...extra,
  }) as SpeechSynthesisVoice;

/** A dictionary that is loaded and has no voice files, unless a test says otherwise. */
const dictionary = (files: Record<string, string> = {}) => ({
  ready: true,
  loadingNow: false,
  load: () => Promise.resolve(),
  urlFor: (text: string) => files[text],
});

class FakeUtterance {
  rate = 1;
  lang = '';
  voice?: SpeechSynthesisVoice;
  onend?: () => void;
  onerror?: () => void;
  constructor(public text: string) {}
}

describe('UkSpeechService', () => {
  const spoken: FakeUtterance[] = [];
  let voices: SpeechSynthesisVoice[];

  beforeEach(() => {
    spoken.length = 0;
    localStorage.removeItem(VOICE_STORAGE_KEY);
    voices = [voice('Compact'), voice('Lesya (Enhanced)', { voiceURI: 'lesya' })];
    vi.stubGlobal('Audio', undefined);
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => voices,
      cancel: () => undefined,
      speak: (u: FakeUtterance) => spoken.push(u),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    TestBed.configureTestingModule({
      providers: [UkSpeechService, { provide: DictionaryAudioService, useValue: dictionary() }],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.removeItem(VOICE_STORAGE_KEY);
  });

  it('speaks with the best-ranked voice and the default rate 0.9', () => {
    const service = TestBed.inject(UkSpeechService);
    service.speak('мама');
    expect(spoken[0].voice?.name).toBe('Lesya (Enhanced)');
    expect(spoken[0].rate).toBe(0.9);
    expect(service.ukVoices().map((x) => x.name)).toEqual(['Lesya (Enhanced)', 'Compact']);
  });

  it('tells when the device is speaking and when it is through', () => {
    const service = TestBed.inject(UkSpeechService);
    expect(service.phase()).toBe('idle');
    service.speak('мама');
    expect(service.phase()).toBe('sounding');
    service.speak('тато');
    // The first word was cut off: its late end says nothing about the second.
    spoken[0].onend?.();
    expect(service.phase()).toBe('sounding');
    spoken[1].onend?.();
    expect(service.phase()).toBe('idle');
    service.speak('мама');
    service.stop();
    expect(service.phase()).toBe('idle');
  });

  it('is starting while it looks for a voice, then idle when there is none', () => {
    vi.useFakeTimers();
    try {
      voices = [];
      const service = TestBed.inject(UkSpeechService);
      service.speak('мама');
      expect(service.phase()).toBe('starting');
      vi.advanceTimersByTime(3500);
      expect(service.phase()).toBe('idle');
    } finally {
      vi.useRealTimers();
    }
  });

  it('applies the chosen voice and rate live, and falls back when the voice disappears', () => {
    const settings = TestBed.inject(VoiceSettingsService);
    const service = TestBed.inject(UkSpeechService);
    settings.setVoice('Compact|Compact|uk-UA');
    settings.setRate(1.1);
    service.speak('а');
    expect(spoken[0].voice?.name).toBe('Compact');
    expect(spoken[0].rate).toBe(1.1);
    settings.setVoice('removed-voice');
    service.speak('б');
    expect(spoken[1].voice?.name).toBe('Lesya (Enhanced)');
  });

  it('persists settings locally, clamps bad stored values and resets', () => {
    localStorage.setItem(VOICE_STORAGE_KEY, JSON.stringify({ voiceURI: 'lesya', rate: 9 }));
    const settings = TestBed.inject(VoiceSettingsService);
    expect(settings.voiceId()).toBe('lesya');
    expect(settings.rate()).toBe(1.2);
    settings.setRate(0.8);
    expect(JSON.parse(localStorage.getItem(VOICE_STORAGE_KEY) ?? '{}')).toEqual({
      voiceURI: 'lesya',
      rate: 0.8,
    });
    settings.reset();
    expect(settings.voiceId()).toBeNull();
    expect(settings.rate()).toBe(0.9);
    expect(localStorage.getItem(VOICE_STORAGE_KEY)).toBeNull();
  });

  it('rounds a stored rate to the 0.05 step', () => {
    localStorage.setItem(VOICE_STORAGE_KEY, JSON.stringify({ voiceURI: null, rate: 0.913 }));
    expect(TestBed.inject(VoiceSettingsService).rate()).toBe(0.9);
  });

  it('re-reads storage on a storage event instead of trusting event.newValue', () => {
    const settings = TestBed.inject(VoiceSettingsService);
    localStorage.setItem(VOICE_STORAGE_KEY, JSON.stringify({ voiceURI: 'b', rate: 1.1 }));
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: VOICE_STORAGE_KEY,
        newValue: JSON.stringify({ voiceURI: 'stale', rate: 0.7 }),
      }),
    );
    expect(settings.voiceId()).toBe('b');
    expect(settings.rate()).toBe(1.1);
  });

  it('keeps two voices that share a voiceURI apart and drops identical duplicates', () => {
    voices = [
      voice('Alpha', { voiceURI: 'same' }),
      voice('Beta', { voiceURI: 'same' }),
      voice('Beta', { voiceURI: 'same' }),
    ];
    const settings = TestBed.inject(VoiceSettingsService);
    const service = TestBed.inject(UkSpeechService);
    expect(service.ukVoices().map((x) => x.name)).toEqual(['Alpha', 'Beta']);
    settings.setVoice('same|Beta|uk-UA');
    service.speak('а');
    expect(spoken[0].voice?.name).toBe('Beta');
  });

  it('prefers a natural online voice when online, a local one when offline', () => {
    voices = [voice('Compact'), voice('Polina Online (Natural)', { localService: false })];
    const nav = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    TestBed.inject(UkSpeechService).speak('а');
    expect(spoken[0].voice?.name).toBe('Polina Online (Natural)');
    nav.mockReturnValue(false);
    TestBed.inject(UkSpeechService).speak('б');
    expect(spoken[1].voice?.name).toBe('Compact');
  });

  it('retries once with a local voice when the online voice fails and remembers it', () => {
    voices = [voice('Compact'), voice('Polina Online (Natural)', { localService: false })];
    const service = TestBed.inject(UkSpeechService);
    service.speak('а');
    expect(spoken[0].voice?.name).toBe('Polina Online (Natural)');
    spoken[0].onerror?.();
    expect(spoken[1].voice?.name).toBe('Compact');
    expect(spoken[1].text).toBe('а');
    expect(service.unavailable()).toBe(false);
    service.speak('б');
    expect(spoken[2].voice?.name).toBe('Compact');
    spoken[2].onerror?.();
    expect(spoken).toHaveLength(3);
    expect(service.unavailable()).toBe(true);
  });

  it('reports unavailable when the only voice is an online one that fails', () => {
    voices = [voice('Polina Online (Natural)', { localService: false })];
    const service = TestBed.inject(UkSpeechService);
    service.speak('а');
    spoken[0].onerror?.();
    expect(spoken).toHaveLength(1);
    expect(service.unavailable()).toBe(true);
  });

  it('clears the device fallback status on stop even without speech synthesis', () => {
    vi.stubGlobal('speechSynthesis', undefined);
    const service = TestBed.inject(UkSpeechService);
    service.speak('Текст без аудіофайлу.');
    expect(service.usingDevice()).toBe(true);
    expect(service.unavailable()).toBe(true);
    service.stop();
    expect(service.usingDevice()).toBe(false);
  });

  describe('silent', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('lists only texts without a voice file, once each, after the voices had time to load', () => {
      voices = [];
      vi.spyOn(TestBed.inject(DictionaryAudioService), 'urlFor').mockImplementation((text) =>
        text === 'мама' ? 'audio/uk/aaa.mp3' : undefined,
      );
      const service = TestBed.inject(UkSpeechService);
      const words = ['мама', 'Мурчик', '', 'мурчик '];
      expect(service.silent(words)).toEqual([]);
      vi.advanceTimersByTime(3500);
      expect(service.silent(words)).toEqual(['Мурчик']);
      // A new tap searches again; what is known stays on the screen.
      service.speak('Мурчик');
      expect(service.silent(words)).toEqual(['Мурчик']);
    });

    it('lists nothing when the device has a Ukrainian voice', () => {
      expect(TestBed.inject(UkSpeechService).silent(['Мурчик'])).toEqual([]);
    });

    it('lists nothing while the voice files are still loading', () => {
      vi.stubGlobal('speechSynthesis', undefined);
      const files = TestBed.inject(DictionaryAudioService) as { loadingNow: boolean };
      const service = TestBed.inject(UkSpeechService);
      files.loadingNow = true;
      expect(service.silent(['мама'])).toEqual([]);
      files.loadingNow = false;
      expect(service.silent(['мама'])).toEqual(['мама']);
    });
  });

  describe('late voices', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('keeps the first tap until a Ukrainian voice shows up', () => {
      voices = [voice('Samantha', { lang: 'en-US' })];
      const service = TestBed.inject(UkSpeechService);
      service.speak('мама');
      expect(spoken).toHaveLength(0);
      vi.advanceTimersByTime(500);
      expect(spoken).toHaveLength(0);
      voices = [...voices, voice('Compact')];
      vi.advanceTimersByTime(250);
      expect(spoken.map((u) => u.text)).toEqual(['мама']);
      expect(service.ukVoices()).toHaveLength(1);
      expect(service.searching()).toBe(false);
    });

    it.each([0, 1200])('finds voices arriving %i ms after startup without an event', (delay) => {
      voices = [];
      const service = TestBed.inject(UkSpeechService);
      expect(service.searching()).toBe(true);
      vi.advanceTimersByTime(delay);
      expect(service.searching()).toBe(true);
      voices = [voice('Compact')];
      vi.advanceTimersByTime(250);
      expect(service.ukVoices()).toHaveLength(1);
      expect(service.searching()).toBe(false);
    });

    it('stops searching and drops the text when no voice ever comes', () => {
      voices = [];
      const service = TestBed.inject(UkSpeechService);
      service.speak('мама');
      vi.advanceTimersByTime(3500);
      expect(service.searching()).toBe(false);
      expect(service.unavailable()).toBe(true);
      voices = [voice('Compact')];
      vi.advanceTimersByTime(1000);
      expect(spoken).toHaveLength(0);
    });
  });

  it('ignores corrupt stored data', () => {
    localStorage.setItem(VOICE_STORAGE_KEY, '{nope');
    const settings = TestBed.inject(VoiceSettingsService);
    expect(settings.voiceId()).toBeNull();
    expect(settings.rate()).toBe(0.9);
  });

  describe('recorded audio', () => {
    class FakeAudio {
      static all: FakeAudio[] = [];
      static playResult: () => Promise<void> = () => Promise.resolve();
      src = '';
      paused = true;
      played: string[] = [];
      get clips() {
        return this.played.filter((src) => !src.startsWith('data:'));
      }
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        FakeAudio.all.push(this);
      }
      play() {
        this.paused = false;
        this.played.push(this.src);
        if (this.src.startsWith('data:')) {
          return Promise.reject(new DOMException('interrupted unlock', 'AbortError'));
        }
        return FakeAudio.playResult();
      }
      pause() {
        this.paused = true;
      }
      removeAttribute() {
        this.src = '';
      }
      load() {
        // Nothing to load in the fake.
      }
    }
    const audio = () => FakeAudio.all[0];
    const files: Record<string, string> = { мама: 'audio/uk/aaa.mp3' };
    const sources = new WeakMap<Blob, string>();
    function audioResponse(url: string) {
      const blob = new Blob(['mp3'], { type: 'audio/mpeg' });
      sources.set(blob, url);
      return { ok: true, blob: async () => blob };
    }
    const flush = () => new Promise((resolve) => setTimeout(resolve));

    const getStoredClip = vi.fn();
    const storedClips = { provide: APP_DB, useValue: { voiceClips: { get: getStoredClip } } };

    beforeEach(() => {
      FakeAudio.all = [];
      getStoredClip.mockReset().mockResolvedValue(undefined);
      FakeAudio.playResult = () => Promise.resolve();
      vi.stubGlobal('Audio', FakeAudio);
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => audioResponse(url)),
      );
      vi.spyOn(URL, 'createObjectURL').mockImplementation(
        (blob) => 'blob:' + (sources.get(blob as Blob) ?? 'rec'),
      );
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          UkSpeechService,
          storedClips,
          { provide: DictionaryAudioService, useValue: dictionary(files) },
        ],
      });
    });

    it('plays a stored dictionary blob before fetching and revokes its URL on destroy', async () => {
      const blob = new Blob(['ID3voice'], { type: 'audio/mpeg' });
      getStoredClip.mockResolvedValue({ file: 'aaa.mp3', blob });
      const service = TestBed.inject(UkSpeechService);
      service.speak('мама');
      await vi.waitFor(() => expect(audio().src).toBe('blob:rec'));
      expect(getStoredClip).toHaveBeenCalledExactlyOnceWith('aaa.mp3');
      expect(URL.createObjectURL).toHaveBeenCalledWith(blob);
      expect(fetch).not.toHaveBeenCalled();
      service.ngOnDestroy();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:rec');
    });

    it('falls back to the network when the clip database fails (private mode)', async () => {
      getStoredClip.mockRejectedValue(new DOMException('no idb', 'InvalidStateError'));
      const service = TestBed.inject(UkSpeechService);
      service.speak('мама');
      await vi.waitFor(() => expect(audio().src).toBe('blob:audio/uk/aaa.mp3'));
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('does not wait for a database that never answers: the network clip plays', async () => {
      getStoredClip.mockReturnValue(new Promise(() => undefined));
      const service = TestBed.inject(UkSpeechService);
      service.speak('мама');
      await vi.waitFor(() => expect(audio().src).toBe('blob:audio/uk/aaa.mp3'));
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('uses a slow stored clip when the network fails, so a stored clip never goes unused', async () => {
      const blob = new Blob(['ID3voice'], { type: 'audio/mpeg' });
      getStoredClip.mockReturnValue(
        new Promise((resolve) => setTimeout(() => resolve({ file: 'aaa.mp3', blob }), 250)),
      );
      vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
      const service = TestBed.inject(UkSpeechService);
      service.speak('мама');
      await vi.waitFor(() => expect(audio().src).toBe('blob:rec'), { timeout: 2000 });
      expect(URL.createObjectURL).toHaveBeenCalledWith(blob);
    });

    describe('segmented speech', () => {
      const segments = ['один', '  МАМА ', 'Зроби   вдих'];
      const text = '1. МАМА. Зроби вдих';
      const manifest = { один: 'one.mp3', мама: 'label.mp3', 'зроби вдих': 'strategy.mp3' };

      async function setup(clips: Record<string, string>) {
        TestBed.resetTestingModule();
        vi.mocked(fetch).mockResolvedValueOnce(Response.json(clips));
        TestBed.configureTestingModule({ providers: [UkSpeechService, storedClips] });
        await TestBed.inject(DictionaryAudioService).load();
        vi.useFakeTimers();
        return TestBed.inject(UkSpeechService);
      }
      afterEach(() => vi.useRealTimers());

      it('plays normalized number, label and strategy clips in order with gaps, even if a stored clip is missing', async () => {
        const service = await setup(manifest);
        service.speak({ text, segments, recording: Promise.resolve(undefined) });
        await vi.advanceTimersByTimeAsync(0);
        expect(audio().src).toBe('blob:audio/uk/one.mp3');
        const firstEnd = audio().onended!;
        const firstError = audio().onerror!;
        firstEnd();
        await vi.advanceTimersByTimeAsync(149);
        expect(audio().clips).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(1);
        firstEnd();
        firstError();
        expect(audio().src).toBe('blob:audio/uk/label.mp3');
        audio().onended?.();
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().src).toBe('blob:audio/uk/strategy.mp3');
        audio().onended?.();
        await vi.advanceTimersByTimeAsync(150);
        expect(FakeAudio.all).toHaveLength(1);
        expect(audio().clips).toHaveLength(3);
        expect(spoken).toHaveLength(0);
      });

      it('uses the full device utterance if even one segment has no clip', async () => {
        const service = await setup({ мама: 'label.mp3', один: 'one.mp3' });
        service.speak({ text, segments });
        await vi.advanceTimersByTimeAsync(0);
        expect(audio().clips).toEqual([]);
        expect(spoken.map((u) => u.text)).toEqual([text]);
      });

      it('plays only available segments when there is no Ukrainian device voice', async () => {
        voices = [];
        const service = await setup({ мама: 'label.mp3', 'зроби вдих': 'strategy.mp3' });
        service.speak({ text, segments });
        await vi.advanceTimersByTimeAsync(0);
        expect(audio().src).toBe('blob:audio/uk/label.mp3');
        audio().onended?.();
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().src).toBe('blob:audio/uk/strategy.mp3');
        expect(spoken).toHaveLength(0);
      });

      it('cancels a gap on stop or a new tap and ignores stale end events', async () => {
        const service = await setup(manifest);
        service.speak({ text, segments });
        await vi.advanceTimersByTimeAsync(0);
        audio().onended?.();
        service.stop();
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().clips).toHaveLength(1);
        service.speak({ text, segments });
        await vi.advanceTimersByTimeAsync(0);
        audio().onended?.();
        service.speak('мама');
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().clips).toHaveLength(3);
        expect(audio().src).toBe('blob:audio/uk/label.mp3');
        service.speak({ text, segments });
        await vi.advanceTimersByTimeAsync(0);
        const stale = audio().onended;
        service.speak('інше');
        expect(audio().paused).toBe(true);
        stale?.();
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().clips).toHaveLength(4);
        expect(spoken.map((u) => u.text)).toEqual(['інше']);
      });

      it('uses a recording for the whole level and falls back to segments on playback failure', async () => {
        const service = await setup(manifest);
        service.speak({ text, segments, recording: new Blob(['voice']) });
        expect(audio().src).toBe('blob:rec');
        audio().onerror?.();
        await vi.advanceTimersByTimeAsync(0);
        expect(audio().src).toBe('blob:audio/uk/one.mp3');
        audio().onerror?.();
        expect(spoken.map((u) => u.text)).toEqual([text]);
      });
    });

    describe('speech parts', () => {
      const manifest = { я: 'i.mp3', хочу: 'want.mp3', пити: 'drink.mp3' };
      const text = 'я хочу пити';

      async function setup(clips: Record<string, string>) {
        TestBed.resetTestingModule();
        vi.mocked(fetch).mockImplementation(async (url) => audioResponse(String(url)) as Response);
        TestBed.configureTestingModule({
          providers: [
            UkSpeechService,
            storedClips,
            { provide: DictionaryAudioService, useValue: dictionary(clips) },
          ],
        });
        vi.useFakeTimers();
        return TestBed.inject(UkSpeechService);
      }
      afterEach(() => vi.useRealTimers());

      it('plays each word from its own source in order: recording, voice file, then device voice', async () => {
        const service = await setup({ я: 'audio/uk/i.mp3', хочу: 'audio/uk/want.mp3' });
        service.speak({
          text,
          parts: [
            { text: 'я', recording: new Blob(['mine']) },
            { text: 'хочу' },
            { text: 'пити', recording: Promise.resolve(undefined) },
          ],
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(audio().src).toBe('blob:rec');
        audio().onended?.();
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().src).toBe('blob:audio/uk/want.mp3');
        expect(spoken).toHaveLength(0);
        audio().onended?.();
        expect(spoken).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(150);
        // No clip for the last word: only it is read by the device.
        expect(spoken.map((u) => u.text)).toEqual(['пити']);
        expect(audio().clips).toHaveLength(2);
      });

      it('waits for a spoken device word to end before the next recorded word', async () => {
        const service = await setup({ хочу: 'audio/uk/want.mp3' });
        service.speak({
          text,
          parts: [{ text: 'я' }, { text: 'хочу' }, { text: 'пити', recording: new Blob(['x']) }],
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(spoken.map((u) => u.text)).toEqual(['я']);
        await vi.advanceTimersByTimeAsync(1000);
        expect(audio().clips).toHaveLength(0);
        spoken[0].onend?.();
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().src).toBe('blob:audio/uk/want.mp3');
        audio().onended?.();
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().src).toBe('blob:rec');
        expect(spoken).toHaveLength(1);
      });

      it("falls back to the word's voice file when its recording cannot play", async () => {
        const service = await setup(manifest);
        const files = {
          я: 'audio/uk/i.mp3',
          хочу: 'audio/uk/want.mp3',
          пити: 'audio/uk/drink.mp3',
        };
        vi.spyOn(TestBed.inject(DictionaryAudioService), 'urlFor').mockImplementation(
          (word) => files[word as keyof typeof files],
        );
        service.speak({
          text,
          parts: [{ text: 'я', recording: new Blob(['bad']) }, { text: 'хочу' }],
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(audio().src).toBe('blob:rec');
        audio().onerror?.();
        await vi.advanceTimersByTimeAsync(0);
        expect(audio().src).toBe('blob:audio/uk/i.mp3');
        audio().onended?.();
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().src).toBe('blob:audio/uk/want.mp3');
        expect(spoken).toHaveLength(0);
      });

      it('moves on from a device word whose end the device never reports, cancelling the stuck utterance', async () => {
        const cancel = vi.spyOn(speechSynthesis, 'cancel');
        const service = await setup({ хочу: 'audio/uk/want.mp3' });
        service.speak({ text, parts: [{ text: 'я' }, { text: 'хочу' }] });
        await vi.advanceTimersByTimeAsync(0);
        expect(spoken.map((u) => u.text)).toEqual(['я']);
        await vi.advanceTimersByTimeAsync(2700);
        expect(cancel).toHaveBeenCalledOnce();
        spoken[0].onend?.();
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().src).toBe('blob:audio/uk/want.mp3');
        expect(audio().clips).toHaveLength(1);
      });

      it('gives a late-arriving voice the full safety window and never speaks a skipped word later', async () => {
        voices = [];
        const service = await setup({ хочу: 'audio/uk/want.mp3' });
        service.speak({ text, parts: [{ text: 'я' }, { text: 'хочу' }] });
        await vi.advanceTimersByTimeAsync(2500);
        voices = [voice('Compact')];
        await vi.advanceTimersByTimeAsync(250);
        expect(spoken.map((u) => u.text)).toEqual(['я']);
        // 1 s into speaking is still well within the 2.7 s safety limit.
        await vi.advanceTimersByTimeAsync(1000);
        expect(audio().clips).toEqual([]);
        spoken[0].onend?.();
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().src).toBe('blob:audio/uk/want.mp3');

        // When polling gives up with no voice, a voice arriving afterwards must not play the skipped word.
        voices = [];
        service.speak({ text, parts: [{ text: 'я' }, { text: 'хочу' }] });
        await vi.advanceTimersByTimeAsync(3200);
        expect(audio().src).toBe('blob:audio/uk/want.mp3');
        voices = [voice('Compact')];
        await vi.advanceTimersByTimeAsync(500);
        expect(spoken).toHaveLength(1);
      });

      it('skips a word the device cannot say and goes on to the next one', async () => {
        voices = [];
        const service = await setup({ хочу: 'audio/uk/want.mp3' });
        service.speak({ text, parts: [{ text: 'я' }, { text: 'хочу' }] });
        await vi.advanceTimersByTimeAsync(3500);
        expect(audio().src).toBe('blob:audio/uk/want.mp3');
        expect(spoken).toHaveLength(0);
      });

      it('revokes each recording URL on end or stop and does not prefetch a recorded next word', async () => {
        const service = await setup({ я: 'audio/uk/i.mp3', хочу: 'audio/uk/want.mp3' });
        const two = new Blob(['two']);
        const three = new Blob(['three']);
        sources.set(two, 'rec-two');
        sources.set(three, 'rec-three');
        service.speak({
          text,
          parts: [
            { text: 'я' },
            { text: 'хочу', recording: two },
            { text: 'пити', recording: three },
          ],
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(audio().src).toBe('blob:audio/uk/i.mp3');
        expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(['audio/uk/i.mp3']);
        audio().onended?.();
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().src).toBe('blob:rec-two');
        audio().onended?.();
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:rec-two');
        await vi.advanceTimersByTimeAsync(150);
        expect(audio().src).toBe('blob:rec-three');
        service.stop();
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:rec-three');
      });

      it('waits for pending part recordings and drops them if stopped before they arrive', async () => {
        const service = await setup({});
        let resolveFirst!: (blob: Blob) => void;
        const first = new Blob(['one']);
        sources.set(first, 'rec-one');
        service.speak({
          text,
          parts: [{ text: 'я', recording: new Promise<Blob>((r) => (resolveFirst = r)) }],
        });
        expect(audio().clips).toEqual([]);
        resolveFirst(first);
        await vi.advanceTimersByTimeAsync(0);
        expect(audio().src).toBe('blob:rec-one');

        let resolveCancelled!: (blob: Blob) => void;
        service.speak({
          text,
          parts: [{ text: 'я', recording: new Promise<Blob>((r) => (resolveCancelled = r)) }],
        });
        service.stop();
        resolveCancelled(first);
        await vi.advanceTimersByTimeAsync(FIRST_TAP_WAIT_MS);
        expect(audio().clips).toEqual(['blob:rec-one']);
      });

      it('stops the whole sentence on stop and on a new request', async () => {
        const service = await setup({ я: 'audio/uk/i.mp3', хочу: 'audio/uk/want.mp3' });
        const parts = [{ text: 'я' }, { text: 'хочу' }, { text: 'пити' }];
        service.speak({ text, parts });
        await vi.advanceTimersByTimeAsync(0);
        const stale = audio().onended;
        audio().onended?.();
        service.stop();
        stale?.();
        await vi.advanceTimersByTimeAsync(1000);
        expect(audio().clips).toHaveLength(1);
        expect(spoken).toHaveLength(0);

        service.speak({ text, parts });
        await vi.advanceTimersByTimeAsync(0);
        audio().onended?.();
        service.speak('інше');
        await vi.advanceTimersByTimeAsync(1000);
        expect(audio().clips).toHaveLength(2);
        expect(spoken.map((u) => u.text)).toEqual(['інше']);
      });
    });

    it('fetches the dictionary file and plays its blob URL instead of the device voice', async () => {
      const service = TestBed.inject(UkSpeechService);
      service.speak('мама');
      await flush();
      expect(vi.mocked(fetch).mock.calls[0][0]).toBe(files['мама']);
      expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
      expect(FakeAudio.all).toHaveLength(1);
      expect(audio().src).toBe('blob:audio/uk/aaa.mp3');
      expect(spoken).toHaveLength(0);
    });

    it('reuses the 30 most recent URLs, revokes evictions and releases the rest on destroy', async () => {
      const service = TestBed.inject(UkSpeechService);
      vi.spyOn(TestBed.inject(DictionaryAudioService), 'urlFor').mockImplementation(
        (key) => `audio/uk/${key}.mp3`,
      );
      for (let i = 0; i < 30; i++) {
        service.speak(String(i));
        await flush();
      }
      service.speak('0');
      await flush();
      expect(audio().src).toBe('blob:audio/uk/0.mp3');
      expect(fetch).toHaveBeenCalledTimes(30);
      expect(URL.createObjectURL).toHaveBeenCalledTimes(30);
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();

      service.speak('30');
      await flush();
      expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:audio/uk/1.mp3');
      TestBed.resetTestingModule();
      expect(URL.revokeObjectURL).toHaveBeenCalledTimes(31);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:audio/uk/0.mp3');
    });

    it('shares an in-flight fetch across repeated taps and plays only for the last tap', async () => {
      const service = TestBed.inject(UkSpeechService);
      service.speak('мама');
      service.speak('мама');
      await flush();
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(false);
      await flush();
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
      expect(FakeAudio.all).toHaveLength(1);
      expect(audio().clips).toEqual(['blob:audio/uk/aaa.mp3']);
      expect(spoken).toEqual([]);
    });

    it('unlocks the element again on every tap, so a first tap outside a gesture does not lock it', async () => {
      const service = TestBed.inject(UkSpeechService);
      service.speak('мама');
      await flush();
      service.speak('мама');
      await flush();
      const unlocks = audio().played.filter((src) => src.startsWith('data:'));
      expect(unlocks).toHaveLength(2);
      // Each unlock comes right before its clip, never after it.
      expect(
        audio()
          .played.map((src) => (src.startsWith('data:') ? 'u' : 'c'))
          .join(''),
      ).toBe('ucuc');
      expect(audio().src).toBe('blob:audio/uk/aaa.mp3');
      expect(audio().paused).toBe(false);
    });

    it('aborts a superseded MP3 request without clearing its replacement', async () => {
      const service = TestBed.inject(UkSpeechService);
      vi.spyOn(TestBed.inject(DictionaryAudioService), 'urlFor').mockImplementation(
        (key) => `audio/uk/${key}.mp3`,
      );
      let finish!: (response: Response) => void;
      vi.mocked(fetch)
        .mockImplementationOnce(
          (_url, init) =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () =>
                reject(new DOMException('stop', 'AbortError')),
              );
            }),
        )
        .mockReturnValueOnce(new Promise<Response>((resolve) => (finish = resolve)));
      service.speak('мама');
      await flush();
      service.speak('тато');
      expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true);
      await flush();
      service.speak('тато');
      expect(fetch).toHaveBeenCalledTimes(2);
      finish(new Response('mp3', { headers: { 'Content-Type': 'audio/mpeg' } }));
      await flush();
      expect(audio().clips).toHaveLength(1);
      expect(spoken).toEqual([]);
    });

    it('ignores a late dictionary response after a newer tap and a late failure after stop', async () => {
      const service = TestBed.inject(UkSpeechService);
      let finish!: (response: Response) => void;
      let fail!: (error: Error) => void;
      vi.mocked(fetch)
        .mockReturnValueOnce(new Promise<Response>((resolve) => (finish = resolve)))
        .mockReturnValueOnce(new Promise<Response>((_, reject) => (fail = reject)));

      service.speak('мама');
      await flush();
      service.speak('тато');
      expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true);
      finish(new Response('mp3'));
      await flush();
      service.speak('мама');
      await flush();
      service.stop();
      expect(vi.mocked(fetch).mock.calls[1][1]?.signal?.aborted).toBe(true);
      fail(new TypeError('offline'));
      await flush();

      expect(URL.createObjectURL).not.toHaveBeenCalled();
      expect(audio().clips).toEqual([]);
      expect(spoken.map((u) => u.text)).toEqual(['тато']);
    });

    it('falls back on a network failure or HTTP error and retries on the next tap', async () => {
      const service = TestBed.inject(UkSpeechService);
      vi.mocked(fetch)
        .mockRejectedValueOnce(new TypeError('offline'))
        .mockResolvedValueOnce(new Response('missing', { status: 404 }));
      service.speak('мама');
      await flush();
      service.speak('мама');
      await flush();
      expect(spoken.map((u) => u.text)).toEqual(['мама', 'мама']);
      expect(audio().clips).toEqual([]);
      service.speak('мама');
      await flush();
      expect(audio().src).toBe('blob:audio/uk/aaa.mp3');
    });

    it('reads words that have no file with the device voice', () => {
      TestBed.inject(UkSpeechService).speak('невідоме');
      expect(audio().clips).toEqual([]);
      expect(spoken.map((u) => u.text)).toEqual(['невідоме']);
    });

    it('falls back to the device voice when the audio element fails', async () => {
      TestBed.inject(UkSpeechService).speak('мама');
      await flush();
      audio().onerror?.();
      expect(spoken.map((u) => u.text)).toEqual(['мама']);
      expect(audio().paused).toBe(true);
    });

    it('falls back when playback is refused, but not when it is merely interrupted', async () => {
      const service = TestBed.inject(UkSpeechService);
      FakeAudio.playResult = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
      service.speak('мама');
      await flush();
      expect(spoken.map((u) => u.text)).toEqual(['мама']);
      FakeAudio.playResult = () => Promise.reject(new DOMException('new load', 'AbortError'));
      service.speak('мама');
      await flush();
      expect(spoken).toHaveLength(1);
    });

    it('prefers a teacher recording, and releases its blob URL when it stops', () => {
      const service = TestBed.inject(UkSpeechService);
      service.speak({ text: 'мама', recording: new Blob(['x'], { type: 'audio/webm' }) });
      expect(fetch).not.toHaveBeenCalled();
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
      expect(audio().src).toBe('blob:rec');
      expect(spoken).toHaveLength(0);
      audio().onended?.();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:rec');
    });

    it('releases a replaced recording and ignores its late playback rejection', async () => {
      const service = TestBed.inject(UkSpeechService);
      let fail!: (error: Error) => void;
      FakeAudio.playResult = () => new Promise<void>((_, reject) => (fail = reject));
      service.speak({ text: 'інше', recording: new Blob(['x']) });
      FakeAudio.playResult = () => Promise.resolve();
      service.speak('мама');
      expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:rec');
      await flush();
      fail(new DOMException('no', 'NotAllowedError'));
      await flush();
      expect(FakeAudio.all).toHaveLength(1);
      expect(audio().src).toBe('blob:audio/uk/aaa.mp3');
      expect(audio().paused).toBe(false);
      expect(spoken).toEqual([]);
    });

    it('a recording that fails falls back to the dictionary file, then to the device voice', async () => {
      TestBed.inject(UkSpeechService).speak({ text: 'мама', recording: new Blob(['x']) });
      audio().onerror?.();
      await flush();
      expect(audio().src).toBe('blob:audio/uk/aaa.mp3');
      expect(spoken).toHaveLength(0);
      audio().onerror?.();
      expect(spoken.map((u) => u.text)).toEqual(['мама']);
    });

    it('a recording that is refused falls back to the dictionary file too', async () => {
      let first = true;
      FakeAudio.playResult = () => {
        const refuse = first;
        first = false;
        return refuse
          ? Promise.reject(new DOMException('no', 'NotAllowedError'))
          : Promise.resolve();
      };
      TestBed.inject(UkSpeechService).speak({ text: 'мама', recording: new Blob(['x']) });
      await flush();
      expect(audio().src).toBe('blob:audio/uk/aaa.mp3');
      expect(spoken).toHaveLength(0);
    });

    it('a failed recording of a word without a dictionary file goes to the device voice', () => {
      TestBed.inject(UkSpeechService).speak({ text: 'невідоме', recording: new Blob(['x']) });
      audio().onerror?.();
      expect(spoken.map((u) => u.text)).toEqual(['невідоме']);
    });

    describe('a tap that beats the preloading of the voice files', () => {
      let loading: { ready: boolean; loadingNow: boolean; finish: () => void };
      const clip = () => new Blob(['x'], { type: 'audio/webm' });

      beforeEach(() => {
        vi.useFakeTimers();
        let finish!: () => void;
        const done = new Promise<void>((resolve) => (finish = resolve));
        const state = { ready: false, loadingNow: true, finish: () => undefined as void };
        loading = state;
        state.finish = () => {
          state.ready = true;
          state.loadingNow = false;
          finish();
        };
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [
            UkSpeechService,
            storedClips,
            {
              provide: DictionaryAudioService,
              useValue: {
                get ready() {
                  return state.ready;
                },
                get loadingNow() {
                  return state.loadingNow;
                },
                load: () => done,
                urlFor: (t: string) => (state.ready ? files[t] : undefined),
              },
            },
          ],
        });
      });
      afterEach(() => vi.useRealTimers());

      it('unlocks synchronously on the first tap, then plays on that element when ready', async () => {
        const service = TestBed.inject(UkSpeechService);
        expect(FakeAudio.all).toHaveLength(0);
        service.speak('мама');
        expect(audio().played).toEqual([expect.stringMatching(/^data:audio\/wav;base64,/)]);
        expect(audio().paused).toBe(true);
        expect(fetch).not.toHaveBeenCalled();
        expect(spoken).toHaveLength(0);
        loading.finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(audio().src).toBe('blob:audio/uk/aaa.mp3');
        expect(FakeAudio.all).toHaveLength(1);
        expect(spoken).toHaveLength(0);
      });

      it('prefers the recording once it has loaded', async () => {
        const service = TestBed.inject(UkSpeechService);
        let resolve!: (blob: Blob) => void;
        service.speak({ text: 'мама', recording: new Promise<Blob>((r) => (resolve = r)) });
        expect(audio().clips).toEqual([]);
        loading.finish();
        resolve(clip());
        await vi.advanceTimersByTimeAsync(0);
        expect(audio().src).toBe('blob:rec');
      });

      it('gives up after the bound and falls back to the device voice', async () => {
        TestBed.inject(UkSpeechService).speak({
          text: 'мама',
          recording: new Promise<Blob>(() => undefined),
        });
        await vi.advanceTimersByTimeAsync(FIRST_TAP_WAIT_MS - 1);
        expect(spoken).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(2);
        expect(audio().clips).toEqual([]);
        expect(spoken.map((u) => u.text)).toEqual(['мама']);
      });

      it('is cancelled by the next tap, and by stop', async () => {
        const service = TestBed.inject(UkSpeechService);
        service.speak('мама');
        service.speak('невідоме');
        service.speak('мама');
        service.stop();
        loading.finish();
        await vi.advanceTimersByTimeAsync(FIRST_TAP_WAIT_MS * 2);
        expect(audio().clips).toEqual([]);
        expect(spoken).toHaveLength(0);
        service.speak('невідоме');
        expect(spoken.map((u) => u.text)).toEqual(['невідоме']);
      });

      it('the last of several quick taps wins', async () => {
        const service = TestBed.inject(UkSpeechService);
        service.speak('невідоме');
        service.speak('мама');
        loading.finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(FakeAudio.all).toHaveLength(1);
        expect(audio().src).toBe('blob:audio/uk/aaa.mp3');
        expect(spoken).toHaveLength(0);
      });
    });

    it('a new tap stops the previous clip; mute and destroy stop it too', async () => {
      const service = TestBed.inject(UkSpeechService);
      service.speak('мама');
      await flush();
      service.speak('мама');
      expect(audio().paused).toBe(true);
      expect(audio().src).toBe('');
      await flush();
      expect(audio().paused).toBe(false);
      service.setEnabled(false);
      expect(audio().paused).toBe(true);
      service.speak('мама');
      await flush();
      expect(audio().clips).toHaveLength(2);
      service.setEnabled(true);
      service.speak('мама');
      await flush();
      TestBed.resetTestingModule();
      expect(FakeAudio.all).toHaveLength(1);
      expect(audio().paused).toBe(true);
      expect(audio().src).toBe('');
    });
  });
});
