import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../../core/models';
import {
  defaultScaleColors,
  type ScaleLevel,
  type ScaleLevelCount,
  type ScaleOrientation,
} from '../../core/scale';
import { findPin } from '../../data/vocabulary-pins';
import type { VocabularyEntry } from '../../data/vocabulary-uk';

export interface ScaleTemplateLevel {
  readonly number: number;
  readonly color: string;
  readonly label: string;
  readonly description: string;
  /** Exact `uk` key from `VOCABULARY_UK` (resolved to its pinned ARASAAC pictogram). */
  readonly vocabularyKey: string;
  readonly strategy: string;
}

export interface ScaleTemplate {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly levelCount: ScaleLevelCount;
  readonly orientation: ScaleOrientation;
  /** 0-based index of the level whose pictogram is shown on the template card. */
  readonly previewIndex: number;
  readonly levels: readonly ScaleTemplateLevel[];
}

const [COOL_1, GREEN_2, AMBER_3, ORANGE_4, RED_5] = defaultScaleColors(5);
const [TRI_GREEN_1, TRI_AMBER_2, TRI_RED_3] = defaultScaleColors(3);

export const SCALE_TEMPLATES: readonly ScaleTemplate[] = [
  {
    id: 'voice',
    title: 'Мій голос',
    summary: 'Допомагає обрати зручну гучність голосу в класі, вдома або на прогулянці.',
    levelCount: 5,
    orientation: 'vertical',
    previewIndex: 2,
    levels: [
      {
        number: 1,
        color: COOL_1,
        label: 'Тиша',
        description: 'Голос відпочиває, навколо тихо.',
        vocabularyKey: 'сидіти тихо',
        strategy: 'Слухаю й чекаю своєї черги.',
      },
      {
        number: 2,
        color: GREEN_2,
        label: 'Шепіт',
        description: 'Говорю дуже тихо, чутно лише поруч.',
        vocabularyKey: 'шепотіти',
        strategy: 'Підходжу ближче, коли хочу щось сказати.',
      },
      {
        number: 3,
        color: AMBER_3,
        label: 'Спокійний голос',
        description: 'Звичайний голос для розмови в класі чи вдома.',
        vocabularyKey: 'говорити',
        strategy: 'Говорю спокійно, мене добре чують.',
      },
      {
        number: 4,
        color: ORANGE_4,
        label: 'Гучний голос',
        description: 'Мене чути здалеку — зручно надворі чи на майданчику.',
        vocabularyKey: 'гучний',
        strategy: 'У приміщенні пробую стишити голос на один крок.',
      },
      {
        number: 5,
        color: RED_5,
        label: 'Крик',
        description: 'Голос дуже сильний — коли небезпека або дуже важко.',
        vocabularyKey: 'кричати',
        strategy: 'Роблю паузу, глибоко вдихаю або прошу про допомогу.',
      },
    ],
  },
  {
    id: 'emotions',
    title: 'Термометр емоцій',
    summary: 'Допомагає помітити свій стан і вчасно обрати спокійний спосіб підтримки.',
    levelCount: 5,
    orientation: 'vertical',
    previewIndex: 0,
    levels: [
      {
        number: 1,
        color: COOL_1,
        label: 'Спокійно',
        description: 'Тіло розслаблене, думки спокійні, мені затишно.',
        vocabularyKey: 'спокійний',
        strategy: 'Можна вчитися, гратися і спілкуватися.',
      },
      {
        number: 2,
        color: GREEN_2,
        label: 'Радісно і добре',
        description: 'Є приємна енергія, цікаво займатися справами.',
        vocabularyKey: 'усміхатися',
        strategy: 'Ділюся гарним настроєм і тримаю свій темп.',
      },
      {
        number: 3,
        color: AMBER_3,
        label: 'Хвилювання',
        description: 'З’являється напруга або сумніви, стає трохи незручно.',
        vocabularyKey: 'тривожно',
        strategy: 'Повільно дихаю, п’ю воду або кажу дорослому.',
      },
      {
        number: 4,
        color: ORANGE_4,
        label: 'Злість зростає',
        description: 'Тіло напружене, складно слухати й чекати.',
        vocabularyKey: 'роздратований',
        strategy: 'Переходжу в тихе місце або прошу коротку перерву.',
      },
      {
        number: 5,
        color: RED_5,
        label: 'Дуже сильні емоції',
        description: 'Емоції переповнюють, зараз важко контролювати слова й рухи.',
        vocabularyKey: 'сердитий',
        strategy: 'Зупиняюся, іду в куточок спокою і приймаю допомогу дорослого.',
      },
    ],
  },
  {
    id: 'noise',
    title: 'Наскільки гучно',
    summary: 'Показує, чи комфортно вухам зараз і коли варто одягти навушники чи вийти в тишу.',
    levelCount: 5,
    orientation: 'vertical',
    previewIndex: 3,
    levels: [
      {
        number: 1,
        color: COOL_1,
        label: 'Зовсім тихо',
        description: 'Майже не чутно звуків, вухам комфортно.',
        vocabularyKey: 'тихо',
        strategy: 'Можна спокійно відпочивати або зосередитися.',
      },
      {
        number: 2,
        color: GREEN_2,
        label: 'Приємна тиша',
        description: 'Спокійні звуки, чутно окремі голоси.',
        vocabularyKey: 'слухати',
        strategy: 'Зручно працювати, читати і слухати.',
      },
      {
        number: 3,
        color: AMBER_3,
        label: 'Помірний шум',
        description: 'Одночасно звучать різні голоси або музика.',
        vocabularyKey: 'клас',
        strategy: 'Якщо стає втомливо, можна сісти далі від шуму.',
      },
      {
        number: 4,
        color: ORANGE_4,
        label: 'Доволі гучно',
        description: 'Звуків багато, вухам стає некомфортно.',
        vocabularyKey: 'навушники',
        strategy: 'Одягаю навушники або прошу трохи тиші.',
      },
      {
        number: 5,
        color: RED_5,
        label: 'Надто гучно',
        description: 'Шум перевантажує, хочеться закрити вуха.',
        vocabularyKey: 'занадто голосно',
        strategy: 'Виходжу в тихіше місце і показую картку «Перерва».',
      },
    ],
  },
  {
    id: 'pain',
    title: 'Мій біль',
    summary: 'Зручна шкала для візиту до лікаря або вдома, щоб показати силу болю без слів.',
    levelCount: 5,
    orientation: 'vertical',
    previewIndex: 3,
    // One picture for every level with pain: a head, a belly or a doctor would say where it hurts,
    // not how much. The number and the colour carry the strength.
    levels: [
      {
        number: 1,
        color: COOL_1,
        label: 'Не болить',
        description: 'Тіло почувається добре, нічого не турбує.',
        vocabularyKey: 'все добре',
        strategy: 'Можна займатися звичними справами.',
      },
      {
        number: 2,
        color: GREEN_2,
        label: 'Ледь відчутно',
        description: 'Легкий дискомфорт, але ще можна гратися й розмовляти.',
        vocabularyKey: 'мені боляче',
        strategy: 'Показую дорослому, де саме відчуваю незручність.',
      },
      {
        number: 3,
        color: AMBER_3,
        label: 'Помірно болить',
        description: 'Біль помітний і заважає зосередитися.',
        vocabularyKey: 'мені боляче',
        strategy: 'Відпочиваю, п’ю воду і кажу дорослому або лікарю.',
      },
      {
        number: 4,
        color: ORANGE_4,
        label: 'Сильно болить',
        description: 'Біль сильний, важко займатися справами.',
        vocabularyKey: 'мені боляче',
        strategy: 'Прошу допомоги у дорослого та показую місце болю.',
      },
      {
        number: 5,
        color: RED_5,
        label: 'Дуже сильний біль',
        description: 'Біль дуже сильний, потрібна швидка турбота.',
        vocabularyKey: 'мені боляче',
        strategy: 'Прошу покликати лікаря, тримаю дорослого за руку і спокійно дихаю.',
      },
    ],
  },
  {
    id: 'energy',
    title: 'Скільки енергії',
    summary: 'Допомагає зрозуміти, чи потрібен зараз відпочинок, спокійна справа чи руханка.',
    levelCount: 5,
    orientation: 'vertical',
    previewIndex: 2,
    levels: [
      {
        number: 1,
        color: COOL_1,
        label: 'Сил майже немає',
        description: 'Хочеться полежати, очі й тіло просять відпочинку.',
        vocabularyKey: 'хочу спати',
        strategy: 'Відпочиваю в тихому місці, п’ю воду або роблю паузу.',
      },
      {
        number: 2,
        color: GREEN_2,
        label: 'Мало енергії',
        description: 'Рухи повільні, важко братися за складні завдання.',
        vocabularyKey: 'втомлений',
        strategy: 'Обираю спокійне заняття і рухаюся у власному темпі.',
      },
      {
        number: 3,
        color: AMBER_3,
        label: 'Якраз достатньо',
        description: 'Тіло й увага готові до навчання, ігор і розмов.',
        vocabularyKey: 'читати',
        strategy: 'Зручний час для занять, творчості та спілкування.',
      },
      {
        number: 4,
        color: ORANGE_4,
        label: 'Багато енергії',
        description: 'Хочеться рухатися, важко довго сидіти на місці.',
        vocabularyKey: 'бігти',
        strategy: 'Роблю коротку руханку, розтягуюся або виходжу пройтися.',
      },
      {
        number: 5,
        color: RED_5,
        label: 'Енергія переповнює',
        description: 'Рухи дуже швидкі, складно зупинитися.',
        vocabularyKey: 'стрибати',
        strategy: 'Гуляю або стрибаю на фітболі, потім повільно дихаю.',
      },
    ],
  },
  {
    id: 'feeling',
    title: 'Як я себе почуваю',
    summary: 'Проста шкала з трьох рівнів для швидкої перевірки стану в будь-яку мить.',
    levelCount: 3,
    orientation: 'vertical',
    previewIndex: 0,
    levels: [
      {
        number: 1,
        color: TRI_GREEN_1,
        label: 'Мені добре',
        description: 'Спокійно, комфортно, є сили на справи.',
        vocabularyKey: 'веселий',
        strategy: 'Продовжую заняття або гру.',
      },
      {
        number: 2,
        color: TRI_AMBER_2,
        label: 'Мені трохи складно',
        description: 'З’являється втома, хвилювання або дискомфорт.',
        vocabularyKey: 'тривожно',
        strategy: 'Роблю коротку перерву, дихаю повільно або п’ю воду.',
      },
      {
        number: 3,
        color: TRI_RED_3,
        label: 'Мені потрібна допомога',
        description: 'Зараз важко впоратися наодинці.',
        vocabularyKey: 'допоможи',
        strategy: 'Іду до дорослого або в куточок спокою.',
      },
    ],
  },
  {
    id: 'anxiety',
    title: 'Моя тривога',
    summary: 'Допомагає помітити хвилювання й вчасно обрати спосіб заспокоїтися.',
    levelCount: 5,
    orientation: 'vertical',
    previewIndex: 2,
    levels: [
      {
        number: 1,
        color: COOL_1,
        label: 'Спокійно',
        description: 'Думки спокійні, тіло розслаблене, нічого не лякає.',
        vocabularyKey: 'спокійний',
        strategy: 'Можна спокійно вчитися, гратися й спілкуватися.',
      },
      {
        number: 2,
        color: GREEN_2,
        label: 'Легке хвилювання',
        description: 'З’являються дрібні сумніви, але ще легко зосередитися.',
        vocabularyKey: 'розгублений',
        strategy: 'Запитую дорослого або дивлюся на розклад дня.',
      },
      {
        number: 3,
        color: AMBER_3,
        label: 'Тривожно',
        description: 'Серце б’ється швидше, складно всидіти на місці.',
        vocabularyKey: 'тривожно',
        strategy: 'Повільно вдихаю і видихаю, стискаю м’ячик-антистрес або п’ю воду.',
      },
      {
        number: 4,
        color: ORANGE_4,
        label: 'Сильна тривога',
        description: 'Думки плутаються, хочеться сховатися або вийти.',
        vocabularyKey: 'стривожений',
        strategy: 'Прошу коротку перерву й переходжу в куточок спокою.',
      },
      {
        number: 5,
        color: RED_5,
        label: 'Дуже страшно',
        description: 'Хвилювання переповнює, зараз важко говорити словами.',
        vocabularyKey: 'мені страшно',
        strategy: 'Тримаю дорослого за руку, надягаю навушники й спокійно дихаю.',
      },
    ],
  },
  {
    id: 'fatigue',
    title: 'Моя втома',
    summary: 'Показує, скільки сил залишилося і коли час зробити паузу чи відпочити.',
    levelCount: 5,
    orientation: 'vertical',
    previewIndex: 2,
    levels: [
      {
        number: 1,
        color: COOL_1,
        label: 'Бадьоро',
        description: 'Є багато сил, голова ясна, легко виконувати завдання.',
        vocabularyKey: 'усміхатися',
        strategy: 'Займаюся звичними справами, навчанням і грою.',
      },
      {
        number: 2,
        color: GREEN_2,
        label: 'Сил достатньо',
        description: 'Почуваюся добре, можу працювати у своєму темпі.',
        vocabularyKey: 'все добре',
        strategy: 'Продовжую справу й не поспішаю.',
      },
      {
        number: 3,
        color: AMBER_3,
        label: 'Легка втома',
        description: 'Увага трохи розсіюється, хочеться перевести подих.',
        vocabularyKey: 'позіхати',
        strategy: 'Роблю коротку паузу, п’ю воду й розминаю плечі.',
      },
      {
        number: 4,
        color: ORANGE_4,
        label: 'Сильна втома',
        description: 'Важко зосередитися, рухи стають повільними.',
        vocabularyKey: 'втомлений',
        strategy: 'Прошу дорослого спростити завдання або дати час відпочити.',
      },
      {
        number: 5,
        color: RED_5,
        label: 'Сил не залишилося',
        description: 'Очі заплющуються, тіло просить тиші та сну.',
        vocabularyKey: 'виснажений',
        strategy: 'Переходжу в тихе місце, лягаю відпочити або готуюся до сну.',
      },
    ],
  },
  {
    id: 'problem-size',
    title: 'Наскільки велика проблема',
    summary:
      'Допомагає оцінити, чи це дрібниця, яку легко виправити, чи потрібна допомога дорослого.',
    levelCount: 5,
    orientation: 'vertical',
    previewIndex: 2,
    levels: [
      {
        number: 1,
        color: COOL_1,
        label: 'Дрібниця',
        description: 'Зламався олівець або впала ручка — це легко виправити за мить.',
        vocabularyKey: 'маленький',
        strategy: 'Виправляю ситуацію самостійно й продовжую справу.',
      },
      {
        number: 2,
        color: GREEN_2,
        label: 'Невелика проблема',
        description: 'Помилка в зошиті або щось не вийшло з першого разу.',
        vocabularyKey: 'помилка',
        strategy: 'Повільно дихаю й пробую ще раз.',
      },
      {
        number: 3,
        color: AMBER_3,
        label: 'Середня проблема',
        description: 'Змінилися плани або виникла суперечка під час гри.',
        vocabularyKey: 'розгублений',
        strategy: 'Зупиняюся й прошу дорослого допомогти домовитися.',
      },
      {
        number: 4,
        color: ORANGE_4,
        label: 'Велика проблема',
        description: 'Щось загубилося, зламалося або стало боляче.',
        vocabularyKey: 'допоможи',
        strategy: 'Одразу звертаюся до дорослого за підтримкою.',
      },
      {
        number: 5,
        color: RED_5,
        label: 'Надзвичайна ситуація',
        description: 'Є загроза безпеці, пожежа, тривога або сильна травма.',
        vocabularyKey: 'небезпечно',
        strategy: 'Слухаю дорослого й швидко переходжу в безпечне місце.',
      },
    ],
  },
  {
    id: 'hunger',
    title: 'Мій голод',
    summary: 'Показує, наскільки хочеться їсти, і допомагає вчасно попросити їжу чи перекус.',
    levelCount: 5,
    orientation: 'vertical',
    previewIndex: 2,
    levels: [
      {
        number: 1,
        color: COOL_1,
        label: 'Повна ситість',
        description: 'У животі комфортно, їсти зараз зовсім не хочеться.',
        vocabularyKey: 'задоволений',
        strategy: 'Можна спокійно гратися, вчитися або пити воду.',
      },
      {
        number: 2,
        color: GREEN_2,
        label: 'Комфортно',
        description: 'Голоду ще немає, сил вистачає на справи.',
        vocabularyKey: 'все добре',
        strategy: 'Продовжую заняття до обіду чи перекусу.',
      },
      {
        number: 3,
        color: AMBER_3,
        label: 'Хочеться перекусити',
        description: 'З’являється легке відчуття голоду.',
        vocabularyKey: 'яблуко',
        strategy: 'Кажу дорослому, що хочу перекусити, і обираю щось легке.',
      },
      {
        number: 4,
        color: ORANGE_4,
        label: 'Сильний голод',
        description: 'У животі бурчить, стає важче зосередитися.',
        vocabularyKey: 'хочу їсти',
        strategy: 'Показую картку «Хочу їсти» й прошу дорослого дати їжу.',
      },
      {
        number: 5,
        color: RED_5,
        label: 'Дуже голодно',
        description: 'Голод заважає всьому, з’являється втома або роздратування.',
        vocabularyKey: 'обід',
        strategy: 'Прошу їжу в дорослого й їм повільно, потім відпочиваю.',
      },
    ],
  },
  {
    id: 'personal-space',
    title: 'Особистий простір',
    summary: 'Показує, яка відстань зараз зручна під час розмови, гри чи очікування.',
    levelCount: 3,
    orientation: 'vertical',
    previewIndex: 0,
    levels: [
      {
        number: 1,
        color: TRI_GREEN_1,
        label: 'Зручна відстань',
        description: 'Навколо достатньо місця, мені спокійно поруч з іншими.',
        vocabularyKey: 'тримати відстань',
        strategy: 'Можна комфортно спілкуватися й гратися разом.',
      },
      {
        number: 2,
        color: TRI_AMBER_2,
        label: 'Трохи надто близько',
        description: 'Хтось стоїть надто близько, стає незручно.',
        vocabularyKey: 'близько',
        strategy: 'Роблю крок назад або ввічливо прошу дати трохи місця.',
      },
      {
        number: 3,
        color: TRI_RED_3,
        label: 'Занадто близько',
        description: 'Особистий простір порушено, хочеться побути окремо.',
        vocabularyKey: 'стоп',
        strategy: 'Кажу «Стоп», відходжу далі й звертаюся до дорослого.',
      },
    ],
  },
  {
    id: 'task-difficulty',
    title: 'Наскільки складне завдання',
    summary: 'Допомагає показати вчителю, чи зрозуміле завдання і яка підказка потрібна.',
    levelCount: 5,
    orientation: 'vertical',
    previewIndex: 2,
    levels: [
      {
        number: 1,
        color: COOL_1,
        label: 'Дуже легко',
        description: 'Усе зрозуміло з першого погляду, можу виконати без підказок.',
        vocabularyKey: 'самостійно',
        strategy: 'Працюю у своєму темпі й перевіряю результат.',
      },
      {
        number: 2,
        color: GREEN_2,
        label: 'Зрозуміло',
        description: 'Потрібна увага, але я знаю, з чого почати.',
        vocabularyKey: 'правильно',
        strategy: 'Виконую завдання крок за кроком.',
      },
      {
        number: 3,
        color: AMBER_3,
        label: 'Потрібна підказка',
        description: 'Деякі кроки незрозумілі, виникають запитання.',
        vocabularyKey: 'підняти руку',
        strategy: 'Піднімаю руку й прошу пояснити ще раз.',
      },
      {
        number: 4,
        color: ORANGE_4,
        label: 'Складно',
        description: 'Завдання здається занадто великим або заплутаним.',
        vocabularyKey: 'не розумію',
        strategy: 'Прошу показати приклад і розбити завдання на менші кроки.',
      },
      {
        number: 5,
        color: RED_5,
        label: 'Зараз занадто важко',
        description: 'Не виходить зосередитися, зростає напруга.',
        vocabularyKey: 'мені потрібна перерва',
        strategy: 'Беру коротку перерву й повертаюся до завдання разом із дорослим.',
      },
    ],
  },
  {
    id: 'break-need',
    title: 'Чи потрібна перерва',
    summary: 'Швидка шкала для уроку чи дому, щоб вчасно попросити паузу до перевантаження.',
    levelCount: 3,
    orientation: 'vertical',
    previewIndex: 1,
    levels: [
      {
        number: 1,
        color: TRI_GREEN_1,
        label: 'Можу працювати далі',
        description: 'Почуваюся спокійно, вистачає уваги й сил.',
        vocabularyKey: 'читати',
        strategy: 'Продовжую урок або гру.',
      },
      {
        number: 2,
        color: TRI_AMBER_2,
        label: 'Скоро знадобиться пауза',
        description: 'Починається втома або відволікають звуки навколо.',
        vocabularyKey: 'подихати',
        strategy: 'Попереджаю дорослого, що після цього кроку мені потрібна пауза.',
      },
      {
        number: 3,
        color: TRI_RED_3,
        label: 'Перерва потрібна зараз',
        description: 'Складно слухати й зосереджуватися, час відпочити.',
        vocabularyKey: 'куточок спокою',
        strategy: 'Показую картку «Перерва» й переходжу в тихе місце.',
      },
    ],
  },
];

