export interface SequenceStep {
  /** Exact Ukrainian entry or alias resolved via `resolveVocabularyEntry`. */
  readonly word: string;
  /** Short natural Ukrainian caption printed under the step picture. */
  readonly label: string;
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
      { word: 'полоскати', label: 'змити мило' },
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
      { word: 'полоскати', label: 'прополоскати рот' },
      { word: 'витирати рот', label: 'витерти рот' },
    ],
  },
  {
    id: 'dress-winter',
    title: 'Одягаюся взимку',
    steps: [
      { word: 'одягати штани', label: 'надіти штани' },
      { word: 'светр', label: 'надіти светр' },
      { word: 'взутися', label: 'взути черевики' },
      { word: 'одягати куртку', label: 'надіти куртку' },
      { word: 'одягати шапку', label: 'надіти шапку' },
      { word: 'рукавички', label: 'надіти рукавички' },
    ],
  },
  {
    id: 'make-sandwich',
    title: 'Роблю бутерброд',
    steps: [
      { word: 'мити руки', label: 'помити руки' },
      { word: 'хліб', label: 'взяти хліб' },
      { word: 'масло', label: 'намазати масло' },
      { word: 'сир', label: 'покласти сир' },
      { word: 'канапка', label: 'бутерброд готовий' },
    ],
  },
  {
    id: 'plant-flower',
    title: 'Саджу квітку',
    steps: [
      { word: 'земля', label: 'насипати землю' },
      { word: 'насіння', label: 'посадити насіння' },
      { word: 'поливати', label: 'полити водою' },
      { word: 'паросток', label: 'з’явився паросток' },
      { word: 'квітка', label: 'виросла квітка' },
    ],
  },
  {
    id: 'morning',
    title: 'Ранок',
    steps: [
      { word: 'прокинутися', label: 'прокинутися' },
      { word: 'застеляти ліжко', label: 'застелити ліжко' },
      { word: 'умитися', label: 'умитися' },
      { word: 'одягнутися', label: 'одягнутися' },
      { word: 'сніданок', label: 'поснідати' },
      { word: 'йти до школи', label: 'йти до школи' },
    ],
  },
  {
    id: 'pack-backpack',
    title: 'Збираю портфель',
    steps: [
      { word: 'рюкзак', label: 'відкрити портфель' },
      { word: 'книга', label: 'покласти підручник' },
      { word: 'зошит', label: 'покласти зошит' },
      { word: 'пенал', label: 'покласти пенал' },
      { word: 'надягати рюкзак', label: 'надіти портфель' },
    ],
  },
  {
    id: 'use-toilet',
    title: 'Йду в туалет',
    steps: [
      { word: 'піти в туалет', label: 'зайти в туалет' },
      { word: 'зняти штани', label: 'зняти штани' },
      { word: 'сидіти на туалеті', label: 'сісти на унітаз' },
      { word: 'туалетний папір', label: 'взяти папір' },
      { word: 'змити воду', label: 'змити воду' },
      { word: 'мити руки', label: 'помити руки' },
    ],
  },
  {
    id: 'go-to-bed',
    title: 'Іду спати',
    steps: [
      { word: 'прийняти душ', label: 'прийняти душ' },
      { word: 'піжама', label: 'надіти піжаму' },
      { word: 'чистити зуби', label: 'почистити зуби' },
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
      { word: 'дивитися в обидва боки', label: 'подивитися по боках' },
      { word: 'переходити', label: 'перейти дорогу' },
    ],
  },
  {
    id: 'build-snowman',
    title: 'Ліплю сніговика',
    steps: [
      { word: 'сніг', label: 'випав сніг' },
      { word: 'сніжка', label: 'зліпити сніжки' },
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
      { word: 'форма для випічки', label: 'вирізати фігурки' },
      { word: 'духовка', label: 'поставити в духовку' },
      { word: 'печиво', label: 'печиво готове' },
    ],
  },
  {
    id: 'make-tea',
    title: 'Заварюю чай',
    steps: [
      { word: 'чайник', label: 'закип’ятити чайник' },
      { word: 'чашка', label: 'взяти чашку' },
      { word: 'наливати', label: 'налити воду' },
      { word: 'пити чай', label: 'пити чай' },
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
      { word: 'кошик', label: 'взяти кошик' },
      { word: 'вибрати', label: 'вибрати продукти' },
      { word: 'стати в чергу', label: 'стати в чергу' },
      { word: 'купити', label: 'заплатити на касі' },
    ],
  },
  {
    id: 'paint-picture',
    title: 'Малюю фарбами',
    steps: [
      { word: 'папір', label: 'взяти аркуш' },
      { word: 'фарби', label: 'взяти фарби' },
      { word: 'малювати', label: 'намалювати картину' },
    ],
  },
  {
    id: 'dress-rain',
    title: 'Одягаюся в дощ',
    steps: [
      { word: 'дощ', label: 'пішов дощ' },
      { word: 'гумові чоботи', label: 'взути чоботи' },
      { word: 'парасолька', label: 'відкрити парасольку' },
    ],
  },
];

export function findBuiltinSequence(id: string): BuiltinSequence | undefined {
  return BUILTIN_SEQUENCES.find((seq) => seq.id === id);
}
