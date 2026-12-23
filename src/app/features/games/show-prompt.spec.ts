import { describe, expect, it } from 'vitest';
import manifest from '../../../../public/audio/manifest.json';
import { normalizeSpeechText } from '../../core/services/speech-text';
import { CATEGORIES, SETS } from './game-config';
import { SHOW, SHOW_WHERE, showPrompt } from './show-prompt';

const text = (labelUk: string) => showPrompt({ labelUk }).text;

describe('the «Покажи…» prompt', () => {
  it('asks «де» for things and people, and names actions after a colon', () => {
    expect(text('яблуко')).toBe('Покажи, де яблуко');
    expect(text('мати')).toBe('Покажи, де мати');
    expect(text('шорти')).toBe('Покажи, де шорти');
    expect(text('кухар')).toBe('Покажи, де кухар');
    expect(text('читати')).toBe('Покажи: читати');
    expect(text('спокійні руки')).toBe('Покажи: спокійні руки');
    expect(text('не переходити на червоне світло')).toBe('Покажи: не переходити на червоне світло');
    expect(text('додому')).toBe('Покажи: додому');
    expect(text('минулого тижня')).toBe('Покажи: минулого тижня');
    // A teacher's own photo is not in the dictionary.
    expect(text('годувати рибок')).toBe('Покажи: годувати рибок');
    expect(text('Мурчик')).toBe('Покажи, де Мурчик');
  });

  it('speaks from existing voice files', () => {
    const files = manifest as unknown as Record<string, unknown>;
    const known = (files['files'] ?? files) as Record<string, string>;
    for (const part of [SHOW, SHOW_WHERE]) {
      expect(known[normalizeSpeechText(part)], part).toBeTruthy();
    }
    expect(showPrompt({ labelUk: 'читати' }).segments).toEqual(['Покажи', 'читати']);
  });

  it('puts «де» only before nouns among the ready words that end like a verb', () => {
    const wrong = [...SETS, ...CATEGORIES]
      .flatMap(({ labels }) => labels.map(text))
      .filter((prompt) => /^Покажи, де \S+(?:ти|тися|чи)(?: |$)/u.test(prompt));
    const nouns = ['фрукти', 'шорти', 'ноти', 'кастаньєти', 'морепродукти'];
    expect([...new Set(wrong)].sort()).toEqual(nouns.map((noun) => 'Покажи, де ' + noun).sort());
  });
});
