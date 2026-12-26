import type { CardSetPreset } from './card-sets.data';

/**
 * «Хто сьогодні в класі»: a field and cut-out cards for the morning circle. The teacher glues the
 * photos and writes the names on paper: the app asks for none and stores nothing here.
 */
export const WHO_IS_HERE = {
  id: 'who-is-here',
  titleUk: 'Хто сьогодні в класі',
  pageTitle: 'Хто сьогодні в класі: картки для ранкового кола',
  descriptionUk:
    'Аркуш із місцями «У школі» та «Не в школі» і картки для фото й імен дітей — для ранкового кола.',
} as const;

/** The set after which the list shows it and «Перевір розклад». */
export const WHO_IS_HERE_AFTER: CardSetPreset['id'] = 'school-day';

/** Words for the search of the list, besides the title and the description. */
export const WHO_IS_HERE_WORDS =
  'присутні відсутні присутність відвідування перекличка ранкове коло прихід до школи';

export interface WhoIsHereZone {
  readonly id: 'here' | 'away';
  readonly label: string;
  readonly arasaacId: number;
}

/**
 * «Вдома» would be untrue for a child in hospital. The picture shows an empty place at a desk; the
 * sheet prints only its left half (`.zone--away` in the styles).
 */
export const WHO_IS_HERE_ZONES: readonly WhoIsHereZone[] = [
  { id: 'here', label: 'У школі', arasaacId: 3082 },
  { id: 'away', label: 'Не в\u00a0школі', arasaacId: 29062 },
];

export const WHO_IS_HERE_STEPS: readonly string[] = [
  'Надрукуйте обидва аркуші. Наклейте на картки фото, де обличчя видно великим, підпишіть імена від руки, виріжте картки й прикріпіть липучки.',
  'До приходу дітей усі картки висять на «Не в школі».',
  'Дитина приходить, знаходить свою картку й переносить її на «У школі». Якщо це важко, запропонуйте вибрати з двох карток.',
  'На ранковому колі разом подивіться, хто сьогодні є, а кого немає. Про відсутніх скажіть спокійно: «Сьогодні Марко не в школі».',
  'Не хваліть за те, що дитина прийшла, і не дорікайте, що її не було: це залежить не від неї. Причину при всіх не обговорюйте.',
  'Після уроків поверніть усі картки на «Не в школі».',
];

export const WHO_IS_HERE_MIN = 4;
/** Every child needs a place in both halves of one A4 sheet, on a card of at least 28 mm. */
export const WHO_IS_HERE_MAX = 12;

/** Sizes in mm. The places are 2 mm larger than the cards in both directions. */
export interface WhoIsHereLayout {
  readonly columns: number;
  readonly card: { readonly width: number; readonly height: number };
  readonly place: { readonly width: number; readonly height: number };
  /** The frame for the photo. */
  readonly photo: { readonly width: number; readonly height: number };
}

export function whoIsHereLayout(children: number): WhoIsHereLayout {
  const width = children > 6 ? 33 : 45;
  const height = children > 8 ? 33 : 52;
  return {
    columns: children > 6 ? 4 : 3,
    card: { width, height },
    place: { width: width + 2, height: height + 2 },
    // 1.5 mm around it, and 8 mm under it for the name.
    photo: { width: width - 3, height: height - 11 },
  };
}
