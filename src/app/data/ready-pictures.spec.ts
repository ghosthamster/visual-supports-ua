import { describe, expect, it } from 'vitest';
import { BUILTIN_SEQUENCES } from '../features/activities/sequences';
import { CARD_SETS_PRESETS, cardSetCaptions } from '../features/card-sets/card-sets.data';
import { KEYRING_PRESETS } from '../features/keyrings/keyring-presets';
import { BOARD_TEMPLATES } from '../features/library/board-templates.gallery';
import { SCALE_TEMPLATES } from '../features/scales/scale-templates';
import { SHELTER_SCALE_TEMPLATE } from '../features/shelter/shelter-data';
import { STORY_TEMPLATES } from '../features/stories/story-templates';
import { TOPICS } from '../features/talk/topics';
import { findPin } from './vocabulary-pins';

/**
 * Many children understand the picture, not the words under it. Every pair below was looked at next
 * to its caption: before, «змити мило» was a child in a shower and «закрити кран» a closing window.
 * Look at the new picture before changing a number here.
 */
const DICTIONARY: Readonly<Record<string, number>> = {
  валторна: 6234,
  бонго: 4922,
  вимикач: 2431,
  'виходити з автобуса': 36843,
  дощовик: 4927,
  макарони: 8652,
  'мені потрібно в туалет': 28614,
  'мити руки з милом': 2443,
  опівдні: 39324,
  'піна для ванни': 32683,
  платформа: 3099,
  плов: 27945,
  пряник: 38649,
  спагетті: 2383,
  фен: 2560,
  'форма для випічки': 15459,
};
type Pairs = Readonly<Record<string, Readonly<Record<string, number>>>>;
const BOARDS: Pairs = {
  'lesson-break': { перерва: 27339 },
  'wash-hands': {
    'відкрити кран': 36868,
    'намилити руки': 35977,
    'потерти руки': 36910,
    'змити мило': 8975,
    'закрити кран': 37022,
    'чисті руки': 9830,
  },
  'brush-teeth': { 'паста на щітку': 30086, 'прополоскати рот': 8560 },
  toilet: { 'сісти на унітаз': 38919 },
  shower: { 'намилити тіло': 21822, 'витертися рушником': 22105 },
  'wash-face': { 'відкрити кран': 36868, 'закрити кран': 37022, 'витерти обличчя': 28507 },
  'blow-nose': { 'взяти серветку': 39900, 'викинути серветку': 37084 },
  'dress-summer': { 'намазатися кремом': 21568 },
  'dress-rain': { 'надіти дощовик': 4927 },
  'undress-school': { 'зняти шапку': 36582, 'зняти куртку': 35099 },
  'change-shoes': { 'застебнути взуття': 37934 },
  'pack-backpack': { 'відкрити рюкзак': 38700, 'застебнути рюкзак': 38695 },
  'school-break': { перерва: 27339 },
  canteen: { 'віднести піднос': 6928 },
  'pe-lesson': { переодягнутися: 2332 },
  'fire-alarm': { 'пожежна тривога': 36342, 'вийти надвір': 33065 },
  evening: { 'прочитати казку': 31680 },
  'go-to-bed': { 'лягти в ліжко': 4553, 'накритися ковдрою': 34459 },
  'make-sandwich': { 'намазати масло': 7292 },
  'back-from-walk': { 'зняти куртку': 35099 },
  doctor: { 'лікар послухає': 20095 },
  dentist: {
    'прийти до стоматолога': 39392,
    'сісти в крісло': 35173,
    'знак паузи: підняти руку': 28421,
    'відкрити рот': 2663,
    'стоматолог оглядає зуби': 2733,
    'вийти з кабінету': 28689,
    додому: 29714,
  },
  shop: { 'взяти кошик': 26748, заплатити: 39710 },
  'ft-wait-turn': { чекаю: 39062, 'моя черга': 7158 },
  'bus-ride': { чекати: 37194, 'зайти в автобус': 36595, сісти: 36960, 'вийти на зупинці': 36843 },
  crossing: {
    'дочекатися зеленого': 4958,
    'подивитися ліворуч і праворуч': 37101,
    'йти переходом': 5976,
  },
};
const SEQUENCES: Pairs = {
  'dress-winter': { 'надіти шапку': 2412 },
  'make-sandwich': { 'намазати масло': 7292 },
  'pack-backpack': { 'відкрити рюкзак': 38700 },
  'bake-cookies': { 'викласти на деко': 32510 },
  'ride-bus': { 'вийти на зупинці': 36843 },
  'go-shopping': { 'взяти кошик': 26748, 'заплатити на касі': 39710 },
  'take-shower': { 'намилитися мочалкою': 21822 },
  'wash-hair': { 'витерти волосся рушником': 28503 },
};
const SCALES: Pairs = {
  voice: { Шепіт: 9037 },
  anxiety: { 'Легке хвилювання': 2352 },
  fatigue: { 'Легка втома': 8514 },
  'personal-space': { 'Зручна відстань': 36725 },
  'task-difficulty': { Зрозуміло: 21381 },
  'shelter-feelings': { 'Легке хвилювання': 2352 },
};
/** Every card that says something else than its dictionary word. */
const CARD_SETS: Pairs = {
  'class-rules': {
    'Слухаємо одне одного': 2381,
    'Піднімаємо руку, щоб сказати': 9034,
    'Чекаємо своєї черги': 7158,
    'Питаємо, коли не розуміємо': 9844,
    'Просимо допомоги': 32648,
    'Допомагаємо одне одному': 4570,
    'Прибираємо за собою': 8680,
    'Можна зробити перерву': 31937,
  },
  'desk-cards': {
    'Мені потрібна перерва': 31937,
    'Допоможіть, будь ласка': 32648,
    'Не розумію': 31855,
    'Повторіть, будь ласка': 37163,
    'Повільніше, будь ласка': 4676,
    'Маю запитання': 9844,
    'Я готовий / готова': 32820,
    'Завдання зроблено': 32814,
    'Занадто голосно': 7157,
    'Мені потрібні навушники': 36357,
    'Мені потрібно в туалет': 28614,
    'Мені боляче': 2367,
  },
  'school-subjects': {
    'Українська мова': 32546,
    'Літературне читання': 31680,
    Математика: 10260,
    'Я досліджую світ': 32542,
    'Англійська мова': 32705,
    Інформатика: 9915,
    'Дизайн і технології': 16339,
    Мистецтво: 11245,
    'Образотворче мистецтво': 8088,
    'Музичне мистецтво': 35433,
    'Фізична культура': 10258,
    Хореографія: 35747,
  },
  'classroom-labels': {
    Іграшки: 9813,
    Книги: 3279,
    'Настільні ігри': 9810,
    Конструктор: 8508,
    Пазли: 2540,
    Кубики: 4930,
    'М’ячі': 2269,
    'Музичні інструменти': 8608,
    Зошити: 2359,
    'Кольорові олівці': 16855,
    Фломастери: 39103,
    Фарби: 6881,
    Папір: 8349,
    Ножиці: 2591,
    Клей: 2709,
    Пластилін: 2529,
    'Куточок творчості': 8088,
    'Куточок читання': 6645,
    'Куточок спокою': 32826,
    Роздягальня: 34183,
    Рюкзаки: 2475,
    Умивальник: 2441,
    Туалет: 2430,
    Смітник: 2724,
  },
};
/** Story → page number → its pictures. */
const STORIES: Readonly<Record<string, Readonly<Record<number, readonly number[]>>>> = {
  haircut: { 2: [2850, 2512], 5: [32814, 31937] },
  'wash-hands': { 2: [36868, 2964], 3: [35977, 8975], 4: [37022, 2566], 5: [9830, 32814] },
  'new-teacher': { 7: [5938, 27339] },
  bus: { 2: [32370, 36483], 3: [36843, 36595], 4: [36960, 13024], 7: [2499, 36843] },
  recess: { 1: [3082, 27339] },
  'first-day-school': { 5: [27339, 32826] },
  'fire-drill': { 1: [36342, 25355], 5: [33065, 39062] },
  'in-shelter': { 4: [32140, 28614] },
  'visiting-grandparents': { 5: [25191, 32826] },
  'riding-train': { 2: [13024, 38978], 3: [7282, 25082], 6: [8562, 38979] },
  vaccination: { 3: [25082, 31390] },
  'bath-washing-hair': { 2: [2964, 32683], 4: [10146, 2593], 6: [16887, 36357] },
  'brushing-teeth': { 4: [2663, 8560], 6: [17271, 3250] },
  'school-toilet': { 1: [28614, 9034], 5: [2443, 33921] },
  'saying-no': { 4: [37828, 9693] },
  'new-clothes': { 5: [4578, 5397] },
  'new-year': { 5: [32826, 31937] },
  'swimming-pool': { 6: [2593, 2560] },
  'power-outage': { 1: [8027, 26993] },
  elevator: { 1: [2260, 5989] },
  library: { 2: [5936, 9037] },
  'getting-dressed': { 5: [34494, 2412] },
  excursion: { 2: [36960, 2456] },
  'personal-space': { 2: [36725, 2928] },
};

