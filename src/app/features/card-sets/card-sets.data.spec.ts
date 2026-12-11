import { describe, expect, it } from 'vitest';
import { VOCABULARY_UK, VocabularyCategory } from '../../data/vocabulary-uk';
import {
  arasaacImageUrl,
  CARD_SETS_PRESETS,
  FITZGERALD_KEY,
  formatCardCountUk,
  getFitzgeraldSpec,
  resolvePresetCards,
  searchVocabularyForCards,
} from './card-sets.data';

describe('card-sets.data', () => {
  it('defines all 7 expected preset sets with unique ids and valid metadata', () => {
    const ids = CARD_SETS_PRESETS.map((set) => set.id);
    expect(new Set(ids).size).toBe(CARD_SETS_PRESETS.length);
    expect(CARD_SETS_PRESETS.map((set) => set.titleUk)).toEqual([
      'Прохання',
      'Емоції',
      'Шкільний день',
      'Гігієна',
      'Їжа',
      'Ігри та винагороди',
      'Безпека',
    ]);

    for (const preset of CARD_SETS_PRESETS) {
      expect(preset.descriptionUk.trim().length).toBeGreaterThan(10);
      expect(preset.labels.length).toBeGreaterThanOrEqual(4);
      expect(new Set(preset.labels).size).toBe(preset.labels.length);
    }
  });

  it('references only exact uk labels that exist in VOCABULARY_UK with pinned arasaacId', () => {
    const vocabByUk = new Map(VOCABULARY_UK.map((entry) => [entry.uk, entry]));
    const missing: string[] = [];
    const missingId: string[] = [];

    for (const preset of CARD_SETS_PRESETS) {
      for (const label of preset.labels) {
        const entry = vocabByUk.get(label);
        if (!entry) {
          missing.push(`${preset.id}: "${label}"`);
        } else if (!entry.arasaacId) {
          missingId.push(`${preset.id}: "${label}"`);
        }
      }
    }

    expect(missing).toEqual([]);
    expect(missingId).toEqual([]);
  });

  it('resolves every preset label to a card with a 500px ARASAAC static URL', () => {
    for (const preset of CARD_SETS_PRESETS) {
      const cards = resolvePresetCards(preset);
      expect(cards).toHaveLength(preset.labels.length);
      for (const card of cards) {
        expect(card.imageUrl).toBe(arasaacImageUrl(card.arasaacId));
        expect(card.imageUrl).toMatch(
          /^https:\/\/static\.arasaac\.org\/pictograms\/\d+\/\d+_500\.png$/,
        );
        expect(card.enabled).toBe(true);
      }
    }
  });

  it('maps every VocabularyCategory to a documented Fitzgerald colour group', () => {
    const allCategories: VocabularyCategory[] = [
      'routine',
      'hygiene',
      'food',
      'school',
      'play',
      'emotions',
      'requests',
      'people',
      'places',
      'actions',
      'rewards',
    ];

    expect(FITZGERALD_KEY.map((item) => item.group)).toEqual([
      'people',
      'actions',
      'nouns',
      'emotions',
      'requests',
    ]);

    for (const category of allCategories) {
      const spec = getFitzgeraldSpec(category);
      expect(spec.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(spec.categories).toContain(category);
    }

    expect(getFitzgeraldSpec('people').group).toBe('people');
    expect(getFitzgeraldSpec('actions').group).toBe('actions');
    expect(getFitzgeraldSpec('food').group).toBe('nouns');
    expect(getFitzgeraldSpec('emotions').group).toBe('emotions');
    expect(getFitzgeraldSpec('requests').group).toBe('requests');
  });

  it('searches VOCABULARY_UK by label and alias (case and apostrophe insensitive)', () => {
    const byLabel = searchVocabularyForCards('ЯБЛУКО');
    expect(byLabel[0]?.uk).toBe('яблуко');

    const byAlias = searchVocabularyForCards('сирена');
    expect(byAlias.some((entry) => entry.uk === 'повітряна тривога')).toBe(true);

    const byApostrophe = searchVocabularyForCards('м’яч');
    expect(byApostrophe[0]?.uk).toBe("м'яч");

    expect(searchVocabularyForCards('   ')).toEqual([]);
  });

  it('formats Ukrainian card counts with correct pluralisation', () => {
    expect(formatCardCountUk(1)).toBe('1 картка');
    expect(formatCardCountUk(2)).toBe('2 картки');
    expect(formatCardCountUk(5)).toBe('5 карток');
    expect(formatCardCountUk(12)).toBe('12 карток');
    expect(formatCardCountUk(21)).toBe('21 картка');
    expect(formatCardCountUk(24)).toBe('24 картки');
  });
});