/** The part of the full dictionary a template needs to add search aliases to its pictures. */
export type ScaleAliasSource = readonly Pick<VocabularyEntry, 'uk' | 'aliases'>[];

/** `uk -> aliases` of the full dictionary, for `resolveScaleTemplateSymbol`. */
export function scaleAliasMap(
  dictionary?: ScaleAliasSource,
): ReadonlyMap<string, readonly string[]> {
  return new Map(
    (dictionary ?? []).flatMap((entry) =>
      entry.aliases ? [[entry.uk, entry.aliases] as const] : [],
    ),
  );
}

/**
 * `aliases` (the full dictionary, a lazy chunk) only adds search keywords to a picture that is going to
 * be saved; the pinned picture and label come from the slim index, so listing templates needs no
 * dictionary.
 */
export function resolveScaleTemplateSymbol(
  vocabularyKey: string,
  aliases?: ReadonlyMap<string, readonly string[]>,
): SymbolRecord {
  const entry = findPin(vocabularyKey);
  if (!entry || typeof entry.arasaacId !== 'number') {
    throw new Error(`У словнику немає піктограми для ключа «${vocabularyKey}».`);
  }
  const id = `arasaac:${entry.arasaacId}`;
  return {
    id,
    source: 'arasaac',
    sourceId: String(entry.arasaacId),
    labelUk: entry.uk,
    keywords: [entry.uk, ...(aliases?.get(entry.uk) ?? [])],
    imageUrl: `https://static.arasaac.org/pictograms/${entry.arasaacId}/${entry.arasaacId}_500.png`,
    attribution: ARASAAC_ATTRIBUTION,
  };
}