interface Picture {
  caption: string;
  id: number | undefined;
}
const picture = (word: string, caption = word): Picture => ({
  caption,
  id: findPin(word)?.arasaacId,
});
const scales = [...SCALE_TEMPLATES, SHELTER_SCALE_TEMPLATE];

const ITEMS: readonly { item: string; pictures: readonly Picture[] }[] = [
  ...BOARD_TEMPLATES.map((board) => ({
    item: `board:${board.id}`,
    pictures: [...board.steps, ...(board.reward ? [board.reward] : [])].map((s) =>
      picture(s.word, s.label),
    ),
  })),
  ...BUILTIN_SEQUENCES.map(({ id, steps }) => ({
    item: `sequence:${id}`,
    pictures: steps.map((s) => picture(s.word, s.label)),
  })),
  ...scales.map(({ id, levels }) => ({
    item: `scale:${id}`,
    pictures: levels.map((level) => picture(level.vocabularyKey ?? '', level.label)),
  })),
  ...TOPICS.map(({ title, words }) => ({
    item: `talk:${title}`,
    // The board says «хочу» under the picture of «я хочу».
    pictures: words.map((word) => picture(word === 'хочу' ? 'я хочу' : word, word)),
  })),
  ...KEYRING_PRESETS.map(({ id, cards }) => ({
    item: `keyring:${id}`,
    pictures: cards.map((card) => picture(card.word, card.label)),
  })),
  ...CARD_SETS_PRESETS.map((set) => ({
    item: `cards:${set.id}`,
    pictures: cardSetCaptions(set).map((caption, i) => picture(set.labels[i], caption)),
  })),
];

