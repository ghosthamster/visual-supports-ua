import type { Board, Story } from '../../core/models';
import type { Scale } from '../../core/scale';
import { grid, type TalkBoard } from '../../core/talk-board';

/*
 * The one picture that stands for a whole item on a tile. It is worked out from the stored item each
 * time, so tiles chosen long ago get it too and nothing about it is stored or backed up.
 *
 * 1. The teacher's own photo, when its label is in the title.
 * 2. An item made from a ready one has a chosen picture, found by its title (READY_PICTURES).
 * 3. Else a picture that the title names: «Лікар» shows the doctor.
 * 4. Else the first picture that says something about the topic, past «я хочу», «так», «стоп».
 *
 * Only a picture the item itself shows is ever used, so a tile never needs the network.
 */

/** Dictionary word → its ARASAAC picture. tile-picture.spec.ts keeps the numbers in step. */
type Pins = Readonly<Record<string, number>>;

/** Words that begin many boards and stories and say nothing about the topic. */
export const GENERIC_PICTURES: Pins = {
  я: 6632,
  'я хочу': 5441,
  ще: 32753,
  не: 5526,
  так: 31973,
  ні: 31859,
  стоп: 8289,
  допоможи: 32648,
  'не хочу': 6156,
  'я не хочу': 5525,
  готово: 32814,
  дай: 28431,
  'будь ласка': 38907,
  дякую: 8128,
  покажи: 31902,
  сьогодні: 7131,
  'все добре': 5397,
  'доброго ранку': 6944,
  'на добраніч': 6942,
  вітаю: 38566,
};

/**
 * Pictures that ready items had before and teachers' copies still have: a blast beside the shelter,
 * a ghost. A tile takes one only when the item has no other picture.
 */
export const FRIGHTENING_PICTURES: readonly number[] = [37549, 10261];

/**
 * Ready items whose general rule would pick a poor picture, by title. The first word whose picture
 * the item has wins. The items of the shelter pack each get a different one.
 */
export const READY_PICTURES: Readonly<
  Record<'board' | 'story' | 'talk' | 'scale', Readonly<Record<string, Pins>>>
> = {
  board: {
    // The second one is for copies made while the shelter picture still had a blast in it.
    'Укриття під час тривоги': { укриття: 27482, навушники: 36357 },
    'Одягнутися взимку': { куртка: 27978 },
    Фізкультура: { спортзал: 33076 },
    // Older copies begin with a big fire.
    'Пожежна тривога': { вихід: 37332 },
    'Кінець навчального дня': { додому: 29714 },
    'Вечірня рутина': { 'лягти спати': 4553 },
    // Not the picture of «Вечірня рутина».
    'Лягти спати': { 'вкривати ковдрою': 34459, ліжко: 25900 },
    'Накрити на стіл': { тарілка: 2532 },
    'Зробити канапку': { канапка: 3383 },
    'Візит до лікаря': { лікар: 2467 },
    'Їхати автобусом': { 'сідати в автобус': 36595, автобус: 32370 },
    'Перейти дорогу': { 'пішохідний перехід': 3430 },
    'Хвилина мовчання': { тихо: 5936 },
    // Not the waking child of «Ранкова рутина».
    'Нічна тривога': { укриття: 27482 },
    'Якщо я загублюся': { поліцейський: 2824 },
    'Незнайомий предмет': { 'не чіпай': 11595 },
  },
  story: {
    'Я йду до перукаря': { ножиці: 2591 },
    'Я мию руки': { 'мити руки': 8975 },
    'Я йду до лікаря': { лікар: 2467 },
    'Новий учитель': { вчитель: 2456 },
    'Ми їдемо автобусом': { автобус: 32370 },
    'Перерва в школі': { 'шкільна перерва': 27339, перерва: 36109 },
    'Коли гучно': { навушники: 36357 },
    'Я лягаю спати': { сон: 2369 },
    'Евакуація з будинку': { вихід: 37332 },
    'Ми в укритті': { 'у безпеці': 12260 },
    'Ми їдемо потягом': { поїзд: 7282 },
    // Not the needle in the arm.
    'Я здаю аналіз крові': { медсестра: 31390 },
    'Я чищу зуби': { 'чистити зуби': 31880 },
    'Туалет у школі': { туалет: 2430 },
    'Я прошу про допомогу': { допоможи: 32648 },
    'Я ввічливо кажу «ні»': { ні: 31859 },
    'Я ділюся іграшками': { ділитися: 15361 },
    'Новий одяг': { одяг: 7233 },
    'Коли вимикають світло': { ліхтарик: 6138 },
    'Ремінь безпеки в машині': { 'пасок безпеки': 5962 },
    'Я чекаю в поліклініці': { 'зал очікування': 24633 },
    'Ми летимо літаком': { літак: 9205 },
    'Коли я хворію і залишаюся вдома': { ліжко: 25900 },
    'Ми переїжджаємо': { коробка: 5935 },
  },
  talk: {
    Їдальня: { суп: 2573 },
    Урок: { читати: 31680 },
    'Туалет і гігієна': { 'мити руки': 8975 },
    Майданчик: { гойдалка: 5430 },
    'Ранок удома': { сніданок: 4626 },
    'Сенсорна перерва': { навушники: 36357 },
    Укриття: { 'тримати за руку': 13024 },
    Транспорт: { поїзд: 7282 },
    'Ігри з друзями': { 'настільна гра': 9810 },
    Малювання: { малювати: 8088 },
    Ванна: { 'прийняти ванну': 6058 },
  },
  scale: {
    'Термометр емоцій': { спокійний: 37828 },
    'Наскільки гучно': { навушники: 36357 },
    // Copies made earlier have a headache in the middle.
    'Мій біль': { 'мені боляче': 2367 },
    'Як я себе почуваю': { веселий: 3245 },
    'Як я почуваюся': { спокійний: 37828 },
  },
};

