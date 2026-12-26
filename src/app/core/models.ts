import type { KidHomeConfig, KidHomeSet } from '../features/kid-home/kid-home-config';
import type { ContentEdit } from './content-edit';
import type { KeyringSet } from './keyring';
import type { NumberShapeSettings } from './number-shapes';
import type { Passport } from './passport';
import type { Scale } from './scale';
import type { ShelterPack } from './shelter-pack';
import type { TalkBoard } from './talk-board';
import type { Worksheet } from './worksheet';

/**
 * Shared data contracts. Every feature (symbols, boards, library, backup)
 * builds on these types. Change them deliberately: they are persisted in
 * IndexedDB and in backup files (see BACKUP_SCHEMA_VERSION).
 */

export type SymbolSource = 'arasaac' | 'photo' | 'dyvogra' | 'mulberry';

export interface SymbolRecord {
  /** Local id, e.g. `arasaac:2248`, `arasaac:2248:black:red` or `photo:<uuid>`. */
  id: string;
  source: SymbolSource;
  /** Id in the source library (ARASAAC pictogram id); empty for photos. */
  sourceId: string;
  labelUk: string;
  keywords: string[];
  /** Cached PNG for offline use and printing. */
  imageBlob?: Blob;
  /** Stable across IndexedDB reads and edits that leave the cached image intact. */
  imageVersion?: string;
  /** Remote URL, used until the blob is cached. */
  imageUrl?: string;
  attribution: string;
  favourite?: boolean;
  lastUsedAt?: number;
}

export type BoardType = 'firstThen' | 'schedule' | 'token' | 'choice' | 'week';

export interface WeekDay {
  count: number;
  note?: string;
}

export interface BoardItem {
  symbolId: string | null;
  /** Overrides the symbol's labelUk on this board only. */
  label?: string;
  /** Per-step heading, e.g. "Спочатку" / "Потім". */
  heading?: string;
  /** Per-step colour (CSS colour). */
  color?: string;
  done: boolean;
  /** The teacher's own recording of this card (id in the `recordings` table); never shared. */
  recordingId?: string;
  /** Schedule and week only: the step is off this time, but stays in sight (see plan-change.ts). */
  cancelled?: true;
  /** Added in the stead of the cancelled step right before it. */
  replaces?: true;
}

export type SymbolSize = 'S' | 'M' | 'L' | 'XL';
export type LabelPosition = 'above' | 'below' | 'none';
export type LetterCase = 'upper' | 'lower' | 'asTyped';

/** Physical use of a printout: A4 sheet, strips for a school workbook, or a big whiteboard sheet. */
export type PrintFormat = 'a4' | 'workbook' | 'whiteboard';
/** Whiteboard only: whole board on a sheet, or every card on its own A4 (1 or 2 per sheet). */
export type PrintCardMode = 'board' | 'cards1' | 'cards2';

/** Sheet size of the «Аркуш» print format: A5 for take-home cards, A3 for the classroom wall. */
export type PaperSize = 'a4' | 'a5' | 'a3';

export const PRINT_FORMATS: readonly PrintFormat[] = ['a4', 'workbook', 'whiteboard'];
export const PAPER_SIZES: readonly PaperSize[] = ['a4', 'a5', 'a3'];
export const PRINT_CARD_MODES: readonly PrintCardMode[] = ['board', 'cards1', 'cards2'];

export type ScheduleShowMode = 'all' | 'nowNext' | 'step';
export const SCHEDULE_SHOW_MODES: readonly ScheduleShowMode[] = ['all', 'nowNext', 'step'];

export interface BoardStyle {
  symbolSize: SymbolSize;
  labelPosition: LabelPosition;
  letterCase: LetterCase;
  fontFamily: string;
  boardColor: string;
  highContrast: boolean;
  /**
   * Schedule, week and first-then only, for a pupil who reads: the cards show their words without the
   * pictures, which stay on the board. Absent means pictures too, as in every older app.
   */
  wordsOnly?: boolean;
  /** schedule only */
  orientation?: 'vertical' | 'horizontal';
  /** schedule only */
  showDoneColumn?: boolean;
  /** schedule only: how show mode presents the steps (all at once, «Зараз / Далі», or one by one) */
  showMode?: ScheduleShowMode;
  /** token only: number of token slots (3, 5 or 10) */
  tokenCount?: number;
  /** token only: star, smiley or a symbol id */
  tokenShape?: 'star' | 'smiley' | string;
  /** Last chosen print format for this board; absent means A4. */
  printFormat?: PrintFormat;
  /** Sheet size for the A4-format print (not workbook or whiteboard); absent means A4. */
  paperSize?: PaperSize;
  /**
   * A4-format print only. First-then: cards as large as the sheet allows (absent means yes).
   * Schedule: every step on one sheet, in rows (absent means no).
   */
  fitSheet?: boolean;
  /** workbook only: copies of the strip per sheet; absent means as many as fit. */
  printCopies?: number;
  /** whiteboard only: print the whole board or each card on its own A4. */
  printCardMode?: PrintCardMode;
}

