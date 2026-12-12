import { describe, expect, it } from 'vitest';
import {
  getFitzgeraldSpec,
  resolveVocabularyEntry,
  startsWithInfinitive,
} from '../card-sets/card-sets.data';
import { GAME_TOPICS } from './game-topics';

describe('curated picture topics', () => {
  it('keeps group names, source IDs, labels and pinned pictograms distinct', () => {
    expect(new Set(GAME_TOPICS.map((topic) => topic.id)).size).toBe(GAME_TOPICS.length);
    expect(new Set(GAME_TOPICS.map((topic) => topic.name)).size).toBe(GAME_TOPICS.length);
    const labels = GAME_TOPICS.flatMap((topic) => topic.labels);
    const ids = labels.map((label) => resolveVocabularyEntry(label)?.arasaacId);
    expect(new Set(labels).size).toBe(labels.length);
    expect(new Set(ids).size).toBe(labels.length);
  });

  it.each(GAME_TOPICS)('$name has 10–25 pinned picture nouns', ({ labels }) => {
    expect(labels.length).toBeGreaterThanOrEqual(10);
    expect(labels.length).toBeLessThanOrEqual(25);
    for (const label of labels) {
      const entry = resolveVocabularyEntry(label);
      expect(entry?.arasaacId, label).toBeGreaterThan(0);
      expect(getFitzgeraldSpec(entry!.category, label).group, label).toBe('nouns');
      expect(startsWithInfinitive(label), label).toBe(false);
      // Topic colours alone can miss adjectives such as «здоровий» under body.
      expect(label).not.toMatch(/\s|(?:ий|ій)$/u);
    }
  });
});
