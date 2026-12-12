import { describe, expect, it } from 'vitest';
import { VOCABULARY_UK, VocabularyCategory } from '../../data/vocabulary-uk';
import {
  arasaacImageUrl,
  CARD_SETS_PRESETS,
  CARD_SETS_PRINT_SETTINGS_KEY,
  DEFAULT_CARD_SETS_PRINT_SETTINGS,
  FITZGERALD_GROUP_OVERRIDES,
  FITZGERALD_KEY,
  formatCardCountUk,
  getFitzgeraldSpec,
  loadCardSetsPrintSettings,
  resolvePresetCards,
  saveCardSetsPrintSettings,
  searchVocabularyForCards,
} from './card-sets.data';

describe('card-sets.data', () => {
  it('defines all 38 expected preset sets with stable existing ids and valid metadata', () => {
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
