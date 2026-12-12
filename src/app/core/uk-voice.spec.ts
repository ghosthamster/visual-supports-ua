import {
  clampVoiceRate,
  formatVoiceRate,
  DEFAULT_VOICE_RATE,
  onlyBasicVoices,
  pickVoice,
  rankUkrainianVoices,
  voiceId,
} from './uk-voice';

const v = (name: string, extra: Partial<SpeechSynthesisVoice> = {}) =>
  ({
    name,
    lang: 'uk-UA',
    voiceURI: name,
    localService: true,
    default: false,
    ...extra,
  }) as SpeechSynthesisVoice;

describe('uk-voice', () => {
  it('keeps only Ukrainian voices and ranks natural > premium > enhanced > google > remote > rest', () => {
    const voices = [
      v('Compact'),
      v('Remote', { localService: false }),
      v('Google українська'),
      v('Lesya (Enhanced)'),
      v('Samantha', { lang: 'en-US' }),
      v('Lesya (Premium)'),
      v('Microsoft Polina Online (Natural)'),
      v('Ostap', { lang: 'uk_UA' }),
    ];
    expect(rankUkrainianVoices(voices).map((x) => x.name)).toEqual([
      'Microsoft Polina Online (Natural)',
      'Lesya (Premium)',
      'Lesya (Enhanced)',
      'Google українська',
      'Remote',
      'Compact',
      'Ostap',
    ]);
  });

  it('does not treat a remote default voice as better than the rest and keeps engine order', () => {
    const voices = [v('A'), v('B', { localService: false, default: true }), v('C')];
    expect(rankUkrainianVoices(voices).map((x) => x.name)).toEqual(['A', 'B', 'C']);
  });

  it('picks the chosen voice by voiceURI, otherwise the best one', () => {
    const voices = [v('Compact'), v('Lesya (Enhanced)', { voiceURI: 'lesya' })];
    expect(pickVoice(voices, 'Compact|Compact|uk-UA')?.name).toBe('Compact');
    expect(pickVoice(voices, 'gone')?.name).toBe('Lesya (Enhanced)');
    expect(pickVoice(voices, null)?.name).toBe('Lesya (Enhanced)');
    expect(pickVoice([v('x', { lang: 'en-US' })], null)).toBeUndefined();
  });

  it('falls back to name or lang when a voice has no voiceURI', () => {
    expect(voiceId({ lang: 'uk-UA', name: 'N' })).toBe('|N|uk-UA');
    expect(voiceId({ lang: 'uk' } as SpeechSynthesisVoice)).toBe('||uk');
  });

  it('detects when only basic voices exist', () => {
    expect(onlyBasicVoices([])).toBe(true);
    expect(onlyBasicVoices([v('Compact')])).toBe(true);
    expect(onlyBasicVoices([v('Compact'), v('Google українська')])).toBe(false);
  });

  it('clamps the rate to 0.7–1.2 with a 0.9 default', () => {
    expect(clampVoiceRate(0.1)).toBe(0.7);
    expect(clampVoiceRate(3)).toBe(1.2);
    expect(clampVoiceRate(1.05)).toBe(1.05);
    expect(clampVoiceRate(0.913)).toBe(0.9);
    expect(formatVoiceRate(0.9)).toBe('0,9×');
    expect(clampVoiceRate('x')).toBe(DEFAULT_VOICE_RATE);
    expect(clampVoiceRate(Number.NaN)).toBe(0.9);
  });
});
