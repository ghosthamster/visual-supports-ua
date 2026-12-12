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
    settings.setVoice('Compact');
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
    expect(settings.voiceURI()).toBe('lesya');
    expect(settings.rate()).toBe(1.2);
    settings.setRate(0.8);
    expect(JSON.parse(localStorage.getItem(VOICE_STORAGE_KEY) ?? '{}')).toEqual({
      voiceURI: 'lesya',
      rate: 0.8,
    });
    settings.reset();
    expect(settings.voiceURI()).toBeNull();
    expect(settings.rate()).toBe(0.9);
    expect(localStorage.getItem(VOICE_STORAGE_KEY)).toBeNull();
  });

  it('ignores corrupt stored data', () => {
    localStorage.setItem(VOICE_STORAGE_KEY, '{nope');
    const settings = TestBed.inject(VoiceSettingsService);
    expect(settings.voiceURI()).toBeNull();
    expect(settings.rate()).toBe(0.9);
  });
});
