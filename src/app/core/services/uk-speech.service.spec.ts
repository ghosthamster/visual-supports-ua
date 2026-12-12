import { TestBed } from '@angular/core/testing';
import { UkSpeechService } from './uk-speech.service';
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
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => voices,
      cancel: () => undefined,
      speak: (u: FakeUtterance) => spoken.push(u),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    TestBed.configureTestingModule({ providers: [UkSpeechService] });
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

    it('lists voices that arrive after startup and gives up after about 3 seconds', () => {
      voices = [];
      const service = TestBed.inject(UkSpeechService);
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
});
