import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../../core/models';
import {
  defaultScaleColors,
  type ScaleLevel,
  type ScaleLevelCount,
  type ScaleOrientation,
} from '../../core/scale';
import { VOCABULARY_UK } from '../../data/vocabulary-uk';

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
        strategy: 'Слухаю очима й вухами, чекаю своєї черги.',
      },
      {
        number: 2,
        color: GREEN_2,
        label: 'Шепіт',
        description: 'Говорю дуже тихо, чутно лише поруч.',
        vocabularyKey: 'тихо',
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
        vocabularyKey: 'занадто голосно',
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
        description: 'Тіло розслаблене, думки рівні, мені затишно.',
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
        vocabularyKey: 'градусник',
        strategy: 'Показую дорослому, де саме відчуваю незручність.',
      },
      {
        number: 3,
        color: AMBER_3,
        label: 'Помірно болить',
        description: 'Біль помітний і заважає зосередитися.',
        vocabularyKey: 'болить голова',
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
        vocabularyKey: 'лікар',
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
        strategy: 'Безпечно випускаю рух на прогулянці чи фітболі, потім повільно дихаю.',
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
];

const VOCABULARY_BY_UK = new Map(VOCABULARY_UK.map((entry) => [entry.uk, entry]));

export function resolveScaleTemplateSymbol(vocabularyKey: string): SymbolRecord {
  const entry = VOCABULARY_BY_UK.get(vocabularyKey);
  if (!entry || typeof entry.arasaacId !== 'number') {
    throw new Error(`У словнику немає піктограми для ключа «${vocabularyKey}».`);
  }
  const id = `arasaac:${entry.arasaacId}`;
  return {
    id,
    source: 'arasaac',
    sourceId: String(entry.arasaacId),
    labelUk: entry.uk,
    keywords: [entry.uk, ...(entry.aliases ?? [])],
    imageUrl: `https://static.arasaac.org/pictograms/${entry.arasaacId}/${entry.arasaacId}_500.png`,
    attribution: ARASAAC_ATTRIBUTION,
  };
}

export function buildScaleFromTemplate(template: ScaleTemplate): {
  title: string;
  levelCount: ScaleLevelCount;
  orientation: ScaleOrientation;
  levels: ScaleLevel[];
  pictures: SymbolRecord[];
} {
  const pictures: SymbolRecord[] = [];
  const levels: ScaleLevel[] = template.levels.map((level) => {
    const picture = resolveScaleTemplateSymbol(level.vocabularyKey);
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
