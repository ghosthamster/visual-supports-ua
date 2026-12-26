import { VOCABULARY_UK, VocabularyCategory, VocabularyEntry } from './vocabulary-uk';

const ALL_CATEGORIES: VocabularyCategory[] = [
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
  'animals',
  'nature',
  'body',
  'clothes',
  'home',
  'transport',
  'descriptors',
  'time',
  'sport',
  'music',
  'holidays',
  'toys',
];

/**
 * Pictogram ids that are deliberately used by more than one entry (id -> labels).
 * Everything else must map to a unique pictogram, so the same symbol never means two things.
 * Currently there are none.
 */
const DELIBERATELY_SHARED_IDS: Record<number, string[]> = {};

/** Lower-case Ukrainian letters, apostrophe (ASCII or typographic), hyphen and spaces. */
const UK_TEXT = /^[а-щьюяєіїґ'’ -]+$/;

/** Teachers type the apostrophe in several ways; compare them as one. */
const normalize = (text: string): string => text.replaceAll('’', "'").replaceAll('ʼ', "'");

const allForms = (entry: VocabularyEntry): string[] => [
  ...new Set([entry.uk, ...(entry.aliases ?? [])].map(normalize)),
];

describe('VOCABULARY_UK', () => {
  it('has between 1200 and 3500 entries', () => {
    expect(VOCABULARY_UK.length).toBeGreaterThanOrEqual(1200);
    expect(VOCABULARY_UK.length).toBeLessThanOrEqual(3500);
  });

  it('pins a pictogram for every entry', () => {
    expect(VOCABULARY_UK.filter((e) => e.arasaacId === undefined).map((e) => e.uk)).toEqual([]);
  });

  it('keeps every pinned pictogram id unique (no id is shared between two words)', () => {
    const ids = VOCABULARY_UK.map((e) => e.arasaacId);
    const duplicated = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect([...new Set(duplicated)]).toEqual([]);
  });

  it('has an English search term on every entry', () => {
    expect(VOCABULARY_UK.filter((e) => e.en.length < 1).map((e) => e.uk)).toEqual([]);
  });

  it('covers the classroom essentials: social phrases, needs, clothing, food, time and safety', () => {
    const known = new Set(VOCABULARY_UK.flatMap(allForms));
    const essentials = [
      'привіт',
      'бувай',
      'дякую',
      'будь ласка',
      'вибач',
      'моя черга',
      'твоя черга',
      'поділися',
      'болить живіт',
      'болить голова',
      'холодно',
      'жарко',
      'голодний',
      'хочу пити',
      'втомився',
      'тиша',
      'обійми',
      'гойдатися',
      'сенсорна кімната',
      'ковдра',
      'логопед',
      'психолог',
      'басейн',
      'музика',
      'англійська',
      'екскурсія',
      'свято',
      'концерт',
      'їдальня',
      'роздягальня',
      'медпункт',
      'бібліотека',
      'спортзал',
      'автобус',
      'машина',
      'магазин',
      'лікарня',
      'шапка',
      'куртка',
      'штани',
      'шкарпетки',
      'черевики',
      'застібнути',
      "зав'язати шнурки",
      'борщ',
      'каша',
      'вареники',
      'млинці',
      'компот',
      'кефір',
      'хліб',
      'суп',
      'банан',
      'груша',
      'печиво',
      'мама',
      'тато',
      'бабуся',
      'дідусь',
      'брат',
      'сестра',
      'друг',
      'асистент',
      'сьогодні',
      'завтра',
      'ранок',
      'вечір',
      'ніч',
      'понеділок',
      'неділя',
      'коридор',
      'ліхтарик',
      'покласти',
      'чекай',
      'не чіпай',
      'дорога',
      'пішохідний перехід',
      'трамвай',
      'їжак',
      'коло',
      'квадрат',
      'нуль',
      "п'ять",
      'десять',
      'веселка',
      'болить вухо',
      'нежить',
      'зубна щітка',
      'умивальник',
      'кран',
      'беруші',
      'батут',
      'доброго ранку',
      'смачного',
      'писанка',
      'прапор україни',
      'котлета',
      'буряк',
    ];
    expect(essentials.filter((word) => !known.has(normalize(word)))).toEqual([]);
  });

  it('maps each Ukrainian word to a single unique pictogram id', () => {
    const idsByWord = new Map<string, Set<number>>();
    for (const entry of VOCABULARY_UK) {
      const key = normalize(entry.uk);
      const set = idsByWord.get(key) ?? new Set<number>();
      if (entry.arasaacId !== undefined) {
        set.add(entry.arasaacId);
      }
      idsByWord.set(key, set);
    }
    const multiIdWords = [...idsByWord].filter(([, ids]) => ids.size !== 1).map(([word]) => word);
    expect(multiIdWords).toEqual([]);
  });

  it('has no duplicate uk labels', () => {
    const labels = VOCABULARY_UK.map((e) => normalize(e.uk));
    const duplicates = labels.filter((label, i) => labels.indexOf(label) !== i);
    expect(duplicates).toEqual([]);
  });

  it('has no alias that collides with another entry (label or alias)', () => {
    const owner = new Map<string, string>();
    const collisions: string[] = [];
    for (const entry of VOCABULARY_UK) {
      for (const form of allForms(entry)) {
        const other = owner.get(form);
        if (other !== undefined && other !== entry.uk) {
          collisions.push(`"${form}" is used by both "${other}" and "${entry.uk}"`);
        }
        owner.set(form, entry.uk);
      }
    }
    expect(collisions).toEqual([]);
  });

  it('uses every category at least once', () => {
    const used = new Set(VOCABULARY_UK.map((e) => e.category));
    expect(ALL_CATEGORIES.filter((c) => !used.has(c))).toEqual([]);
  });

  it('only uses known categories', () => {
    const unknown = VOCABULARY_UK.filter((e) => !ALL_CATEGORIES.includes(e.category));
    expect(unknown.map((e) => e.uk)).toEqual([]);
  });

  it('gives every entry at least one clean English search term', () => {
    for (const entry of VOCABULARY_UK) {
      expect(entry.en.length, entry.uk).toBeGreaterThanOrEqual(1);
      for (const term of entry.en) {
        expect(term, entry.uk).toBe(term.trim());
        expect(term.length, entry.uk).toBeGreaterThan(0);
      }
    }
  });

  it('writes labels and aliases lower case and trimmed', () => {
    for (const entry of VOCABULARY_UK) {
      for (const text of [entry.uk, ...(entry.aliases ?? [])]) {
        expect(text, `"${text}" in "${entry.uk}"`).toBe(text.trim().toLocaleLowerCase('uk'));
        expect(text, `"${text}" in "${entry.uk}"`).not.toMatch(/\s{2,}/);
      }
    }
  });

  it('uses only Ukrainian letters (no Latin or Cyrillic look-alikes), and ASCII apostrophe in labels', () => {
    for (const entry of VOCABULARY_UK) {
      expect(entry.uk, entry.uk).toMatch(UK_TEXT);
      expect(entry.uk, entry.uk).not.toContain('’');
      for (const alias of entry.aliases ?? []) {
        expect(alias, `alias of "${entry.uk}"`).toMatch(UK_TEXT);
      }
    }
  });

  it('does not repeat an alias within an entry or list the label as its own alias', () => {
    // A typographic-apostrophe variant (м’яч next to м'яч) is intentional, so compare raw text.
    for (const entry of VOCABULARY_UK) {
      const aliases = entry.aliases ?? [];
      expect(new Set(aliases).size, entry.uk).toBe(aliases.length);
      expect(aliases, entry.uk).not.toContain(entry.uk);
    }
  });

  it('pins positive integer ARASAAC ids', () => {
    for (const entry of VOCABULARY_UK) {
      if (entry.arasaacId !== undefined) {
        expect(Number.isInteger(entry.arasaacId), entry.uk).toBe(true);
        expect(entry.arasaacId, entry.uk).toBeGreaterThan(0);
      }
    }
  });

  it('pins a unique pictogram per entry, except the documented shared ids', () => {
    const byId = new Map<number, string[]>();
    for (const entry of VOCABULARY_UK) {
      if (entry.arasaacId !== undefined) {
        byId.set(entry.arasaacId, [...(byId.get(entry.arasaacId) ?? []), entry.uk]);
      }
    }
    const shared = new Map([...byId].filter(([, labels]) => labels.length > 1));
    const expected = new Map(
      Object.entries(DELIBERATELY_SHARED_IDS).map(([id, labels]) => [Number(id), labels]),
    );
    expect([...shared].sort()).toEqual([...expected].sort());
  });

  it('pins the new food, school, sensory and social vocabulary', () => {
    const byUk = new Map(VOCABULARY_UK.map((entry) => [entry.uk, entry]));
    const pinned = {
      сирники: 39813,
      паска: 37213,
      колядка: 2778,
      готовий: 32820,
      фітбол: 22194,
      блакитний: 3355,
      інформатика: 9915,
    };
    for (const [label, id] of Object.entries(pinned)) {
      expect(byUk.get(label)?.arasaacId, label).toBe(id);
    }
    expect(byUk.get('сирники')?.aliases).toContain('деруни');
  });

  it('pins visually verified pictogram ids for previously mis-mapped entries', () => {
    const byUk = new Map(VOCABULARY_UK.map((entry) => [entry.uk, entry]));
    const pinned: Record<string, number> = {
      трикутник: 4763,
      горіхи: 20105,
      швидко: 5306,
      писанка: 37466,
      'добрий день': 38592,
      покласти: 6989,
      самостійно: 22147,
      котлета: 26122,
      какати: 16709,
      пісяти: 37457,
      'пішохідний перехід': 3430,
      десять: 29254,
      'крісло колісне': 6212,
      сонечко: 2924,
    };
    for (const [label, expectedId] of Object.entries(pinned)) {
      expect(byUk.get(label)?.arasaacId, label).toBe(expectedId);
    }

    // Removed entries without a verified accurate pictogram must not reappear.
    for (const removed of [
      'гостро',
      'листівка',
      'піаніно',
      'тепло',
      'військовий',
      'сміливий',
      'день матері',
    ]) {
      expect(byUk.has(removed), removed).toBe(false);
    }

    // Reverted pre-existing aliases must resolve to their original entries.
    expect(byUk.get('світлофор')?.aliases).toContain('переходити дорогу');
    expect(byUk.get('ялинка')?.aliases).toContain('новий рік');
  });

  it('finds the pictures of a visit to the dentist by the words of a parent', () => {
    for (const [typed, id] of Object.entries({
      'відкрити рот': 2663,
      'лікувати зуби': 2733,
      'крісло стоматолога': 35173,
    })) {
      const found = VOCABULARY_UK.filter((entry) => allForms(entry).includes(typed));
      expect(
        found.map((entry) => entry.arasaacId),
        typed,
      ).toEqual([id]);
    }
  });
});
