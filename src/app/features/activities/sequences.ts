export interface SequenceStep {
  /** Exact Ukrainian entry or alias resolved via `resolveVocabularyEntry`. */
  readonly word: string;
  /** Short natural Ukrainian caption printed under the step picture. */
  readonly label: string;
  /**
   * Steps that share a group may be done in any order: each fits every place the group takes up.
   * Members stand next to each other. Give a group only when every order is right in real life;
   * without one a step has exactly one place.
   */
  readonly group?: string;
}

export interface BuiltinSequence {
  readonly id: string;
  readonly title: string;
  readonly steps: readonly SequenceStep[];
}

export const BUILTIN_SEQUENCES: readonly BuiltinSequence[] = [
  {
    id: 'wash-hands',
    title: 'Мию руки',
    steps: [
      { word: 'відкривати кран', label: 'відкрити кран' },
      { word: 'намилювати руки', label: 'намилити руки' },
      { word: 'мити руки', label: 'змити мило' },
      { word: 'витерти руки', label: 'витерти руки' },
    ],
  },
  {
    id: 'brush-teeth',
    title: 'Чищу зуби',
    steps: [
      { word: 'зубна щітка', label: 'взяти щітку' },
      { word: 'видавлювати пасту', label: 'нанести пасту' },
      { word: 'чистити зуби', label: 'чистити зуби' },
      { word: 'полоскати рот', label: 'прополоскати рот' },
      { word: 'витирати рот', label: 'витерти рот' },
    ],
  },
  {
    id: 'dress-winter',
    title: 'Одягаюся взимку',
    steps: [
      { word: 'одягати штани', label: 'надіти штани', group: 'clothes' },
      { word: 'светр', label: 'надіти светр', group: 'clothes' },
      { word: 'взутися', label: 'взути черевики', group: 'outdoor' },
      { word: 'одягати куртку', label: 'надіти куртку', group: 'outdoor' },
      { word: 'шапка', label: 'надіти шапку', group: 'outdoor' },
      { word: 'рукавички', label: 'надіти рукавички' },
    ],
  },
  {
    id: 'make-sandwich',
    title: 'Роблю бутерброд',
    steps: [
      { word: 'мити руки', label: 'помити руки' },
      { word: 'хліб', label: 'взяти хліб' },
      { word: 'мазати', label: 'намазати масло' },
      { word: 'сир', label: 'покласти сир' },
      { word: 'канапка', label: 'бутерброд готовий' },
    ],
  },
  {
    id: 'plant-flower',
    title: 'Саджу квітку',
    // No picture before the sprout may show a grown plant: that would contradict the order.
    steps: [
      { word: 'сіяти', label: 'посадити насіння' },
      { word: 'садова лійка', label: 'полити водою' },
      { word: 'паросток', label: 'з’явився паросток' },
      { word: 'квітка', label: 'виросла квітка' },
    ],
  },
  {
    id: 'morning',
    title: 'Ранок',
    steps: [
      { word: 'прокинутися', label: 'прокинутися' },
      { word: 'застеляти ліжко', label: 'застелити ліжко', group: 'get-ready' },
      { word: 'умитися', label: 'умитися', group: 'get-ready' },
      { word: 'одягнутися', label: 'одягнутися', group: 'get-ready' },
      { word: 'сніданок', label: 'поснідати', group: 'get-ready' },
      { word: 'йти до школи', label: 'йти до школи' },
    ],
  },
  {
    id: 'pack-backpack',
    title: 'Збираю рюкзак',
    steps: [
      { word: 'відкрити рюкзак', label: 'відкрити рюкзак' },
      { word: 'книга', label: 'покласти підручник', group: 'supplies' },
      { word: 'зошит', label: 'покласти зошит', group: 'supplies' },
      { word: 'пенал', label: 'покласти пенал', group: 'supplies' },
      { word: 'надягати рюкзак', label: 'надіти рюкзак' },
    ],
  },
  {
    id: 'use-toilet',
    title: 'Іду в туалет',
    steps: [
      { word: 'зняти штани', label: 'спустити штани' },
      { word: 'сидіти на туалеті', label: 'сісти на унітаз' },
      { word: 'туалетний папір', label: 'взяти туалетний папір' },
      { word: 'надіти штани', label: 'надіти штани', group: 'after' },
      { word: 'змити воду', label: 'змити воду', group: 'after' },
      { word: 'мити руки', label: 'помити руки' },
    ],
  },
  {
    id: 'go-to-bed',
    title: 'Іду спати',
    steps: [
      { word: 'прийняти душ', label: 'прийняти душ' },
      { word: 'піжама', label: 'надіти піжаму', group: 'get-ready' },
      { word: 'чистити зуби', label: 'почистити зуби', group: 'get-ready' },
      { word: 'розповідати казку', label: 'послухати казку' },
      { word: 'лягти спати', label: 'лягти спати' },
    ],
  },
  {
    id: 'cross-road',
    title: 'Переходжу дорогу',
    steps: [
      { word: 'тримати за руку', label: 'взяти за руку' },
      { word: 'пішохідний перехід', label: 'підійти до переходу' },
      { word: 'чекати зеленого світла', label: 'дочекатися зеленого' },
      { word: 'дивитися в обидва боки', label: 'подивитися в обидва боки' },
      { word: 'переходити', label: 'перейти дорогу' },
    ],
  },
  {
    id: 'build-snowman',
    title: 'Ліплю сніговика',
    steps: [
      { word: 'сніг', label: 'випав сніг' },
      { word: 'сніжка', label: 'скачати снігову кулю' },
      { word: 'морква', label: 'додати моркву' },
      { word: 'сніговик', label: 'сніговик готовий' },
    ],
  },
  {
    id: 'bake-cookies',
    title: 'Печу печиво',
    steps: [
      { word: 'борошно', label: 'взяти борошно' },
      { word: 'місити', label: 'замісити тісто' },
      { word: 'розкачувати тісто', label: 'розкачати тісто' },
      { word: 'деко', label: 'викласти на деко' },
      { word: 'духовка', label: 'поставити в духовку' },
      { word: 'печиво', label: 'печиво готове' },
    ],
  },
  {
    id: 'make-tea',
    title: 'Заварюю чай',
    steps: [
      { word: 'чайник', label: 'закип’ятити воду', group: 'prepare' },
      { word: 'чашка', label: 'взяти чашку', group: 'prepare' },
      { word: 'наливати', label: 'налити воду в чашку' },
      { word: 'чай', label: 'чай готовий' },
    ],
  },
  {
    id: 'ride-bus',
    title: 'Їду автобусом',
    steps: [
      { word: 'чекати на зупинці', label: 'чекати на зупинці' },
      { word: 'сідати в автобус', label: 'зайти в автобус' },
      { word: 'їхати автобусом', label: 'їхати автобусом' },
      { word: 'виходити з автобуса', label: 'вийти на зупинці' },
    ],
  },
  {
    id: 'go-shopping',
    title: 'Іду в магазин',
    steps: [
      { word: 'магазин', label: 'зайти в магазин' },
      { word: 'кошик для покупок', label: 'взяти кошик' },
      { word: 'вибрати', label: 'вибрати продукти' },
      { word: 'стати в чергу', label: 'стати в чергу' },
      { word: 'платити', label: 'заплатити на касі' },
    ],
  },
  {
    id: 'paint-picture',
    title: 'Малюю фарбами',
    steps: [
      { word: 'папір', label: 'взяти аркуш', group: 'supplies' },
      { word: 'фарби', label: 'взяти фарби', group: 'supplies' },
      { word: 'малювати фарбами', label: 'намалювати картину' },
    ],
  },
  {
    id: 'dress-rain',
    title: 'Йду гуляти в дощ',
    steps: [
      { word: 'дощ', label: 'пішов дощ' },
      { word: 'гумові чоботи', label: 'взути чоботи' },
      { word: 'парасолька', label: 'відкрити парасольку' },
    ],
  },
  {
    id: 'take-shower',
    title: 'Приймаю душ',
    steps: [
      { word: 'душова кабіна', label: 'зайти в душ' },
      { word: 'намилитися мочалкою', label: 'намилитися мочалкою' },
      { word: 'полоскати', label: 'змити піну' },
      { word: 'витиратися', label: 'витертися рушником' },
    ],
  },
  {
    id: 'wash-hair',
    title: 'Мию голову',
    steps: [
      { word: 'шампунь', label: 'взяти шампунь' },
      { word: 'намилювати голову', label: 'намилити волосся' },
      { word: 'помити голову', label: 'змити шампунь' },
      { word: 'витерти волосся рушником', label: 'витерти волосся рушником' },
      { word: 'сушити волосся', label: 'досушити волосся феном' },
    ],
  },
  {
    id: 'put-on-shoes',
    title: 'Взуваюся',
    steps: [
      { word: 'одягати шкарпетки', label: 'надіти шкарпетки' },
      { word: 'перевзутися', label: 'взути кросівки' },
      { word: "зав'язати шнурки", label: 'зав’язати шнурки' },
    ],
  },
  {
    id: 'set-table',
    title: 'Накриваю на стіл',
    steps: [
      { word: 'витирати стіл', label: 'витерти стіл' },
      { word: 'скатертина', label: 'постелити скатертину' },
      { word: 'сервірувати стіл', label: 'розставити посуд' },
    ],
  },
  {
    id: 'tidy-toys',
    title: 'Прибираю іграшки',
    steps: [
      { word: 'картонна коробка', label: 'відкрити коробку' },
      { word: 'прибирати', label: 'скласти іграшки в коробку' },
      { word: 'коробка', label: 'закрити коробку' },
    ],
  },
  {
    id: 'wash-dishes',
    title: 'Мию посуд',
    steps: [
      { word: 'мити посуд', label: 'капнути засобу на тарілку' },
      { word: 'мити тарілки', label: 'помити тарілку' },
      { word: 'витирати посуд', label: 'витерти тарілку' },
    ],
  },
  {
    id: 'water-flowers',
    title: 'Поливаю квіти',
    steps: [
      { word: 'садова лійка', label: 'взяти лійку' },
      { word: 'відкривати кран', label: 'набрати води в лійку' },
      { word: 'поливати', label: 'полити квіти' },
    ],
  },
  {
    id: 'feed-cat',
    title: 'Годую кота',
    steps: [
      { word: 'відкривати кришку', label: 'відкрити банку з кормом' },
      { word: 'піала', label: 'насипати корм у миску' },
      { word: 'годувати кота', label: 'дати корм коту' },
    ],
  },
  {
    id: 'peel-banana',
    title: 'Чищу банан',
    steps: [
      { word: 'банан', label: 'взяти банан' },
      { word: 'чистити банан', label: 'почистити банан' },
      { word: 'смітник', label: 'викинути шкірку' },
    ],
  },
  {
    id: 'eat-soup',
    title: 'Їм суп',
    steps: [
      { word: 'ложка', label: 'взяти ложку' },
      { word: 'їсти', label: 'з’їсти суп' },
      { word: 'витирати рот', label: 'витерти рот' },
    ],
  },
  {
    id: 'go-to-doctor',
    title: 'Іду до лікаря',
    steps: [
      { word: 'лікарня', label: 'прийти в лікарню' },
      { word: 'зал очікування', label: 'дочекатися своєї черги' },
      { word: 'оглядовий кабінет', label: 'зайти до лікаря' },
      { word: 'оглядати', label: 'пройти огляд' },
      { word: 'рецепт', label: 'отримати рецепт' },
    ],
  },
  {
    id: 'ride-car',
    title: 'Сідаю в машину',
    steps: [
      { word: 'сідати в машину', label: 'сісти в машину' },
      { word: 'застібати ремінь безпеки', label: 'пристебнути ремінь' },
      { word: 'їхати', label: 'поїхати' },
    ],
  },
  {
    id: 'cut-nails',
    title: 'Стрижу нігті',
    steps: [
      { word: 'ножиці для нігтів', label: 'взяти ножиці' },
      { word: 'підстригти нігті', label: 'підстригти нігті' },
      { word: 'смітник', label: 'викинути зрізані нігті' },
    ],
  },
  {
    id: 'do-laundry',
    title: 'Перу одяг',
    steps: [
      { word: 'кошик для білизни', label: 'взяти брудний одяг' },
      { word: 'прати', label: 'покласти одяг у пральну машину' },
      { word: 'пральна машина', label: 'увімкнути прання' },
      { word: 'вішати білизну', label: 'розвісити одяг' },
    ],
  },
  {
    id: 'drink-water',
    title: 'П’ю воду',
    steps: [
      { word: 'склянка', label: 'взяти склянку' },
      { word: 'наливати воду', label: 'налити воду' },
      { word: 'пити', label: 'випити воду' },
    ],
  },
];

