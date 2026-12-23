import { describe, expect, it } from 'vitest';
import { resolveVocabularyEntry } from '../card-sets/card-sets.data';
import {
  BUILTIN_SEQUENCES,
  findBuiltinSequence,
  fitsPlace,
  freeOrderNotes,
  isRightOrder,
} from './sequences';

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

  it('groups only the steps that are free in real life, always side by side', () => {
    const free = BUILTIN_SEQUENCES.flatMap(({ id, steps }) => {
      const groups = [...new Set(steps.flatMap((step) => step.group ?? []))];
      return groups.map((group) => {
        const places = steps.flatMap((step, i) => (step.group === group ? [i] : []));
        expect(places.length, id).toBeGreaterThan(1);
        expect(places.at(-1)! - places[0], `${id}: ${group} is split`).toBe(places.length - 1);
        return [id, ...places.map((i) => steps[i].label)];
      });
    });
    expect(free).toEqual([
      ['dress-winter', 'надіти штани', 'надіти светр'],
      ['dress-winter', 'взути черевики', 'надіти куртку', 'надіти шапку'],
      ['morning', 'застелити ліжко', 'умитися', 'одягнутися', 'поснідати'],
      ['pack-backpack', 'покласти підручник', 'покласти зошит', 'покласти пенал'],
      ['use-toilet', 'надіти штани', 'змити воду'],
      ['go-to-bed', 'надіти піжаму', 'почистити зуби'],
      ['make-tea', 'закип’ятити воду', 'взяти чашку'],
      ['paint-picture', 'взяти аркуш', 'взяти фарби'],
    ]);
    // Something always has one place only, so a tray can always start unsolved.
    for (const { id, steps } of BUILTIN_SEQUENCES) {
      const first = steps.slice(0, 3);
      const onePlace = first.filter(
        ({ group }) => !group || first.filter((step) => step.group === group).length === 1,
      );
      expect(onePlace.length, id).toBeGreaterThan(0);
    }
  });

  it('accepts any order inside a group and nothing else', () => {
    const { steps } = findBuiltinSequence('pack-backpack')!;
    expect(isRightOrder(steps, [0, 1, 2, 3, 4])).toBe(true);
    expect(isRightOrder(steps, [0, 3, 1, 2, 4])).toBe(true);
    expect(isRightOrder(steps, [1, 0, 2, 3, 4])).toBe(false);
    expect(fitsPlace(steps, 1, 3)).toBe(true);
    expect(fitsPlace(steps, 1, 4)).toBe(false);
    // Two groups of one sequence do not mix, and steps without a group never swap.
    const dressing = findBuiltinSequence('dress-winter')!.steps;
    expect(fitsPlace(dressing, 1, 2)).toBe(false);
    expect(isRightOrder(findBuiltinSequence('wash-hands')!.steps, [0, 2, 1, 3])).toBe(false);
  });

  it('says in plain words which steps are interchangeable', () => {
    const notes = (id: string) => freeOrderNotes(findBuiltinSequence(id)!.steps);
    expect(notes('wash-hands')).toEqual([]);
    expect(notes('paint-picture')).toEqual(['Кроки 1 і 2 можна робити в будь-якому порядку.']);
    expect(notes('dress-winter')).toEqual([
      'Кроки 1 і 2 можна робити в будь-якому порядку.',
      'Кроки 3, 4 і 5 можна робити в будь-якому порядку.',
    ]);
  });

  it('shows no sprout or grown plant before the sprout appears', () => {
    const words = findBuiltinSequence('plant-flower')!.steps.map((step) => step.word);
    expect(words).toEqual(['сіяти', 'садова лійка', 'паросток', 'квітка']);
  });
});