export function findScaleTemplate(id: string | null | undefined): ScaleTemplate | undefined {
  return SCALE_TEMPLATES.find((template) => template.id === id);
}

/** The title of a ready scale's own page in the browser tab, search results and link previews. */
export function scaleTemplatePageTitle(template: ScaleTemplate): string {
  return `Шкала для дітей «${template.title}»`;
}

export function buildScaleFromTemplate(
  template: ScaleTemplate,
  dictionary?: ScaleAliasSource,
): {
  title: string;
  levelCount: ScaleLevelCount;
  orientation: ScaleOrientation;
  levels: ScaleLevel[];
  pictures: SymbolRecord[];
} {
  const pictures: SymbolRecord[] = [];
  const aliases = new Map<string, readonly string[]>(
    (dictionary ?? []).flatMap((entry) =>
      entry.aliases ? [[entry.uk, entry.aliases] as const] : [],
    ),
  );
  const levels: ScaleLevel[] = template.levels.map((level) => {
    const picture = resolveScaleTemplateSymbol(level.vocabularyKey, aliases);
    pictures.push(picture);
    return {
      number: level.number,
      color: level.color,
      label: level.label,
      description: level.description,
      symbolId: picture.id,
      strategy: level.strategy,
    };
  });
  return {
    title: template.title,
    levelCount: template.levelCount,
    orientation: template.orientation,
    levels,
    pictures,
  };
}
