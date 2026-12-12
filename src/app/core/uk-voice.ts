/** Pure helpers that choose the best Ukrainian Web Speech voice. */

export const MIN_VOICE_RATE = 0.7;
export const MAX_VOICE_RATE = 1.2;
export const DEFAULT_VOICE_RATE = 0.9;

/** Lower tier = better sounding. */
export type VoiceTier = 0 | 1 | 2 | 3 | 4 | 5;
export const BASIC_VOICE_TIER: VoiceTier = 5;

type VoiceLike = Pick<SpeechSynthesisVoice, 'lang' | 'name'> &
  Partial<Pick<SpeechSynthesisVoice, 'voiceURI' | 'localService' | 'default'>>;

export function isUkrainianVoice(voice: Pick<SpeechSynthesisVoice, 'lang'>): boolean {
  return /^uk([-_]|$)/i.test(voice.lang ?? '');
}

/** Stable identifier used to remember a chosen voice. */
export function voiceId(voice: VoiceLike): string {
  return voice.voiceURI || voice.name || voice.lang;
}

export function voiceTier(voice: VoiceLike): VoiceTier {
  const name = voice.name ?? '';
  if (/natural|online/i.test(name)) return 0;
  if (/premium/i.test(name)) return 1;
  if (/enhanced/i.test(name)) return 2;
  if (/google/i.test(name)) return 3;
  if (voice.localService === false && !voice.default) return 4;
  return 5;
}

/** Ukrainian voices only, best first; equal tiers keep the engine's order. */
export function rankUkrainianVoices<T extends VoiceLike>(voices: readonly T[]): T[] {
  return voices
    .filter(isUkrainianVoice)
    .map((voice, index) => ({ voice, index, tier: voiceTier(voice) }))
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map((entry) => entry.voice);
}

/** The chosen voice if it still exists, otherwise the best-ranked one. */
export function pickVoice<T extends VoiceLike>(
  voices: readonly T[],
  chosenId?: string | null,
): T | undefined {
  const ranked = rankUkrainianVoices(voices);
  return (chosenId ? ranked.find((v) => voiceId(v) === chosenId) : undefined) ?? ranked[0];
}

/** True when there is no Ukrainian voice, or only a basic-quality one. */
export function onlyBasicVoices(voices: readonly VoiceLike[]): boolean {
  const best = rankUkrainianVoices(voices)[0];
  return !best || voiceTier(best) >= BASIC_VOICE_TIER;
}

export function clampVoiceRate(rate: unknown): number {
  const value = typeof rate === 'number' ? rate : Number.NaN;
  if (!Number.isFinite(value)) return DEFAULT_VOICE_RATE;
  return Math.min(MAX_VOICE_RATE, Math.max(MIN_VOICE_RATE, Math.round(value * 100) / 100));
}