export interface Board {
  id: string;
  type: BoardType;
  title: string;
  /** Header text, e.g. "Я хочу…" on a choice board. */
  header?: string;
  items: BoardItem[];
  /** Week only. Five or seven consecutive runs of items, starting on Monday. */
  days?: WeekDay[];
  /** token board reward */
  reward?: BoardItem;
  style: BoardStyle;
  childProfileId?: string;
  createdAt: number;
  updatedAt: number;
  contentEdit?: ContentEdit;
}

export interface ChildProfile {
  id: string;
  displayName: string;
  favouriteRewardSymbolIds: string[];
  preferredSymbolSize: SymbolSize;
  boardColor: string;
}

export const SKIN_OPTIONS = ['white', 'black', 'assian', 'mulatto', 'aztec'] as const;
export const HAIR_OPTIONS = [
  'blonde',
  'brown',
  'darkBrown',
  'gray',
  'darkGray',
  'red',
  'black',
] as const;

export interface AppSettings {
  id: 'app';
  fontFamily: string;
  letterCase: LetterCase;
  labelPosition: LabelPosition;
  pageMarginMm: number;
  attributionText: string;
  /** ARASAAC skin/hair options for people pictograms. */
  skin?: (typeof SKIN_OPTIONS)[number];
  hair?: (typeof HAIR_OPTIONS)[number];
  /** The teacher's number-shape set (colours, counts, size); see NumberShapeSettingsService. */
  numberShapes?: NumberShapeSettings;
  /** Pointers to the teacher's shelter supports (see ShelterPackService); kept by SettingsService.save. */
  shelterPack?: ShelterPack;
}

export type StoryFontSize = 'M' | 'L' | 'XL';
export const STORY_FONT_SIZES: readonly StoryFontSize[] = ['M', 'L', 'XL'];
export const MIN_STORY_PAGES = 1;
export const MAX_STORY_PAGES = 20;
export const MAX_STORY_PAGE_SYMBOLS = 2;
export const MAX_STORY_PAGE_TEXT_LENGTH = 280;

export interface StoryPage {
  /** 1–2 pictogram or photo ids from the symbol library (empty until picked). */
  symbolIds: string[];
  text: string;
  /** The teacher's own recording of this page (id in the `recordings` table); never shared. */
  recordingId?: string;
}

export interface StoryStyle {
  fontSize: StoryFontSize;
  letterCase: LetterCase;
  fontFamily?: string;
}

export interface Story {
  id: string;
  title: string;
  pages: StoryPage[];
  style: StoryStyle;
  childProfileId?: string;
  /** Read each page aloud when it is turned to. Off unless the teacher turns it on. */
  autoRead?: boolean;
  createdAt: number;
  updatedAt: number;
  contentEdit?: ContentEdit;
}

export const ARASAAC_ATTRIBUTION =
  'Піктограми: Sergio Palao. Походження: ARASAAC (http://www.arasaac.org). ' +
  'Ліцензія: CC (BY-NC-SA). Власник: Уряд Арагону (Іспанія).';

/**
 * The newest schema this app reads. Version 6 added «Тиждень» (`week`) boards; version 7 added
 * teacher recordings on story pages (`pages[].recordingId`); version 8 added `passports`;
 * version 9 added `keyringSets`; version 10 added `kidHome`; version 11 added teacher recordings on
 * board cards (`items[].recordingId`); version 12 added cancelled steps (`items[].cancelled`,
 * `replaces`); version 13 added `worksheets`; version 14 added `kidHomeSets`;
 * version 15 added the worksheet kind «Моя робота» (`work`).
 */
export const BACKUP_SCHEMA_VERSION = 15;

/** The first schema that has worksheets of the kind `work`. An older app calls the file damaged. */
export const BACKUP_WORK_SCHEMA_VERSION = 15;

/** The first schema that has child-screen tiles of single children (`kidHomeSets`). */
export const BACKUP_KID_SETS_SCHEMA_VERSION = 14;

/** The first schema that has worksheets saved under a name (`worksheets`). */
export const BACKUP_WORKSHEET_SCHEMA_VERSION = 13;

/** The first schema that has cancelled steps. An older app would show them as steps to do. */
export const BACKUP_PLAN_CHANGE_SCHEMA_VERSION = 12;

/** The first schema that has teacher recordings on board cards. */
export const BACKUP_BOARD_RECORDING_SCHEMA_VERSION = 11;

/** The first schema that has the child screen's setup (`kidHome`). */
export const BACKUP_KID_HOME_SCHEMA_VERSION = 10;

