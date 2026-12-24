import { describe, expect, it } from 'vitest';
import { VOCABULARY_UK, VocabularyCategory } from '../../data/vocabulary-uk';
import {
  arasaacImageUrl,
  CARD_SETS_PRESETS,
  CARD_SETS_PRINT_SETTINGS_KEY,
  cardSetCaptions,
  DEFAULT_CARD_SETS_PRINT_SETTINGS,
  FITZGERALD_GROUP_OVERRIDES,
  FITZGERALD_KEY,
  formatCardCountUk,
  getFitzgeraldSpec,
  loadCardSetsPrintSettings,
  resolvePresetCards,
  saveCardSetsPrintSettings,
  searchVocabularyForCards,
  startsWithInfinitive,
  WORD_CARD_SETS,
} from './card-sets.data';

describe('card-sets.data', () => {
  it('defines all 63 expected preset sets with stable existing ids and valid metadata', () => {
    const ids = CARD_SETS_PRESETS.map((set) => set.id);
    expect(new Set(ids).size).toBe(CARD_SETS_PRESETS.length);
    expect(ids.slice(0, 7)).toEqual([
      'requests',
      'emotions',
      'school-day',
      'hygiene',
      'food',
      'play-rewards',
      'safety',
    ]);
    expect(CARD_SETS_PRESETS.map((set) => set.titleUk)).toEqual([
      'Прохання',
      'Емоції',
      'Шкільний день',
      'Гігієна',
      'Їжа',
      'Ігри та винагороди',
      'Безпека',
      'Одяг і одягання',
      'Тіло і самопочуття',
      'Інструкції на уроці',
      'Правила класу',
      'Прохання на уроці',
      'Предмети НУШ: 1–4 класи',
      'Підписи для полиць і зон класу',
      'Транспорт',
      'Тварини',
      'Кольори і форми',
      'Числа 0–10',
      'Погода і пори року',
      'Сенсорні потреби',
      'Ввічливі слова',
      'Свята',
      'Українська кухня',
      'Домашні тварини',
      'Дикі тварини',
      'Птахи і комахи',
      'Морські мешканці',
      'Природа',
      'Частини тіла',
      'Професії',
      'Музичні інструменти',
      'Фрукти та овочі',
      'Ознаки і протилежності',
      'Час і календар',
      'Спорт',
      'Іграшки',
      'Свята: дати і традиції',
      'Професії 2',
      'У місті',
      'Почуття 2',
      'Кухня і їжа 2',
      'Домашні справи',
      'Мої улюблені заняття',
      'Сенсорна перерва',
      'На кухні',
      'Готуємо разом',
      'Прибираємо вдома',
      'Ванна кімната',
      'Шкільне приладдя',
      'Форми й візерунки',
      'Де? Просторові слова',
      'Скільки? Кількість і порівняння',
      'Супи, каші й гарніри',
      'Перекуси',
      'Напої',
      'Лікарі й здоров’я',
      'Родина',
      'Фрази для спілкування',
      'Що відчуває тіло',
      'Рухи на фізкультурі',
      'День народження',
      'Люди в школі',
      'Місця в школі',
    ]);

    for (const preset of CARD_SETS_PRESETS) {
      expect(preset.descriptionUk.trim().length).toBeGreaterThan(10);
      expect(preset.labels.length).toBeGreaterThanOrEqual(8);
      expect(preset.labels.length).toBeLessThanOrEqual(24);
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

  it('resolves every preset label to a unique card with a 500px ARASAAC static URL', () => {
    for (const preset of CARD_SETS_PRESETS) {
      const cards = resolvePresetCards(preset);
      expect(cards, preset.id).toHaveLength(preset.labels.length);
      expect(new Set(cards.map((card) => card.arasaacId)).size, preset.id).toBe(cards.length);
      for (const card of cards) {
        expect(card.imageUrl).toBe(arasaacImageUrl(card.arasaacId));
        expect(card.imageUrl).toMatch(
          /^https:\/\/static\.arasaac\.org\/pictograms\/\d+\/\d+_500\.png$/,
        );
        expect(card.enabled).toBe(true);
      }
    }
  });

  it('only declares FITZGERALD_GROUP_OVERRIDES for labels that exist in VOCABULARY_UK', () => {
    const vocabLabels = new Set(VOCABULARY_UK.map((entry) => entry.uk));
    const unknown = Object.keys(FITZGERALD_GROUP_OVERRIDES).filter(
      (label) => !vocabLabels.has(label),
    );
    expect(unknown).toEqual([]);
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

  it('colours cards by word type rather than by vocabulary topic', () => {
    const groupOf = (label: string): string => {
      const card = resolvePresetCards({
        id: 't',
        titleUk: 't',
        descriptionUk: 't',
        labels: [label],
      })[0];
      return card.fitzgeraldGroup;
    };

    // Verbs stored under food, hygiene, school, play and routine topics are green.
    for (const verb of [
      'пити',
      'їсти',
      'читати',
      'мити руки',
      'гратися',
      'йти до школи',
      'малювати',
      'взутися',
      'відкрити книгу',
      'задути свічки',
    ]) {
      expect(groupOf(verb), verb).toBe('actions');
    }
    // Nouns stay orange, people yellow, feelings blue, social phrases pink.
    for (const noun of [
      'вода',
      'яблуко',
      'мило',
      "м'яч",
      'туалет',
      'сніданок',
      'трамвай',
      'їжак',
      "п'ять",
      'писанка',
      'котлета',
    ]) {
      expect(groupOf(noun), noun).toBe('nouns');
    }
    // Descriptors (colours, shapes, sizes, opposites) share the blue state/description colour.
    for (const descriptor of ['червоний', 'коло', 'великий', 'мокрий', 'новий', 'холодний']) {
      expect(groupOf(descriptor), descriptor).toBe('emotions');
    }
    for (const person of ['вчитель', 'кухар', 'тренер']) {
      expect(groupOf(person), person).toBe('people');
    }
    for (const feeling of [
      'сумний',
      'втомлений',
      'мені боляче',
      'болить вухо',
      'нежить',
      'солодкий',
      'слизько',
      'розбито',
      'повний',
      'порожній',
    ]) {
      expect(groupOf(feeling), feeling).toBe('emotions');
    }
    for (const phrase of [
      'так',
      'ні',
      'допоможи',
      'стоп',
      'ще',
      'готово',
      'молодець',
      'доброго ранку',
      'смачного',
      'не чіпай',
    ]) {
      expect(groupOf(phrase), phrase).toBe('requests');
    }
  });

  it('pins visually distinct pictograms for easily confused cards', () => {
    const idOf = (label: string) => VOCABULARY_UK.find((entry) => entry.uk === label)?.arasaacId;
    const confusable = ['йти до школи', 'додому', 'перерва', 'готово', 'спокійні руки'];
    const ids = confusable.map(idOf);
    expect(ids.every((id) => typeof id === 'number')).toBe(true);
    expect(new Set(ids).size).toBe(confusable.length);
    expect(idOf('сховатися')).toBeDefined();
  });

  it('uses the updated transport description and excludes approximate pictograms from Ukrainian cuisine', () => {
    const transport = CARD_SETS_PRESETS.find((set) => set.id === 'transport');
    expect(transport?.descriptionUk).toBe('Види транспорту, світлофор і пішохідний перехід.');

    const cuisine = CARD_SETS_PRESETS.find((set) => set.id === 'ukrainian-cuisine');
    expect(cuisine?.labels.length).toBeGreaterThanOrEqual(8);
    expect(cuisine?.labels).not.toContain('компот');
    expect(cuisine?.labels).not.toContain('каша');
    expect(cuisine?.labels).not.toContain('вареники');
  });

  describe('print settings persistence', () => {
    function memoryStorage(initial: Record<string, string> = {}): Storage {
      const data = new Map(Object.entries(initial));
      return {
        get length() {
          return data.size;
        },
        clear: () => data.clear(),
        getItem: (key) => data.get(key) ?? null,
        key: (index) => Array.from(data.keys())[index] ?? null,
        removeItem: (key) => void data.delete(key),
        setItem: (key, value) => void data.set(key, value),
      };
    }

    it('round-trips settings through storage', () => {
      const storage = memoryStorage();
      const settings = {
        size: 'L',
        font: 'Andika',
        letterCase: 'lower',
        labelPosition: 'above',
        coloredBorder: true,
        keyring: true,
      } as const;
      saveCardSetsPrintSettings(settings, storage);
      expect(loadCardSetsPrintSettings(storage)).toEqual(settings);
    });

    it('falls back to defaults for missing, corrupt or invalid data', () => {
      expect(loadCardSetsPrintSettings(null)).toEqual(DEFAULT_CARD_SETS_PRINT_SETTINGS);
      expect(loadCardSetsPrintSettings(memoryStorage())).toEqual(DEFAULT_CARD_SETS_PRINT_SETTINGS);
      expect(
        loadCardSetsPrintSettings(memoryStorage({ [CARD_SETS_PRINT_SETTINGS_KEY]: '{oops' })),
      ).toEqual(DEFAULT_CARD_SETS_PRINT_SETTINGS);
      expect(
        loadCardSetsPrintSettings(
          memoryStorage({
            [CARD_SETS_PRINT_SETTINGS_KEY]: JSON.stringify({
              size: 'XL',
              font: 5,
              keyring: 'yes',
              coloredBorder: true,
            }),
          }),
        ),
      ).toEqual({ ...DEFAULT_CARD_SETS_PRINT_SETTINGS, coloredBorder: true });
    });

    it('never throws when storage is unavailable', () => {
      const broken = {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('quota');
        },
      } as unknown as Storage;
      expect(loadCardSetsPrintSettings(broken)).toEqual(DEFAULT_CARD_SETS_PRINT_SETTINGS);
      expect(() =>
        saveCardSetsPrintSettings(DEFAULT_CARD_SETS_PRINT_SETTINGS, broken),
      ).not.toThrow();
    });
  });

  it('searches VOCABULARY_UK by label and alias (case and apostrophe insensitive)', () => {
    const byLabel = searchVocabularyForCards('ЯБЛУКО', VOCABULARY_UK);
    expect(byLabel[0]?.uk).toBe('яблуко');

    const byAlias = searchVocabularyForCards('сирена', VOCABULARY_UK);
    expect(byAlias.some((entry) => entry.uk === 'повітряна тривога')).toBe(true);

    const byApostrophe = searchVocabularyForCards('м’яч', VOCABULARY_UK);
    expect(byApostrophe[0]?.uk).toBe("м'яч");

    expect(searchVocabularyForCards('   ', VOCABULARY_UK)).toEqual([]);
  });

  it('ranks an exact alias ahead of label prefixes and keeps it within the result limit', () => {
    const grati = searchVocabularyForCards('грати', VOCABULARY_UK);
    expect(grati[0]?.uk).toBe('гратися');
    // Many «грати в …» labels start with the query; none of them may push «гратися» out.
    expect(grati.length).toBeGreaterThan(1);
    expect(searchVocabularyForCards('грати', VOCABULARY_UK, 1)[0]?.uk).toBe('гратися');

    // «гра» is an alias of «гратися»; «гра…» labels come after it.
    expect(searchVocabularyForCards('гра', VOCABULARY_UK)[0]?.uk).toBe('гратися');

    // An exact label still wins over an exact alias of another entry.
    const exactLabel = searchVocabularyForCards('пити', VOCABULARY_UK);
    expect(exactLabel[0]?.uk).toBe('пити');

    // «пере…»: every result starts with, or contains, the query; the order is deterministic.
    const pere = searchVocabularyForCards('пере', VOCABULARY_UK);
    expect(pere).toHaveLength(12);
    expect(
      pere.every(
        (entry) => entry.uk.includes('пере') || entry.aliases?.some((a) => a.includes('пере')),
      ),
    ).toBe(true);
    expect(searchVocabularyForCards('пере', VOCABULARY_UK)).toEqual(pere);
  });

  it('colours every verb with the verb colour, wherever its topic category is', () => {
    const verbs = [
      ['відчиняти двері', 'home'],
      ['зачиняти двері', 'home'],
      ['зачиняти вікно', 'home'],
      ['дути свічки', 'holidays'],
      ['задути свічки', 'holidays'],
      ['радити', 'people'],
      ['грати в шахи', 'play'],
      ['чистити зуби', 'hygiene'],
      ['сумувати', 'emotions'],
      ['мерзнути', 'nature'],
    ] as const;
    for (const [label, category] of verbs) {
      expect(startsWithInfinitive(label), label).toBe(true);
      expect(getFitzgeraldSpec(category, label).group, label).toBe('actions');
    }
    // Pairs agree with each other.
    expect(getFitzgeraldSpec('home', 'зачиняти двері').group).toBe(
      getFitzgeraldSpec('home', 'відчиняти двері').group,
    );
    expect(getFitzgeraldSpec('holidays', 'дути свічки').group).toBe(
      getFitzgeraldSpec('holidays', 'задути свічки').group,
    );
  });

  it('keeps plural nouns and adverbs that only look like infinitives in their topic colour', () => {
    for (const [label, category, group] of [
      ['фрукти', 'food', 'nouns'],
      ['шорти', 'clothes', 'nouns'],
      ['ноти', 'music', 'nouns'],
      ['кастаньєти', 'music', 'nouns'],
      ['мати', 'people', 'people'],
      ['морепродукти', 'food', 'nouns'],
      ['навпроти', 'descriptors', 'emotions'],
    ] as const) {
      expect(startsWithInfinitive(label), label).toBe(false);
      expect(getFitzgeraldSpec(category, label).group, label).toBe(group);
    }
  });

  it('colours no dictionary label that starts with an infinitive as a noun, person or descriptor', () => {
    const wrong = VOCABULARY_UK.filter(
      (entry) =>
        startsWithInfinitive(entry.uk) &&
        getFitzgeraldSpec(entry.category, entry.uk).group !== 'actions',
    ).map((entry) => entry.uk);
    expect(wrong).toEqual([]);
  });

  it('gives professions and people filed under other topics the people colour', () => {
    for (const [label, category] of [
      ['воротар', 'sport'],
      ['чемпіон', 'sport'],
      ['вокаліст', 'music'],
      ['гітарист', 'music'],
      ['випускник', 'school'],
      ['хірург', 'people'],
      ['футболіст', 'people'],
    ] as const) {
      expect(getFitzgeraldSpec(category, label).group, label).toBe('people');
    }
  });

  it('names the descriptors in the blue legend entry', () => {
    const blue = FITZGERALD_KEY.find((item) => item.group === 'emotions');
    expect(blue?.shortLabelUk).toBe('Емоції й ознаки');
    expect(blue?.labelUk).toContain('ознаки');
  });

  it('builds the opposites set only from complete pairs', () => {
    const labels = CARD_SETS_PRESETS.find((set) => set.id === 'descriptors')?.labels ?? [];
    const pairs = [
      ['великий', 'маленький'],
      ['високий', 'низький'],
      ['довгий', 'короткий'],
      ['широкий', 'вузький'],
      ['гладкий', 'шорсткий'],
      ['новий', 'старий'],
      ['холодний', 'теплий'],
      ['сильний', 'слабкий'],
      ['чистий', 'брудний'],
      ['мокрий', 'сухий'],
      ['твердий', "м'який"],
      ['відкритий', 'закритий'],
    ];
    expect([...labels].sort()).toEqual(pairs.flat().sort());
    for (const [a, b] of pairs) {
      expect(Math.abs(labels.indexOf(a) - labels.indexOf(b)), `${a}/${b}`).toBe(1);
    }
  });

  it('keeps the position cards in opposite pairs and avoids stand-in pictograms', () => {
    const labels = CARD_SETS_PRESETS.find((set) => set.id === 'positions')?.labels ?? [];
    const pairs = [
      ['вгорі', 'внизу'],
      ['над', 'під'],
      ['всередині', 'зовні'],
      ['ліворуч', 'праворуч'],
      ['попереду', 'позаду'],
      ['далеко', 'близько'],
    ];
    for (const [a, b] of pairs) {
      expect(labels, a).toContain(a);
      expect(Math.abs(labels.indexOf(a) - labels.indexOf(b)), `${a}/${b}`).toBe(1);
    }
    // These pictograms do not show the word (a woman's hair, a parallelogram, two children).
    const all = CARD_SETS_PRESETS.flatMap((set) => set.labels);
    for (const label of ['прямий', 'трапеція', 'збоку']) {
      expect(all, label).not.toContain(label);
    }
  });

  it('colours the new quantity, school-people and phrase cards by word type', () => {
    const groupOf = (label: string) => {
      const entry = VOCABULARY_UK.find((item) => item.uk === label);
      return getFitzgeraldSpec(entry!.category, label).group;
    };
    expect(groupOf('школяр')).toBe('people');
    expect(groupOf('школярка')).toBe('people');
    expect(groupOf('однаковий')).toBe('emotions');
    expect(groupOf('різний')).toBe('emotions');
    // Body sensations take the same state colour as «нежить» and «температура».
    expect(groupOf('поколювання')).toBe('emotions');
    expect(groupOf('судома')).toBe('emotions');
    expect(groupOf('нежить')).toBe('emotions');
    expect(groupOf('температура')).toBe('emotions');
    expect(groupOf('лазіння')).toBe('actions');
    expect(groupOf('віднімати')).toBe('actions');
    // An imperative request, not an infinitive: it keeps the request colour.
    expect(startsWithInfinitive('навчи мене')).toBe(false);
    expect(groupOf('навчи мене')).toBe('requests');
  });

  it('uses a football goal, not a gate, in the sport set and has no school-bell stand-in', () => {
    const sport = CARD_SETS_PRESETS.find((set) => set.id === 'sport');
    expect(sport?.labels).not.toContain('ворота');
    expect(sport?.labels).toContain('футбольні ворота');
    const goal = resolvePresetCards(sport!).find((card) => card.label === 'футбольні ворота');
    expect(goal?.arasaacId).toBe(27230);
    for (const preset of CARD_SETS_PRESETS) {
      expect(preset.labels, preset.id).not.toContain('перший дзвоник');
    }
    // «допоможи мені» is a spelling of «допоможи», not a card with an emergency picture.
    expect(VOCABULARY_UK.some((entry) => entry.uk === 'допоможи мені')).toBe(false);
    expect(searchVocabularyForCards('допоможи мені', VOCABULARY_UK)[0]?.uk).toBe('допоможи');
  });

  it('has a month entry for лютий that is not the adjective, with the usual forms', () => {
    const month = VOCABULARY_UK.find((entry) => entry.uk === 'лютий місяць');
    expect(month?.category).toBe('time');
    expect(month?.aliases).toEqual(expect.arrayContaining(['лютого', 'другий місяць']));
    expect(searchVocabularyForCards('лютого', VOCABULARY_UK)[0]?.uk).toBe('лютий місяць');
    expect(searchVocabularyForCards('лютий', VOCABULARY_UK)[0]?.uk).toBe('лютий');
  });

  it('keeps pictograms that were checked and rejected out of the sets', () => {
    // Each label was seen at full size: wrong or misleading picture, a near-duplicate of another
    // card in the same set, or (fireworks) a trauma trigger for children under martial law.
    const excluded: Record<string, readonly string[]> = {
      'school-people': ['охоронець'],
      'body-feelings': ['гикати', 'чхати'],
      'pe-moves': ['піднімати ноги', 'робити сальто', "ловити м'яч"],
      'favorite-activities': ['грати з водою', 'дискотека', 'пісочниця'],
      'cleaning-home': ['сортувати сміття'],
      bathroom: ['фен'],
      'shapes-patterns': ['стрілка'],
      quantity: ['знак більше', 'сума', 'різниця'],
      'soups-porridge': ['глибока тарілка', 'картопля', 'спагетті', 'гранола'],
      drinks: ['компот', 'морс'],
      'doctors-health': ['ветеринар', 'мазь'],
      phrases: [
        'я хочу телефон',
        'можна мені їсти',
        'не погоджуюся',
        'навчи мене',
        'я помилився',
        'я хочу маму',
      ],
      birthday: ['гірлянда', 'хлопавка', 'феєрверк'],
      'school-places': ["подвір'я"],
    };
    for (const [id, labels] of Object.entries(excluded)) {
      const set = CARD_SETS_PRESETS.find((item) => item.id === id);
      expect(set, id).toBeDefined();
      for (const label of labels) {
        expect(set!.labels, `${id}: ${label}`).not.toContain(label);
      }
    }
    // Fireworks appear in no card set at all.
    for (const preset of CARD_SETS_PRESETS) {
      expect(preset.labels, preset.id).not.toContain('феєрверк');
    }
    // «Компот» is peach juice in ARASAAC: it is not named in any drinks text either.
    const drinks = CARD_SETS_PRESETS.find((set) => set.id === 'drinks');
    expect(drinks?.descriptionUk).not.toContain('компот');
  });

  it('keeps the sets that were reviewed distinct, sized sensibly and named after their content', () => {
    const byId = (id: string) => CARD_SETS_PRESETS.find((set) => set.id === id)!;
    for (const id of [
      'school-people',
      'family',
      'body-feelings',
      'pe-moves',
      'favorite-activities',
      'cleaning-home',
      'bathroom',
      'shapes-patterns',
      'quantity',
      'soups-porridge',
      'snacks',
      'drinks',
      'doctors-health',
      'phrases',
      'birthday',
      'school-places',
    ]) {
      expect(byId(id).labels.length, id).toBeGreaterThanOrEqual(12);
    }

    // «Мої улюблені заняття» shares at most three cards with «Ігри та винагороди».
    const shared = byId('favorite-activities').labels.filter((label) =>
      byId('play-rewards').labels.includes(label),
    );
    expect(shared.length).toBeLessThanOrEqual(3);

    // The quantity set has no «більше» card, so it is not titled «Більше і менше».
    expect(byId('quantity').titleUk).not.toContain('Більше');
    expect(byId('quantity').labels).toEqual(expect.arrayContaining(['однаковий', 'різний']));
    expect(byId('positions').titleUk).not.toContain('Прийменники');

    // «Я хочу до мами» and «я хочу до тата» are phrased alike.
    expect(byId('phrases').labels).toEqual(
      expect.arrayContaining(['я хочу до мами', 'я хочу до тата']),
    );
    expect(searchVocabularyForCards('я хочу маму', VOCABULARY_UK)[0]?.uk).toBe('я хочу до мами');
  });

  it('pairs school-children and parents with pictograms that show who they name', () => {
    const idOf = (label: string) => VOCABULARY_UK.find((entry) => entry.uk === label)?.arasaacId;
    // 5899 shows a girl and 5900 a boy.
    expect(idOf('школяр')).toBe(5900);
    expect(idOf('школярка')).toBe(5899);
    // 35059 showed two men; 35061 shows a father and a mother.
    expect(idOf('мама і тато')).toBe(35061);
  });

  it('describes the holidays and chores sets by what they contain', () => {
    const description = (id: string) =>
      CARD_SETS_PRESETS.find((set) => set.id === id)?.descriptionUk ?? '';
    for (const id of ['holidays', 'holidays-dates', 'chores']) {
      expect(description(id), id).not.toMatch(
        /шкільн|державн|привітанн|покрокові|у класі|дзвоник/i,
      );
    }
  });

  it('gives captions and one border colour to the classroom sets, for printing only', () => {
    const captioned = CARD_SETS_PRESETS.filter((set) => set.captions);
    expect(captioned.map((set) => [set.id, set.group])).toEqual([
      ['class-rules', 'actions'],
      ['desk-cards', 'requests'],
      ['school-subjects', 'nouns'],
      ['classroom-labels', 'nouns'],
    ]);
    for (const set of captioned) {
      // Every card has its caption, and no caption is left without a card.
      expect(Object.keys(set.captions!).sort(), set.id).toEqual([...set.labels].sort());
      const cards = resolvePresetCards(set);
      expect(cards.map((card) => card.word)).toEqual(set.labels);
      expect(cards.map((card) => card.label)).toEqual(cardSetCaptions(set));
      expect(new Set(cardSetCaptions(set)).size, set.id).toBe(cards.length);
      expect(new Set(cards.map((card) => card.fitzgeraldGroup))).toEqual(new Set([set.group]));
    }
    expect(WORD_CARD_SETS.some((set) => set.captions)).toBe(false);
    expect(WORD_CARD_SETS).toHaveLength(CARD_SETS_PRESETS.length - captioned.length);
  });

  it('words the class rules kindly: what we do, without «не» or demands on the body', () => {
    const rules = cardSetCaptions(CARD_SETS_PRESETS.find((set) => set.id === 'class-rules')!);
    expect(rules).toContain('Можна зробити перерву');
    for (const rule of rules) {
      expect(rule).not.toMatch(/^не |заборон|сид(и|ж)|тихо|дивимося|в очі|спокійні руки/iu);
    }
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
