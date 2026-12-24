import type { ContentEdit } from './content-edit';
import { type PictureSwap, swapPicture } from './picture-swap';

/**
 * «Паспорт дитини» («Про мене»): a short, printable profile that helps new adults (a substitute
 * teacher, a therapist, camp staff) understand a child quickly. Every section is a list of short
 * items; an item has an optional pictogram or photo from the symbol library and a short text.
 */

export const PASSPORT_SECTION_IDS = [
  'communication',
  'likes',
  'dislikes',
  'calming',
  'unwell',
  'important',
] as const;
export type PassportSectionId = (typeof PASSPORT_SECTION_IDS)[number];

export interface PassportSectionMeta {
  readonly id: PassportSectionId;
  /** Heading in the child's voice, shown in the editor, in view mode and on paper. */
  readonly title: string;
  /** One calm sentence that tells the adult what to write here. */
  readonly hint: string;
  readonly placeholder: string;
  /** Colour of the heading band. White text on it has WCAG AA contrast. */
  readonly color: string;
  readonly maxTextLength: number;
  /** Items of this section use the full page width on paper (they tend to be long). */
  readonly wide: boolean;
}

export const PASSPORT_IDENTITY_TITLE = 'Мене звати…';
export const PASSPORT_IDENTITY_COLOR = '#1f5c99';

export const PASSPORT_SECTIONS: readonly PassportSectionMeta[] = [
  {
    id: 'communication',
    title: 'Я спілкуюся так',
    hint: 'Слова, жести, картки чи пристрій: як мені зручно сказати, чого я хочу.',
    placeholder: 'Наприклад: показую на картку «пити»',
    color: '#1b6b63',
    maxTextLength: 120,
    wide: false,
  },
  {
    id: 'likes',
    title: 'Мені подобається',
    hint: 'Заняття, іграшки, їжа, музика: усе, що приносить мені радість.',
    placeholder: 'Наприклад: гойдалка, машинки',
    color: '#246b42',
    maxTextLength: 120,
    wide: false,
  },
  {
    id: 'dislikes',
    title: 'Мені не подобається / мене засмучує',
    hint: 'Звуки, дотики, несподівані зміни: те, що мені важко витримати.',
    placeholder: 'Наприклад: гучні звуки',
    color: '#b04a10',
    maxTextLength: 120,
    wide: false,
  },
  {
    id: 'calming',
    title: 'Що мені допомагає заспокоїтися',
    hint: 'Що працює, коли мені тривожно: тиша, навушники, міцні обійми, улюблена річ.',
    placeholder: 'Наприклад: тихий куточок і навушники',
    color: '#6b3fa0',
    maxTextLength: 160,
    wide: false,
  },
  {
    id: 'unwell',
    title: 'Як зрозуміти, що мені погано',
    hint: 'Ознаки втоми, болю чи перевантаження: за чим дорослі можуть це помітити.',
    placeholder: 'Наприклад: закриваю вуха й відвертаюся',
    color: '#8c5a0b',
    maxTextLength: 160,
    wide: false,
  },
  {
    id: 'important',
    title: 'Важливо знати',
    hint: 'Алергії, ліки, медичні нотатки та все, що дорослим треба знати одразу.',
    placeholder: 'Наприклад: алергія на арахіс',
    color: '#b8332a',
    maxTextLength: 400,
    wide: true,
  },
];

const SECTION_BY_ID = new Map(PASSPORT_SECTIONS.map((section) => [section.id, section]));

export function passportSectionMeta(id: PassportSectionId): PassportSectionMeta {
  return SECTION_BY_ID.get(id)!;
}

export const MAX_PASSPORT_NAME_LENGTH = 60;
export const MAX_PASSPORT_AGE_LENGTH = 20;
export const MAX_PASSPORT_ITEMS_PER_SECTION = 12;

export interface PassportItem {
  /** Short text; may be empty when the item is just a picture. */
  text: string;
  /** Library symbol id (`arasaac:5936`, `photo:<uuid>`), or null when there is no picture. */
  symbolId: string | null;
}

export type PassportSections = Record<PassportSectionId, PassportItem[]>;

