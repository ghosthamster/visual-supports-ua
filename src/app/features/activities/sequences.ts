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
    title: 'Збираю рюкзак',
    steps: [
      { word: 'рюкзак', label: 'відкрити рюкзак' },
      { word: 'книга', label: 'покласти підручник' },
      { word: 'зошит', label: 'покласти зошит' },
      { word: 'пенал', label: 'покласти пенал' },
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
      { word: 'надіти штани', label: 'надіти штани' },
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
      { word: 'форма для випічки', label: 'викласти на деко' },
      { word: 'духовка', label: 'поставити в духовку' },
      { word: 'печиво', label: 'печиво готове' },
    ],
  },
  {
    id: 'make-tea',
    title: 'Заварюю чай',
    steps: [
      { word: 'чайник', label: 'закип’ятити воду' },
      { word: 'чашка', label: 'взяти чашку' },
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
      { word: 'мочалка', label: 'намилитися мочалкою' },
      { word: 'прийняти душ', label: 'змити піну' },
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
      { word: 'рушник', label: 'витерти волосся' },
      { word: 'сушити волосся', label: 'висушити феном' },
    ],
  },
  {
    id: 'put-on-shoes',
    title: 'Взуваюся',
    steps: [
      { word: 'сідати', label: 'сісти' },
      { word: 'одягати шкарпетки', label: 'надіти шкарпетки' },
      { word: 'взутися', label: 'взути туфлі' },
      { word: "зав'язати шнурки", label: 'зав’язати шнурки' },
    ],
  },
  {
    id: 'set-table',
    title: 'Накриваю на стіл',
    steps: [
      { word: 'скатертина', label: 'постелити скатертину' },
      { word: 'тарілка', label: 'поставити тарілку' },
      { word: 'виделка', label: 'покласти виделку' },
      { word: 'сервірувати стіл', label: 'стіл накритий' },
    ],
  },
  {
    id: 'tidy-toys',
    title: 'Прибираю іграшки',
    steps: [
      { word: 'коробка', label: 'взяти коробку' },
      { word: 'прибирати', label: 'скласти іграшки в коробку' },
      { word: 'полиця', label: 'поставити на полицю' },
    ],
  },
  {
    id: 'wash-dishes',
    title: 'Мию посуд',
    steps: [
      { word: 'засіб для миття посуду', label: 'взяти засіб для посуду' },
      { word: 'мити тарілки', label: 'помити тарілку' },
      { word: 'сушарка для посуду', label: 'поставити на сушарку' },
    ],
  },
  {
    id: 'water-flowers',
    title: 'Поливаю квіти',
    steps: [
      { word: 'садова лійка', label: 'взяти лійку' },
      { word: 'відкривати кран', label: 'набрати води' },
      { word: 'поливати', label: 'полити квіти' },
    ],
  },
  {
    id: 'feed-cat',
    title: 'Годую кота',
    steps: [
      { word: 'кіт', label: 'кіт хоче їсти' },
      { word: 'миска для собаки', label: 'насипати корм у миску' },
      { word: 'годувати кота', label: 'дати корм коту' },
      { word: 'мити руки', label: 'помити руки' },
    ],
  },
  {
    id: 'peel-banana',
    title: 'Чищу банан',
    steps: [
      { word: 'банан', label: 'взяти банан' },
      { word: 'чистити банан', label: 'почистити банан' },
      { word: 'їсти', label: 'з’їсти банан' },
    ],
  },
  {
    id: 'eat-soup',
    title: 'Їм суп',
    steps: [
      { word: 'сідати за стіл', label: 'сісти за стіл' },
      { word: 'ложка', label: 'взяти ложку' },
      { word: 'їсти', label: 'їсти суп' },
      { word: 'витирати рот', label: 'витерти рот' },
    ],
  },
  {
    id: 'go-to-doctor',
    title: 'Іду до лікаря',
    steps: [
      { word: 'лікарня', label: 'прийти в лікарню' },
      { word: 'чекати в черзі', label: 'чекати свою чергу' },
      { word: 'лікар', label: 'зайти до лікаря' },
      { word: 'стетоскоп', label: 'лікар слухає' },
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
      { word: 'пилка для нігтів', label: 'підпиляти нігті' },
    ],
  },
  {
    id: 'do-laundry',
    title: 'Перу одяг',
    steps: [
      { word: 'кошик для білизни', label: 'взяти брудний одяг' },
      { word: 'прати', label: 'покласти одяг у машину' },
      { word: 'пральна машина', label: 'увімкнути прання' },
      { word: 'вішати білизну', label: 'розвісити білизну' },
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