/** The first schema that has «Паспорт дитини» (`passports`). */
export const BACKUP_PASSPORT_SCHEMA_VERSION = 8;

/** The first schema that has «Картки на брелок» (`keyringSets`). */
export const BACKUP_KEYRING_SCHEMA_VERSION = 9;

/** The first schema that has teacher recordings on story pages. */
export const BACKUP_STORY_RECORDING_SCHEMA_VERSION = 7;

/** The first schema that has «Тиждень» boards. */
export const BACKUP_WEEK_SCHEMA_VERSION = 6;

/**
 * The version written when a backup holds no week boards. Apps from before version 6 reject
 * `type: 'week'` as corrupt, so ordinary backups keep this number to stay restorable on them.
 */
export const BACKUP_BASE_SCHEMA_VERSION = 5;

/**
 * The schema version a file with these boards, stories, passports, keyring sets and child-screen
 * tiles needs. Older apps would import story and board recordings as unreachable clips, and would
 * drop passports, keyring sets, worksheets or the child screen without a word if the number did not make them
 * refuse the file as «newer». So a file only gets version 7 to 15 when it really carries them; every other
 * file keeps its old number and stays restorable on older apps.
 */
export function backupSchemaVersionFor(
  boards: readonly {
    type: string;
    items?: readonly { recordingId?: string; cancelled?: true; replaces?: true }[];
    reward?: { recordingId?: string };
  }[],
  stories: readonly { pages: readonly { recordingId?: string }[] }[] = [],
  passports: readonly unknown[] = [],
  keyringSets: readonly unknown[] = [],
  kidTiles: readonly unknown[] = [],
  worksheets: readonly { kind?: string }[] = [],
  kidSets: readonly unknown[] = [],
): number {
  if (worksheets.some(({ kind }) => kind === 'work')) return BACKUP_WORK_SCHEMA_VERSION;
  if (kidSets.length) return BACKUP_KID_SETS_SCHEMA_VERSION;
  if (worksheets.length) return BACKUP_WORKSHEET_SCHEMA_VERSION;
  if (boards.some(({ items = [] }) => items.some((i) => i.cancelled || i.replaces))) {
    return BACKUP_PLAN_CHANGE_SCHEMA_VERSION;
  }
  if (boards.some(({ items = [], reward }) => [...items, reward].some((i) => i?.recordingId))) {
    return BACKUP_BOARD_RECORDING_SCHEMA_VERSION;
  }
  if (kidTiles.length) return BACKUP_KID_HOME_SCHEMA_VERSION;
  if (keyringSets.length) return BACKUP_KEYRING_SCHEMA_VERSION;
  if (passports.length) return BACKUP_PASSPORT_SCHEMA_VERSION;
  if (stories.some((story) => story.pages.some((page) => page.recordingId))) {
    return BACKUP_STORY_RECORDING_SCHEMA_VERSION;
  }
  return boards.some((board) => board.type === 'week')
    ? BACKUP_WEEK_SCHEMA_VERSION
    : BACKUP_BASE_SCHEMA_VERSION;
}

/** A teacher recording inside a backup: the audio as a base64 data URL. */
export interface BackupRecording {
  id: string;
  mimeType: string;
  durationMs: number;
  createdAt: number;
  /** `data:<mimeType>;base64,...` */
  audioBase64: string;
}

export interface BackupFile {
  app: 'visual-supports-ua';
  schemaVersion: number;
  exportedAt: string;
  symbols: (Omit<SymbolRecord, 'imageBlob'> & { imageBase64?: string })[];
  boards: Board[];
  stories: Story[];
  talkBoards: TalkBoard[];
  scales: Scale[];
  /** «Паспорт дитини» (since schema 8); absent in files without any. */
  passports?: Passport[];
  /** «Картки на брелок» (since schema 9); absent in files without any. */
  keyringSets?: KeyringSet[];
  /** Worksheets saved under a name (since schema 13); absent in files without any. */
  worksheets?: Worksheet[];
  /**
   * The tiles chosen for the child screen (since schema 10); absent when none are chosen. Whether a
   * child session is running, or anything that guards the way out of it, never goes into a file.
   */
  kidHome?: KidHomeConfig;
  /** The tiles of children who have a set of their own (since schema 14); absent without any. */
  kidHomeSets?: KidHomeSet[];
  childProfiles: ChildProfile[];
  settings?: AppSettings;
  /** Teacher voice recordings used by talk cells, scale levels, story pages and board cards (since schema 5). */
  recordings?: BackupRecording[];
  /** False when the exporter left the voice recordings out (they did not fit, or by choice). */
  recordingsIncluded?: boolean;
  /** How many recordings were left out when `recordingsIncluded` is false. */
  recordingsOmitted?: number;
}
