import { VOCABULARY_UK } from '../../data/vocabulary-uk';
import { pinnedId } from './board-template.service';
import {
  BOARD_TYPE_BADGE,
  FEATURED_TEMPLATES,
  PREVIEW_PICTOGRAM_IDS,
  TEMPLATE_COUNT,
  TEMPLATE_GROUPS,
  templatePreview,
  templateWords,
} from './board-templates';
import { BOARD_TEMPLATES } from './board-templates.gallery';

describe('BOARD_TEMPLATES', () => {
  it('keeps the six original templates on the library home, in order', () => {
    expect(FEATURED_TEMPLATES.map((t) => t.title)).toEqual([
      'Ранкова рутина',
      'Спочатку — потім: урок → перерва',
      'Жетони: 5 зірочок',
      'Вибір: перекус',
      'Укриття під час тривоги',
      'Після школи',
    ]);
  });

  it('shows the gallery size on the home page link without loading the gallery data', () => {
    expect(TEMPLATE_COUNT).toBe(BOARD_TEMPLATES.length);
    expect(BOARD_TEMPLATES.slice(0, FEATURED_TEMPLATES.length)).toEqual([...FEATURED_TEMPLATES]);
  });

  it('has a large gallery with unique ids and unique titles', () => {
    expect(BOARD_TEMPLATES.length).toBeGreaterThanOrEqual(36);
    expect(new Set(BOARD_TEMPLATES.map((t) => t.id)).size).toBe(BOARD_TEMPLATES.length);
    expect(new Set(BOARD_TEMPLATES.map((t) => t.title)).size).toBe(BOARD_TEMPLATES.length);
  });

  it('writes the renamed labels of the week templates in lower case like the rest of the gallery', () => {
    const weeks = BOARD_TEMPLATES.filter((t) => t.type === 'week');
    expect(weeks.length).toBeGreaterThan(0);
    for (const template of weeks) {
      for (const { word, label } of template.steps) {
        expect(label ?? word, `${template.id}: «${label ?? word}»`).toBe(
          (label ?? word).toLowerCase(),
        );
      }
    }
    const school = weeks.find((t) => t.id === 'school-week')!;
    expect(school.steps.map((s) => s.label ?? s.word)).toContain('читання');
  });

  it('puts every template in a known group and leaves no group empty', () => {
    const ids = TEMPLATE_GROUPS.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const template of BOARD_TEMPLATES) {
      expect(ids, `${template.id}: unknown group «${template.group}»`).toContain(template.group);
    }
    for (const group of TEMPLATE_GROUPS) {
      expect(
        BOARD_TEMPLATES.filter((t) => t.group === group.id).length,
        `group «${group.title}» is empty`,
      ).toBeGreaterThan(0);
    }
  });

  it('has the step-by-step groups the teachers asked for', () => {
    const titles = (group: string) =>
      BOARD_TEMPLATES.filter((t) => t.group === group).map((t) => t.title);
    expect(titles('hygiene')).toEqual(
      expect.arrayContaining([
        'Мити руки крок за кроком',
        'Чистити зуби крок за кроком',
        'Піти в туалет крок за кроком',
        'Прийняти душ крок за кроком',
        'Розчесатися',
      ]),
    );
    expect(titles('clothes')).toEqual(
      expect.arrayContaining(['Одягнутися взимку', 'Роздягнутися в школі', 'Перевзутися']),
    );
    expect(titles('school')).toEqual(
      expect.arrayContaining(['Початок уроку', 'Зібрати рюкзак', 'Перерва', 'У їдальні']),
    );
    expect(titles('home')).toEqual(
      expect.arrayContaining(['Вечірня рутина', 'Лягти спати', 'Прибрати іграшки']),
    );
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
    expect(FEATURED_TEMPLATES.length).toBe(6);
    for (const template of FEATURED_TEMPLATES) {
      expect(template.preview, `${template.id} needs an explicit preview`).toBeDefined();
      for (const word of templatePreview(template)) {
        expect(PREVIEW_PICTOGRAM_IDS[word], `«${word}» has no preview id`).toBe(pinnedId(word));
      }
    }
  });

  it('fits each board type and shows 2–4 preview pictures', () => {
    for (const template of BOARD_TEMPLATES) {
      expect(BOARD_TYPE_BADGE[template.type]).toBeTruthy();
      const preview = templatePreview(template);
      expect(preview.length, `${template.id} preview`).toBeGreaterThanOrEqual(2);
      expect(preview.length, `${template.id} preview`).toBeLessThanOrEqual(4);
      if (template.type === 'firstThen') expect(template.steps).toHaveLength(2);
      if (template.type === 'token') expect(template.reward).toBeDefined();
      else expect(template.steps.length).toBeGreaterThan(0);
      // The same picture twice in one list would show a doubled step.
      const words = template.steps.map((s) => s.word);
      expect(new Set(words).size).toBe(words.length);
    }
  });

  it('stays inside what the editor allows for each board type', () => {
    for (const template of BOARD_TEMPLATES) {
      const count = template.steps.length;
      if (template.type === 'schedule') {
        expect(count, template.id).toBeGreaterThanOrEqual(3);
        expect(count, template.id).toBeLessThanOrEqual(10);
      }
      if (template.type === 'choice') {
        expect(count, template.id).toBeGreaterThanOrEqual(2);
        expect(count, template.id).toBeLessThanOrEqual(4);
      }
      if (template.type === 'token') {
        expect([undefined, 3, 5, 10], template.id).toContain(template.tokenCount);
      } else {
        expect(template.tokenCount, template.id).toBeUndefined();
      }
      if (template.header !== undefined) expect(template.type).toBe('choice');
    }
  });

  it('pins the pictures of the safety boards that were looked at one by one', () => {
    const pictures = (id: string) =>
      BOARD_TEMPLATES.find((t) => t.id === id)!.steps.map((s) => pinnedId(s.word));
    expect(pictures('lost')).toEqual([7195, 13368, 11197, 2824, 9693, 39062]);
    expect(pictures('night-alarm')).toEqual([31857, 39026, 34494, 4945, 13024, 27482, 4553]);
    expect(pictures('minute-of-silence')).toEqual([29518, 7195, 13368, 5936, 37374, 40029]);
    expect(pictures('unknown-object')).toEqual([7195, 11595, 31748, 36544, 4691]);
    expect(pictures('easter')).toEqual([37466, 37213, 3012, 3118, 39520, 37517]);
  });

  it('names every step, and a rename is never empty or the same as the word', () => {
    for (const template of BOARD_TEMPLATES) {
      for (const s of [...template.steps, ...(template.reward ? [template.reward] : [])]) {
        expect(s.word.trim(), template.id).not.toBe('');
        if (s.label !== undefined) {
          expect(s.label.trim(), `${template.id}: «${s.word}»`).not.toBe('');
          expect(s.label, `${template.id}: «${s.word}» renamed to itself`).not.toBe(s.word);
        }
      }
    }
  });

  it('has step-by-step schedules of 4–8 steps for the daily skills', () => {
    const washHands = BOARD_TEMPLATES.find((t) => t.id === 'wash-hands')!;
    expect(washHands.type).toBe('schedule');
    expect(washHands.steps).toHaveLength(7);
    const winter = BOARD_TEMPLATES.find((t) => t.id === 'dress-winter')!;
    expect(winter.steps.map((s) => s.word)).toEqual([
      'штани',
      'светр',
      'шкарпетки',
      'черевики',
      'куртка',
      'шапка',
      'шарф',
      'рукавички',
    ]);
  });
});