export interface Passport {
  id: string;
  /** The child's name or a nickname. May be empty while the passport is being filled in. */
  name: string;
  /** Free text, e.g. «7 років». Empty when not given. */
  age: string;
  /** Optional photo (or any symbol) from the library. */
  photoId: string | null;
  sections: PassportSections;
  createdAt: number;
  updatedAt: number;
  contentEdit?: ContentEdit;
}

export function emptyPassportSections(): PassportSections {
  return {
    communication: [],
    likes: [],
    dislikes: [],
    calming: [],
    unwell: [],
    important: [],
  };
}

/** Name for lists, headings and confirmations. */
export function passportLabel(passport: Pick<Passport, 'name'>): string {
  return passport.name.trim() || 'Без імені';
}

/** What an item says: its text, or the pictogram's label when it is only a picture. */
export function passportItemText(
  item: PassportItem,
  labels: ReadonlyMap<string, string> = new Map(),
): string {
  const text = item.text.trim();
  if (text || !item.symbolId) return text;
  return labels.get(item.symbolId)?.trim() ?? '';
}

/** Every library symbol the passport shows, the photo first. */
export function passportSymbolIds(passport: Passport): string[] {
  const ids = passport.photoId ? [passport.photoId] : [];
  for (const id of PASSPORT_SECTION_IDS) {
    for (const item of passport.sections[id]) if (item.symbolId) ids.push(item.symbolId);
  }
  return [...new Set(ids)];
}

export function passportUsesSymbol(passport: Passport, symbolId: string): boolean {
  return passport.photoId === symbolId || passportSymbolIds(passport).includes(symbolId);
}

/** Drops the picture from every place it is used; the text of the items stays. */
export function clearPassportSymbol(passport: Passport, symbolId: string, now: number): Passport {
  const sections = emptyPassportSections();
  for (const id of PASSPORT_SECTION_IDS) {
    sections[id] = passport.sections[id]
      .map((item) => (item.symbolId === symbolId ? { ...item, symbolId: null } : item))
      .filter((item) => item.text.trim() || item.symbolId);
  }
  return {
    ...passport,
    photoId: passport.photoId === symbolId ? null : passport.photoId,
    sections,
    updatedAt: Math.max(now, passport.updatedAt + 1),
  };
}

/** An item that is only a picture says the picture's name, also on paper: it keeps that word. */
export function swapPassportPicture(passport: Passport, swap: PictureSwap): Passport {
  const sections = emptyPassportSections();
  for (const { id, maxTextLength } of PASSPORT_SECTIONS) {
    sections[id] = passport.sections[id].map((item) => {
      const next = swapPicture(item, swap);
      return next === item || item.text.trim() || !swap.word
        ? next
        : { ...next, text: swap.word.slice(0, maxTextLength).trim() };
    });
  }
  return {
    ...passport,
    photoId: passport.photoId === swap.from ? swap.to : passport.photoId,
    sections,
  };
}

export function validPassportItem(item: PassportItem, maxTextLength = 400): boolean {
  return (
    !!item &&
    typeof item === 'object' &&
    typeof item.text === 'string' &&
    item.text.length <= maxTextLength &&
    (item.symbolId === null || (typeof item.symbolId === 'string' && !!item.symbolId.trim()))
  );
}

export function validPassport(passport: Passport): boolean {
  return (
    !!passport &&
    typeof passport === 'object' &&
    typeof passport.name === 'string' &&
    passport.name.length <= MAX_PASSPORT_NAME_LENGTH &&
    typeof passport.age === 'string' &&
    passport.age.length <= MAX_PASSPORT_AGE_LENGTH &&
    (passport.photoId === null ||
      (typeof passport.photoId === 'string' && !!passport.photoId.trim())) &&
    Number.isFinite(passport.createdAt) &&
    Number.isFinite(passport.updatedAt) &&
    !!passport.sections &&
    typeof passport.sections === 'object' &&
    PASSPORT_SECTIONS.every(({ id, maxTextLength }) => {
      const items = passport.sections[id];
      return (
        Array.isArray(items) &&
        items.length <= MAX_PASSPORT_ITEMS_PER_SECTION &&
        items.every((item) => validPassportItem(item, maxTextLength))
      );
    })
  );
}
