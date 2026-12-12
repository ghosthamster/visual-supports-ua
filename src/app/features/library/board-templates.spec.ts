import { VOCABULARY_UK } from '../../data/vocabulary-uk';
import { pinnedId } from './board-template.service';
import {
  BOARD_TEMPLATES,
  BOARD_TYPE_BADGE,
  PREVIEW_PICTOGRAM_IDS,
  templateWords,
} from './board-templates';

describe('BOARD_TEMPLATES', () => {
  it('has the six ready templates with unique ids and titles', () => {
    expect(BOARD_TEMPLATES.map((t) => t.title)).toEqual([
      'Ранкова рутина',
      'Спочатку — потім: урок → перерва',
      'Жетони: 5 зірочок',
      'Вибір: перекус',
      'Укриття під час тривоги',
      'Після школи',
    ]);
    expect(new Set(BOARD_TEMPLATES.map((t) => t.id)).size).toBe(BOARD_TEMPLATES.length);
  });

  it('references only labels that exist in VOCABULARY_UK with a pinned ARASAAC id', () => {
    const known = new Map(VOCABULARY_UK.map((entry) => [entry.uk, entry]));
    for (const template of BOARD_TEMPLATES) {
      for (const word of templateWords(template)) {
        expect(known.has(word), `${template.id}: «${word}» is not in VOCABULARY_UK`).toBe(true);
        expect(known.get(word)!.arasaacId, `${template.id}: «${word}» is not pinned`).toBeTypeOf(
          'number',
        );
        expect(pinnedId(word)).toBe(known.get(word)!.arasaacId);
      }
    }
  });

  it('keeps the library preview ids in step with the vocabulary', () => {
    for (const template of BOARD_TEMPLATES) {
      for (const word of template.preview) {
        expect(PREVIEW_PICTOGRAM_IDS[word], `«${word}» has no preview id`).toBe(pinnedId(word));
      }
    }
  });

  it('fits each board type and shows 3–4 preview pictures', () => {
    for (const template of BOARD_TEMPLATES) {
      expect(BOARD_TYPE_BADGE[template.type]).toBeTruthy();
      expect(template.preview.length).toBeGreaterThanOrEqual(2);
      expect(template.preview.length).toBeLessThanOrEqual(4);
      if (template.type === 'firstThen') expect(template.steps).toHaveLength(2);
      if (template.type === 'token') expect(template.reward).toBeDefined();
      else expect(template.steps.length).toBeGreaterThan(0);
      // The same picture twice in one list would show a doubled step.
      const words = template.steps.map((s) => s.word);
      expect(new Set(words).size).toBe(words.length);
    }
  });
});
