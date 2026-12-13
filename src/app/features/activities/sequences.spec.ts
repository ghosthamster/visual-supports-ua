import { describe, expect, it } from 'vitest';
import { resolveVocabularyEntry } from '../card-sets/card-sets.data';
import { BUILTIN_SEQUENCES, findBuiltinSequence } from './sequences';

describe('built-in sequences', () => {
  it('provides at least 32 distinct sequences of 3–6 steps', () => {
    expect(BUILTIN_SEQUENCES.length).toBeGreaterThanOrEqual(32);
    expect(new Set(BUILTIN_SEQUENCES.map((seq) => seq.id)).size).toBe(BUILTIN_SEQUENCES.length);
    expect(new Set(BUILTIN_SEQUENCES.map((seq) => seq.title)).size).toBe(BUILTIN_SEQUENCES.length);
    for (const seq of BUILTIN_SEQUENCES) {
      expect(seq.steps.length, seq.id).toBeGreaterThanOrEqual(3);
      expect(seq.steps.length, seq.id).toBeLessThanOrEqual(6);
      expect(findBuiltinSequence(seq.id)).toBe(seq);
    }
  });

  it.each(BUILTIN_SEQUENCES.map((seq) => [seq.id, seq] as const))(
    '«%s» resolves every step word to a distinct dictionary entry with an ARASAAC pictogram',
    (_id, seq) => {
      const seenIds = new Set<number>();
      for (const step of seq.steps) {
        const entry = resolveVocabularyEntry(step.word);
        expect(entry, `${seq.id}: missing word "${step.word}"`).toBeDefined();
        expect(entry?.arasaacId, `${seq.id}: word "${step.word}" has no arasaacId`).toBeGreaterThan(
          0,
        );
        expect(
          seenIds.has(entry!.arasaacId!),
          `${seq.id}: duplicate pictogram ${entry!.arasaacId} for "${step.word}"`,
        ).toBe(false);
        seenIds.add(entry!.arasaacId!);
        expect(
          step.label.trim().length,
          `${seq.id}: empty label for "${step.word}"`,
        ).toBeGreaterThan(0);
      }
    },
  );

  it('uses «надіти» for clothes and «взути» only for shoes in captions', () => {
    const labels = BUILTIN_SEQUENCES.flatMap((seq) => seq.steps.map((step) => step.label));
    // «одягнути» is for dressing someone else; the child puts clothes on themselves.
    expect(labels.filter((label) => /одягн|одягат|одягти/.test(label))).toEqual(['одягнутися']);
    const shoeCaptions = labels.filter((text) => /^взут(и|ися)(\s|$)/.test(text));
    expect(shoeCaptions).toEqual(['взути черевики', 'взути чоботи', 'взути кросівки']);
  });

  it('keeps pictures that match their captions', () => {
    const byId = new Map(BUILTIN_SEQUENCES.map((seq) => [seq.id, seq]));
    // Regression: rinsing showed a shower, painting a pencil drawing, the toilet had no trousers step.
    const words = (id: string) => byId.get(id)!.steps.map((step) => step.word);
    expect(words('wash-hands')).not.toContain('полоскати');
    expect(words('brush-teeth')).toContain('полоскати рот');
    expect(words('paint-picture')).toContain('малювати фарбами');
    expect(words('use-toilet')).toContain('надіти штани');
    // The slip-on shoe has no laces, and the generic queue is at a train station.
    expect(words('put-on-shoes')).toContain('перевзутися');
    expect(words('go-to-doctor')).toContain('зал очікування');
    expect(words('feed-cat')).not.toContain('миска для собаки');
  });
});