interface Picture {
  readonly symbolId: string | null | undefined;
  readonly label?: string;
}

const GENERIC = new Set(Object.values(GENERIC_PICTURES));
const FRIGHTENING = new Set(FRIGHTENING_PICTURES);

/** `arasaac:2467` and its skin and hair variants `arasaac:2467:black:red` are one picture. */
function arasaacNumber(symbolId: string): number | null {
  const match = /^arasaac:(\d+)(?::|$)/.exec(symbolId);
  return match ? Number(match[1]) : null;
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’ʼ]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .trim();

/** The title as the ready item has it: a copy adds «(копія)». */
const originalTitle = (title: string) => title.trim().replace(/(?:\s+\(копія\))+$/, '');

function tilePicture(
  kind: keyof typeof READY_PICTURES,
  title: string,
  pictures: readonly Picture[],
): string | null {
  const all = pictures.flatMap(({ symbolId, label }) =>
    symbolId ? [{ symbolId, label: plain(label ?? ''), number: arasaacNumber(symbolId) }] : [],
  );
  const calm = all.filter(({ number }) => number === null || !FRIGHTENING.has(number));
  const usable = calm.length ? calm : all;

  const words = ` ${plain(title)} `;
  const named = usable.filter(({ label }) => label.length > 2 && words.includes(` ${label} `));
  const photo = named.find(({ number }) => number === null);
  if (photo) return photo.symbolId;

  const ready = READY_PICTURES[kind];
  const original = originalTitle(title);
  if (Object.hasOwn(ready, original)) {
    for (const wanted of Object.values(ready[original])) {
      const found = usable.find(({ number }) => number === wanted);
      if (found) return found.symbolId;
    }
  }

  const telling = ({ number }: (typeof all)[number]) => number === null || !GENERIC.has(number);
  const best = named.find(telling) ?? named[0] ?? usable.find(telling) ?? usable[0];
  return best?.symbolId ?? null;
}

export function boardPicture(board: Board): string | null {
  return tilePicture('board', board.title, [
    ...board.items,
    ...(board.reward ? [board.reward] : []),
  ]);
}

export function storyPicture(story: Story): string | null {
  const pictures = story.pages.flatMap((page) => page.symbolIds.map((symbolId) => ({ symbolId })));
  return tilePicture('story', story.title, pictures);
}

export function talkPicture(board: TalkBoard): string | null {
  const visible = board.cells.slice(0, grid(board.size).count);
  return tilePicture(
    'talk',
    board.title,
    visible.flatMap((cell) => (cell ? [cell] : [])),
  );
}

/**
 * The first level of a scale is the calm end («не болить»), which hides what the scale is about, so
 * the middle one comes first, then its neighbours. A level's label is no name for the scale.
 */
export function scalePicture(scale: Scale): string | null {
  const middle = Math.floor(scale.levels.length / 2);
  const fromMiddle = scale.levels
    .map((level, index) => ({ symbolId: level.symbolId, distance: Math.abs(index - middle) }))
    .sort((a, b) => a.distance - b.distance);
  return tilePicture('scale', scale.title, fromMiddle);
}
