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

/**
 * Stable identifier used to remember a chosen voice. Some engines reuse one voiceURI for several
 * voices, so the name and language are part of the id.
 */
export function voiceId(voice: VoiceLike): string {
  return [voice.voiceURI ?? '', voice.name ?? '', voice.lang ?? ''].join('|');
}

/** Online voices may send the spoken text to the browser maker's service. */
export function isRemoteVoice(voice: Partial<Pick<SpeechSynthesisVoice, 'localService'>>): boolean {
  return voice.localService === false;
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

/** Ukrainian voices only, best first; equal tiers keep the engine's order; duplicates dropped. */
export function rankUkrainianVoices<T extends VoiceLike>(voices: readonly T[]): T[] {
  const seen = new Set<string>();
  return voices
    .filter(isUkrainianVoice)
    .filter((voice) => {
      const id = voiceId(voice);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .map((voice, index) => ({ voice, index, tier: voiceTier(voice) }))
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map((entry) => entry.voice);
}

export interface PickOptions {
  /** False when offline or after an online voice failed: local voices win over remote ones. */
  allowRemote?: boolean;
}

/** The best-ranked local voice, falling back to any voice when none is local. */
export function bestLocalVoice<T extends VoiceLike>(voices: readonly T[]): T | undefined {
  const ranked = rankUkrainianVoices(voices);
  return ranked.find((v) => !isRemoteVoice(v)) ?? ranked[0];
}

/**
 * The chosen voice if it still exists (and may be used), otherwise the best-ranked one.
 * Without `allowRemote`, online voices are only used when no local Ukrainian voice exists.
 */
export function pickVoice<T extends VoiceLike>(
  voices: readonly T[],
  chosenId?: string | null,
  { allowRemote = true }: PickOptions = {},
): T | undefined {
  const ranked = rankUkrainianVoices(voices);
  const usable = (v: T) => allowRemote || !isRemoteVoice(v);
  const chosen = chosenId ? ranked.find((v) => voiceId(v) === chosenId) : undefined;
  if (chosen && usable(chosen)) return chosen;
  return ranked.find(usable) ?? ranked[0];
}

/** True when there is no Ukrainian voice, or only a basic-quality one. */
export function onlyBasicVoices(voices: readonly VoiceLike[]): boolean {
  const best = rankUkrainianVoices(voices)[0];
  return !best || voiceTier(best) >= BASIC_VOICE_TIER;
}

export function clampVoiceRate(rate: unknown): number {
  const value = typeof rate === 'number' ? rate : Number.NaN;
  if (!Number.isFinite(value)) return DEFAULT_VOICE_RATE;
  const stepped = Math.round(value * 20) / 20; // the slider moves in 0.05 steps
  return Math.min(MAX_VOICE_RATE, Math.max(MIN_VOICE_RATE, stepped));
}

/** «0,9×» for the speed label. */
export function formatVoiceRate(rate: number): string {
  return `${String(clampVoiceRate(rate)).replace('.', ',')}×`;
}
