import type { HAIR_OPTIONS, SKIN_OPTIONS } from '../../core/models';

/** Ukrainian names for the ARASAAC skin and hair options. An empty value means "standard". */
export const SKIN_LABELS: Record<(typeof SKIN_OPTIONS)[number], string> = {
  white: 'Світла',
  black: 'Темна',
  assian: 'Світло-золотиста',
  mulatto: 'Світло-коричнева',
  aztec: 'Смаглява',
};

export const HAIR_LABELS: Record<(typeof HAIR_OPTIONS)[number], string> = {
  blonde: 'Біляве',
  brown: 'Каштанове',
  darkBrown: 'Темно-каштанове',
  gray: 'Сиве',
  darkGray: 'Темно-сиве',
  red: 'Руде',
  black: 'Чорне',
};