/** One picture for several captions on purpose; the item and the picture. */
const SAME_ON_PURPOSE: ReadonlySet<string> = new Set([
  // The four levels of pain differ in number, colour and words. Other pictures of pain name a place.
  'scale:pain 2367',
]);

function expectPairs(kind: string, pairs: Pairs) {
  for (const [id, captions] of Object.entries(pairs)) {
    const pictures = ITEMS.find(({ item }) => item === `${kind}:${id}`)?.pictures ?? [];
    for (const [caption, expected] of Object.entries(captions)) {
      const ids = pictures.filter((p) => p.caption === caption).map((p) => p.id);
      expect(ids, `${kind} ${id}: «${caption}»`).toEqual([expected]);
    }
  }
}

describe('pictures of the ready content', () => {
  it('keeps the pictures that were corrected in the dictionary', () => {
    for (const [word, id] of Object.entries(DICTIONARY)) {
      expect(findPin(word)?.arasaacId, word).toBe(id);
    }
  });

  it('keeps the corrected pictures of boards, sequences and scales', () => {
    expectPairs('board', BOARDS);
    expectPairs('sequence', SEQUENCES);
    expectPairs('scale', SCALES);
  });

  it('pairs every caption of a card set with the picture that was looked at', () => {
    expectPairs('cards', CARD_SETS);
    const captioned = CARD_SETS_PRESETS.filter((set) => set.captions);
    expect(captioned.map((set) => set.id).sort()).toEqual(Object.keys(CARD_SETS).sort());
    for (const set of captioned) {
      expect(Object.keys(CARD_SETS[set.id]).sort(), set.id).toEqual(cardSetCaptions(set).sort());
    }
  });

  it('keeps the corrected pictures of the stories', () => {
    for (const [id, pages] of Object.entries(STORIES)) {
      const story = STORY_TEMPLATES.find((template) => template.id === id)!;
      for (const [page, ids] of Object.entries(pages)) {
        const shown = story.pages[Number(page) - 1].words.map((word) => findPin(word)?.arasaacId);
        expect(shown, `${id}, page ${page}`).toEqual(ids);
      }
    }
  });

  it('never shows one picture under two different captions of an item', () => {
    const repeated = new Set<string>();
    for (const { item, pictures } of ITEMS) {
      const captions = new Map<number, string>();
      for (const { caption, id } of pictures) {
        expect(id, `${item}: «${caption}» has a picture`).toBeDefined();
        const earlier = captions.get(id!);
        if (earlier !== undefined && earlier !== caption) repeated.add(`${item} ${id}`);
        captions.set(id!, caption);
      }
    }
    // Equal, not a subset: an exception that is no longer needed must go.
    expect([...repeated].sort()).toEqual([...SAME_ON_PURPOSE].sort());
  });

  it('never repeats a picture on a story page, nor the pictures of a page on another one', () => {
    for (const { id, pages } of STORY_TEMPLATES) {
      const seen = new Set<string>();
      for (const { words } of pages) {
        const ids = words.map((word) => findPin(word)!.arasaacId);
        expect(new Set(ids).size, `${id}: ${words.join(', ')}`).toBe(ids.length);
        const key = [...ids].sort().join(' ');
        expect(seen.has(key), `${id}: ${words.join(', ')} again`).toBe(false);
        seen.add(key);
      }
    }
  });
});