export function findBuiltinSequence(id: string): BuiltinSequence | undefined {
  return BUILTIN_SEQUENCES.find((seq) => seq.id === id);
}

type Grouped = Pick<SequenceStep, 'group'>;

/** True when step `step` (an index in the listed order) is right in place `place`. */
export function fitsPlace(steps: readonly Grouped[], step: number, place: number): boolean {
  if (step === place) return true;
  const { group } = steps[step];
  return group !== undefined && group === steps[place].group;
}

/** True when the whole order (step indices, place by place) is one of the right ones. */
export function isRightOrder(steps: readonly Grouped[], order: readonly number[]): boolean {
  return order.every((step, place) => fitsPlace(steps, step, place));
}

/** Tells the teacher which steps are interchangeable; one sentence per group. */
export function freeOrderNotes(steps: readonly Grouped[]): string[] {
  const places = new Map<string, number[]>();
  steps.forEach(({ group }, i) => {
    if (group !== undefined) places.set(group, [...(places.get(group) ?? []), i + 1]);
  });
  return [...places.values()]
    .filter((numbers) => numbers.length > 1)
    .map(
      (numbers) =>
        'Кроки ' +
        numbers.slice(0, -1).join(', ') +
        ' і ' +
        numbers.at(-1) +
        ' можна робити в будь-якому порядку.',
    );
}
