/**
 * Sharing one board, social story, communication board, scale, set of keyring cards or worksheet without a server: a
 * small JSON document (a file) or the same document, compressed and base64url-encoded, in a link. Everything in this module is pure and treats
 * incoming data as untrusted: nothing is copied from the input except validated fields.
 *
 * What travels: the board, plus the symbols it uses. ARASAAC symbols are only an id (the picture
 * address is rebuilt locally from it). Personal photos travel only in a file and only when the
 * sender asks; a link never carries photos.
 */
import {
  HAIR_OPTIONS,
  MAX_STORY_PAGE_SYMBOLS,
  MAX_STORY_PAGES,
  MIN_STORY_PAGES,
  PAPER_SIZES,
  PRINT_CARD_MODES,
  PRINT_FORMATS,
  SCHEDULE_SHOW_MODES,
  SKIN_OPTIONS,
  STORY_FONT_SIZES,
  type Board,
  type BoardItem,
  type BoardStyle,
  type BoardType,
  type ScheduleShowMode,
  type Story,
  type StoryPage,
} from '../models';

import {
  KEYRING_FONTS,
  KEYRING_HOLE_CORNERS,
  KEYRING_SIDES,
  KEYRING_SIZES,
  MAX_KEYRING_CARDS,
  MAX_KEYRING_LABEL_LENGTH,
  MAX_KEYRING_TITLE_LENGTH,
  type KeyringSet,
} from '../keyring';
import {
  isOpaqueHexColor,
  SCALE_LEVEL_COUNTS,
  SCALE_ORIENTATIONS,
  type Scale,
  type ScaleLevel,
} from '../scale';
import { FITZGERALD_GROUPS, grid, GRID_SIZES, type TalkBoard, type TalkCell } from '../talk-board';
import { MAX_WEEK_CARDS, parseDays, usualBoard } from '../week';
import {
  cleanWorksheet,
  mapWorksheetPictures,
  MAX_WORKSHEET_PICTURES,
  TYPES,
  visibleContent,
  type WorksheetContent,
  worksheetSymbolIds,
} from '../worksheet';

export const SHARE_APP = 'visual-supports-ua-board';
export const SHARE_VERSION = 1;
/**
 * Stories use the next version. Copies of the app from before stories could be shared read only
 * version 1, so they say «made by a newer version, refresh the page» instead of «damaged».
 */
export const STORY_SHARE_VERSION = 2;
/** Communication boards, for the same reason: copies that know only stories say «newer». */
export const TALK_SHARE_VERSION = 3;
/** Self-regulation scales, for the same reason. */
export const SCALE_SHARE_VERSION = 4;
/** Sets of keyring cards, for the same reason. */
export const KEYRING_SHARE_VERSION = 5;
/** Saved worksheets, for the same reason. */
export const WORKSHEET_SHARE_VERSION = 6;

/** A link longer than this is unreliable in messengers and e-mail: suggest the file instead. */
export const MAX_LINK_LENGTH = 8000;
/** Largest file text (characters) we try to parse, photos included. */
export const MAX_FILE_CHARS = 12_000_000;
/** Largest `b` parameter (characters) we try to decode. */
export const MAX_LINK_PARAM_CHARS = 100_000;
/** Largest decompressed link payload, whatever the compressed size (decompression bomb guard). */
export const MAX_INFLATED_BYTES = 1_000_000;

const MAX_TEXT = 200;
const MAX_KEYWORDS = 20;
const MAX_KEYWORD = MAX_TEXT;
const MAX_SYMBOLS = 24;
const MAX_IMAGE_CHARS = 1_500_000;
const MAX_FONT = 100;
/** The editor stops at 280; a restored backup may hold a little more. */
const MAX_STORY_TEXT = 1000;
const MAX_STORY_SYMBOLS = MAX_STORY_PAGES * MAX_STORY_PAGE_SYMBOLS;

/** Item count limits per board type; the same ones the editor enforces. */
export const BOARD_ITEM_LIMITS: Record<BoardType, readonly [min: number, max: number]> = {
  firstThen: [2, 3],
  schedule: [3, 10],
  week: [0, MAX_WEEK_CARDS],
  choice: [2, 4],
  token: [3, 10],
};
const BOARD_TYPES = Object.keys(BOARD_ITEM_LIMITS) as BoardType[];
const TOKEN_COUNTS = [3, 5, 10];

export type ShareErrorCode =
  /** Not a file or link of this app. */
  | 'format'
  /** Made by a newer version of the app. */
  | 'version'
  /** A board type this version does not know. */
  | 'type'
  | 'too-large'
  /** The sender's text is longer than a receiver accepts. */
  | 'text-too-long'
  | 'corrupt'
  /** The browser cannot read this link (no decompression support). */
  | 'unsupported'
  /** A photo in the file could not be decoded. */
  | 'image';

const messages: Record<ShareErrorCode, string> = {
  format: 'Це не файл і не посилання з «Візуальних підтримок».',
  version: 'Це створено новішою версією застосунку. Оновіть сторінку й спробуйте ще раз.',
  type: 'Цей тип дошки ще не підтримується у вашій версії застосунку.',
  'too-large': 'Файл або посилання завелике. Попросіть надіслати ще раз.',
  'text-too-long': 'Задовгий текст. Скоротіть його й спробуйте ще раз.',
  corrupt: 'Дані пошкоджені або неповні. Попросіть надіслати ще раз.',
  unsupported: 'Цей браузер не вміє відкривати такі посилання. Попросіть надіслати файл.',
  image: 'Одне з фото пошкоджене, тому зберегти не вдалося. Попросіть надіслати файл ще раз.',
};

export class ShareError extends Error {
  constructor(readonly code: ShareErrorCode) {
    super(messages[code]);
    this.name = 'ShareError';
  }
}

export interface SharedSymbol {
  /** Local id as used by items: `arasaac:2248`, `arasaac:2248:black:red` or `photo:<id>`. */
  id: string;
  source: 'arasaac' | 'photo';
  sourceId: string;
  labelUk: string;
  keywords: string[];
  /** Photos only, and only in a file: `data:image/jpeg;base64,…`. */
  imageBase64?: string;
}

export type SharedBoardItem = Omit<BoardItem, 'recordingId' | 'cancelled' | 'replaces'>;
/** A board without anything personal or local: no id, dates, child profile or voice recordings. */
export type SharedBoard = Omit<
  Board,
  'id' | 'createdAt' | 'updatedAt' | 'contentEdit' | 'childProfileId' | 'items' | 'reward'
> & { items: SharedBoardItem[]; reward?: SharedBoardItem };

export interface SharePayload {
  app: typeof SHARE_APP;
  version: number;
  board: SharedBoard;
  symbols: SharedSymbol[];
}

/** A story without anything personal or local: no id, dates, child profile or voice recordings. */
export interface SharedStory {
  title: string;
  pages: Omit<StoryPage, 'recordingId'>[];
  style: Story['style'];
  autoRead?: true;
}

export interface StorySharePayload {
  app: typeof SHARE_APP;
  version: typeof STORY_SHARE_VERSION;
  story: SharedStory;
  symbols: SharedSymbol[];
}

/**
 * A communication board without ids, dates or voice recordings, and without the cells its size
 * hides: the sender cannot see those, so they must not travel unnoticed. A cell without a picture
 * keeps its word.
 */
export interface SharedTalkBoard {
  title: string;
  size: TalkBoard['size'];
  cells: (SharedTalkCell | null)[];
  sound: boolean;
  sentence: boolean;
}
export interface SharedTalkCell {
  symbolId: string | null;
  label: string;
  group?: TalkCell['group'];
}

export interface TalkSharePayload {
  app: typeof SHARE_APP;
  version: typeof TALK_SHARE_VERSION;
  talkBoard: SharedTalkBoard;
  symbols: SharedSymbol[];
}

/** A scale without ids, dates or voice recordings. A level without a picture keeps its words. */
export type SharedScale = Omit<
  Scale,
  'id' | 'createdAt' | 'updatedAt' | 'contentEdit' | 'levels'
> & {
  levels: Omit<ScaleLevel, 'recordingId'>[];
};

export interface ScaleSharePayload {
  app: typeof SHARE_APP;
  version: typeof SCALE_SHARE_VERSION;
  scale: SharedScale;
  symbols: SharedSymbol[];
}

/** A set of keyring cards without ids and dates. A card without a picture keeps its word. */
export type SharedKeyring = Omit<
  KeyringSet,
  'id' | 'createdAt' | 'updatedAt' | 'contentEdit' | 'cards'
> & {
  cards: { symbolId: string | null; label: string }[];
};

export interface KeyringSharePayload {
  app: typeof SHARE_APP;
  version: typeof KEYRING_SHARE_VERSION;
  keyring: SharedKeyring;
  symbols: SharedSymbol[];
}

/**
 * A worksheet without ids and dates. Its pictures are dictionary words (`word:…`), which need
 * nothing more, or ids of `symbols`.
 */
export interface WorksheetSharePayload {
  app: typeof SHARE_APP;
  version: typeof WORKSHEET_SHARE_VERSION;
  worksheet: WorksheetContent;
  symbols: SharedSymbol[];
}

/** What a file or a link can bring. */
export type ReceivedShare =
  | SharePayload
  | StorySharePayload
  | TalkSharePayload
  | ScaleSharePayload
  | KeyringSharePayload
  | WorksheetSharePayload;

export const isWorksheetShare = (payload: ReceivedShare): payload is WorksheetSharePayload =>
  'worksheet' in payload;

export const isKeyringShare = (payload: ReceivedShare): payload is KeyringSharePayload =>
  'keyring' in payload;

export const isScaleShare = (payload: ReceivedShare): payload is ScaleSharePayload =>
  'scale' in payload;

export const isTalkShare = (payload: ReceivedShare): payload is TalkSharePayload =>
  'talkBoard' in payload;

export const isStoryShare = (payload: ReceivedShare): payload is StorySharePayload =>
  'story' in payload;

// --- Building -----------------------------------------------------------------------------

export interface BuildOptions {
  /** Keep personal photos (file only). Otherwise photo cards become empty slots. */
  includePhotos: boolean;
  /** Drop what is only convenient (keywords) to keep a link short. */
  compact?: boolean;
}

export interface BuiltShare {
  payload: SharePayload;
  /** Cards emptied because their picture was a photo that is not shared. */
  photoSlots: number;
}

export const isPhotoId = (id: string): boolean => id.startsWith('photo:');

/**
 * Prepares a board for sharing. `symbols` is everything the sender has for the ids on the board
 * (photos with `imageBase64` when the sender wants them in the file). Changes of plan do not travel,
 * like ticks: the receiver gets the usual plan, in a format every version of the app reads.
 */
export function buildSharePayload(
  original: Board,
  symbols: readonly SharedSymbol[],
  { includePhotos, compact = false }: BuildOptions,
): BuiltShare {
  const board = usualBoard(original);
  const known = new Map(symbols.map((symbol) => [symbol.id, symbol]));
  const used = new Map<string, SharedSymbol>();
  let photoSlots = 0;

  const share = (item: BoardItem): SharedBoardItem => {
    const out: SharedBoardItem = { symbolId: null, done: false };
    if (item.heading !== undefined) out.heading = item.heading;
    if (item.color !== undefined) out.color = item.color;
    const symbol = item.symbolId ? known.get(item.symbolId) : undefined;
    if (!item.symbolId || !symbol) {
      // A missing picture stays a labelled empty slot.
      if (item.label !== undefined) out.label = item.label;
      return out;
    }
    if (symbol.source === 'photo' && !(includePhotos && symbol.imageBase64)) {
      photoSlots++;
      out.label = item.label?.trim() ? item.label : symbol.labelUk;
      return out;
    }
    out.symbolId = symbol.id;
    if (item.label !== undefined) out.label = item.label;
    used.set(symbol.id, symbol);
    return out;
  };

  const style: BoardStyle = { ...board.style };
  const shape = style.tokenShape;
  if (shape && shape !== 'star' && shape !== 'smiley') {
    const symbol = known.get(shape);
    if (symbol && (symbol.source !== 'photo' || (includePhotos && symbol.imageBase64))) {
      used.set(symbol.id, symbol);
    } else {
      style.tokenShape = 'star';
    }
  }

  const shared: SharedBoard = {
    type: board.type,
    title: board.title,
    items: board.items.map(share),
    style,
  };
  if (board.type === 'week') shared.days = parseDays(board.days, board.items.length) ?? fail();
  if (board.header !== undefined) shared.header = board.header;
  if (board.reward) shared.reward = share(board.reward);

  return {
    payload: {
      app: SHARE_APP,
      version: SHARE_VERSION,
      board: shared,
      symbols: sharedSymbols(used.values(), compact),
    },
    photoSlots,
  };
}

function sharedSymbols(used: Iterable<SharedSymbol>, compact: boolean): SharedSymbol[] {
  return [...used].map((symbol) => {
    const entry: SharedSymbol = {
      id: symbol.id,
      source: symbol.source,
      sourceId: symbol.sourceId,
      labelUk: symbol.labelUk,
      keywords: compact ? [] : symbol.keywords,
    };
    if (symbol.source === 'photo' && symbol.imageBase64) entry.imageBase64 = symbol.imageBase64;
    return entry;
  });
}

/**
 * Prepares a social story for sharing, like {@link buildSharePayload} does a board. A photo that
 * is not shared, or a picture the sender no longer has, leaves its page with the text alone.
 */
export function buildStorySharePayload(
  story: Story,
  symbols: readonly SharedSymbol[],
  { includePhotos, compact = false }: BuildOptions,
): { payload: StorySharePayload; photoSlots: number } {
  // The receiver would refuse such a text; say so now, to the person who can shorten it.
  if (story.title.length > MAX_TEXT || story.pages.some((p) => p.text.length > MAX_STORY_TEXT)) {
    fail('text-too-long');
  }
  const known = new Map(symbols.map((symbol) => [symbol.id, symbol]));
  const used = new Map<string, SharedSymbol>();
  let photoSlots = 0;
  const pages = story.pages.map((page) => {
    const symbolIds: string[] = [];
    for (const id of page.symbolIds) {
      const symbol = known.get(id);
      if (!symbol) continue;
      if (symbol.source === 'photo' && !(includePhotos && symbol.imageBase64)) {
        photoSlots++;
        continue;
      }
      symbolIds.push(id);
      used.set(id, symbol);
    }
    return { symbolIds, text: page.text };
  });
  return {
    payload: {
      app: SHARE_APP,
      version: STORY_SHARE_VERSION,
      story: {
        title: story.title,
        pages,
        style: { ...story.style },
        ...(story.autoRead ? { autoRead: true as const } : {}),
      },
      symbols: sharedSymbols(used.values(), compact),
    },
    photoSlots,
  };
}

/** Prepares a communication board for sharing, like {@link buildSharePayload} does a board. */
export function buildTalkSharePayload(
  board: TalkBoard,
  symbols: readonly SharedSymbol[],
  { includePhotos, compact = false }: BuildOptions,
): { payload: TalkSharePayload; photoSlots: number } {
  const visible = board.cells.slice(0, grid(board.size).count);
  // The receiver would refuse such a text; say so now, to the person who can shorten it.
  if ([board.title, ...visible.map((cell) => cell?.label ?? '')].some((t) => t.length > MAX_TEXT)) {
    fail('text-too-long');
  }
  const known = new Map(symbols.map((symbol) => [symbol.id, symbol]));
  const used = new Map<string, SharedSymbol>();
  let photoSlots = 0;
  const cells = visible.map((cell): SharedTalkCell | null => {
    if (!cell) return null;
    const out: SharedTalkCell = { symbolId: null, label: cell.label };
    if (cell.group) out.group = cell.group;
    const symbol = known.get(cell.symbolId);
    if (symbol?.source === 'photo' && !(includePhotos && symbol.imageBase64)) {
      photoSlots++;
    } else if (symbol) {
      out.symbolId = symbol.id;
      used.set(symbol.id, symbol);
    }
    return out;
  });
  const { title, size, sound, sentence } = board;
  return {
    payload: {
      app: SHARE_APP,
      version: TALK_SHARE_VERSION,
      talkBoard: { title, size, cells, sound, sentence },
      symbols: sharedSymbols(used.values(), compact),
    },
    photoSlots,
  };
}

/** Prepares a scale for sharing, like {@link buildSharePayload} does a board. */
export function buildScaleSharePayload(
  scale: Scale,
  symbols: readonly SharedSymbol[],
  { includePhotos, compact = false }: BuildOptions,
): { payload: ScaleSharePayload; photoSlots: number } {
  // The receiver would refuse such a text; say so now, to the person who can shorten it.
  const texts = scale.levels.flatMap((l) => [l.label, l.description ?? '', l.strategy ?? '']);
  if ([scale.title, ...texts].some((t) => t.length > MAX_TEXT)) fail('text-too-long');
  const known = new Map(symbols.map((symbol) => [symbol.id, symbol]));
  const used = new Map<string, SharedSymbol>();
  let photoSlots = 0;
  const levels = scale.levels.map((level) => {
    const out: SharedScale['levels'][number] = {
      number: level.number,
      color: level.color,
      label: level.label,
      symbolId: null,
    };
    if (level.description) out.description = level.description;
    if (level.strategy) out.strategy = level.strategy;
    const symbol = level.symbolId ? known.get(level.symbolId) : undefined;
    if (symbol?.source === 'photo' && !(includePhotos && symbol.imageBase64)) {
      photoSlots++;
    } else if (symbol) {
      out.symbolId = symbol.id;
      used.set(symbol.id, symbol);
    }
    return out;
  });
  const { title, levelCount, orientation, sound } = scale;
  return {
    payload: {
      app: SHARE_APP,
      version: SCALE_SHARE_VERSION,
      scale: { title, levelCount, levels, orientation, sound },
      symbols: sharedSymbols(used.values(), compact),
    },
    photoSlots,
  };
}

/** Prepares a set of keyring cards for sharing, like {@link buildSharePayload} does a board. */
export function buildKeyringSharePayload(
  set: KeyringSet,
  symbols: readonly SharedSymbol[],
  { includePhotos, compact = false }: BuildOptions,
): { payload: KeyringSharePayload; photoSlots: number } {
  const known = new Map(symbols.map((symbol) => [symbol.id, symbol]));
  const used = new Map<string, SharedSymbol>();
  let photoSlots = 0;
  const cards = set.cards.map(({ symbolId, label }) => {
    const symbol = symbolId ? known.get(symbolId) : undefined;
    if (!symbol) return { symbolId: null, label };
    if (symbol.source === 'photo' && !(includePhotos && symbol.imageBase64)) {
      photoSlots++;
      return { symbolId: null, label };
    }
    used.set(symbol.id, symbol);
    return { symbolId: symbol.id, label };
  });
  const { title, size, labelPosition, letterCase, fontFamily, holeCorner, rounded, sides } = set;
  return {
    payload: {
      app: SHARE_APP,
      version: KEYRING_SHARE_VERSION,
      keyring: {
        title,
        cards,
        size,
        labelPosition,
        letterCase,
        fontFamily,
        holeCorner,
        rounded,
        sides,
      },
      symbols: sharedSymbols(used.values(), compact),
    },
    photoSlots,
  };
}

/**
 * Prepares a worksheet for sharing, like {@link buildSharePayload} does a board. A picture that does
 * not travel leaves the worksheet, and a step of a sequence goes with it: a step is its picture.
 */
export function buildWorksheetSharePayload(
  sheet: WorksheetContent,
  symbols: readonly SharedSymbol[],
  { includePhotos, compact = false }: BuildOptions,
): { payload: WorksheetSharePayload; photoSlots: number } {
  const known = new Map(symbols.map((symbol) => [symbol.id, symbol]));
  const used = new Map<string, SharedSymbol>();
  let photoSlots = 0;
  const worksheet = mapWorksheetPictures(visibleContent(sheet), (key) => {
    if (key.startsWith('word:')) return key;
    const symbol = known.get(key);
    if (!symbol) return null;
    if (symbol.source === 'photo' && !(includePhotos && symbol.imageBase64)) {
      photoSlots++;
      return null;
    }
    used.set(symbol.id, symbol);
    return key;
  });
  return {
    payload: {
      app: SHARE_APP,
      version: WORKSHEET_SHARE_VERSION,
      worksheet,
      symbols: sharedSymbols(used.values(), compact),
    },
    photoSlots,
  };
}

// --- Validation ---------------------------------------------------------------------------

function fail(code: ShareErrorCode = 'corrupt'): never {
  throw new ShareError(code);
}

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail();
  return value as Obj;
}

function text(value: unknown, max = MAX_TEXT): string {
  if (typeof value !== 'string' || value.length > max) fail();
  return value;
}

function optText(value: unknown, max = MAX_TEXT): string | undefined {
  return value === undefined ? undefined : text(value, max);
}

function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') fail();
  return value;
}

function oneOf<T extends string | number>(value: unknown, options: readonly T[]): T {
  if (!options.includes(value as T)) fail();
  return value as T;
}

function optOneOf<T extends string | number>(value: unknown, options: readonly T[]) {
  return value === undefined ? undefined : oneOf(value, options);
}

function color(value: unknown): string {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{3,8}$/.test(value)) fail();
  return value;
}

function list(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) fail();
  return value;
}

const ARASAAC_ID = /^arasaac:([1-9]\d{0,6})(?::([a-zA-Z]{1,12}):([a-zA-Z]{1,12}))?$/;
const PHOTO_ID = /^photo:[A-Za-z0-9-]{1,64}$/;
const IMAGE_PREFIX = /^data:image\/(?:jpeg|png|webp);base64,/;
const BASE64_BODY = /^[A-Za-z0-9+/]+={0,2}$/;

/** A supported image data URL whose payload is strict, non-empty base64 (whole quadruples). */
export function isImageDataUrl(value: string): boolean {
  const prefix = IMAGE_PREFIX.exec(value);
  if (!prefix) return false;
  const body = value.slice(prefix[0].length);
  return body.length > 0 && body.length % 4 === 0 && BASE64_BODY.test(body);
}

/** Parsed ARASAAC symbol id, or undefined when it is not a canonical one. */
export function parseArasaacId(
  id: string,
): { arasaacId: number; skin?: string; hair?: string } | undefined {
  const match = ARASAAC_ID.exec(id);
  if (!match) return undefined;
  const [, number, skin, hair] = match;
  const arasaacId = Number(number);
  if (!arasaacId) return undefined;
  if (skin === undefined || hair === undefined) {
    return skin === undefined && hair === undefined ? { arasaacId } : undefined;
  }
  if (!(skin === 'default' || (SKIN_OPTIONS as readonly string[]).includes(skin))) return undefined;
  if (!(hair === 'default' || (HAIR_OPTIONS as readonly string[]).includes(hair))) return undefined;
  // A variant id always names at least one real option (see pictogramId).
  if (skin === 'default' && hair === 'default') return undefined;
  return {
    arasaacId,
    ...(skin !== 'default' ? { skin } : {}),
    ...(hair !== 'default' ? { hair } : {}),
  };
}

function symbol(value: unknown, allowPhotos: boolean): SharedSymbol {
  const raw = obj(value);
  const id = text(raw['id'], 80);
  const source = oneOf(raw['source'], ['arasaac', 'photo'] as const);
  const sourceId = text(raw['sourceId'], 20);
  if (source === 'arasaac') {
    const parsed = parseArasaacId(id);
    if (!parsed || sourceId !== String(parsed.arasaacId)) fail();
  } else if (!allowPhotos || !PHOTO_ID.test(id) || sourceId !== '') {
    // Links never carry photos (allowPhotos is false for them).
    fail();
  }
  const labelUk = text(raw['labelUk']);
  if (!labelUk.trim()) fail();
  const keywords = list(raw['keywords'] ?? [], MAX_KEYWORDS).map((word) => text(word, MAX_KEYWORD));
  const out: SharedSymbol = { id, source, sourceId, labelUk, keywords };
  if (raw['imageBase64'] !== undefined) {
    const image = text(raw['imageBase64'], MAX_IMAGE_CHARS);
    if (source !== 'photo' || !isImageDataUrl(image)) fail();
    out.imageBase64 = image;
  }
  if (source === 'photo' && !out.imageBase64) {
    // A photo without its picture is of no use to the receiver.
    fail();
  }
  return out;
}

function item(value: unknown, symbolIds: ReadonlySet<string>): SharedBoardItem {
  const raw = obj(value);
  const symbolId = raw['symbolId'];
  if (symbolId !== null && (typeof symbolId !== 'string' || !symbolIds.has(symbolId))) fail();
  const out: SharedBoardItem = { symbolId: symbolId as string | null, done: false };
  const label = optText(raw['label']);
  const heading = optText(raw['heading']);
  if (label !== undefined) out.label = label;
  if (heading !== undefined) out.heading = heading;
  if (raw['color'] !== undefined) out.color = color(raw['color']);
  return out;
}

function positiveInt(value: unknown, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) fail();
  return value;
}

function style(value: unknown, symbolIds: ReadonlySet<string>): BoardStyle {
  const raw = obj(value);
  const font = text(raw['fontFamily'], MAX_FONT);
  const out: BoardStyle = {
    symbolSize: oneOf(raw['symbolSize'], ['S', 'M', 'L', 'XL'] as const),
    labelPosition: oneOf(raw['labelPosition'], ['above', 'below', 'none'] as const),
    letterCase: oneOf(raw['letterCase'], ['upper', 'lower', 'asTyped'] as const),
    // Same two fonts the editor offers; legacy stacks collapse to a bare name.
    fontFamily: /andika/i.test(font) ? 'Andika' : 'Nunito',
    boardColor: color(raw['boardColor']),
    highContrast: bool(raw['highContrast']),
  };
  const orientation = optOneOf(raw['orientation'], ['vertical', 'horizontal'] as const);
  if (orientation) out.orientation = orientation;
  if (raw['showDoneColumn'] !== undefined) out.showDoneColumn = bool(raw['showDoneColumn']);
  // An older app drops this one and shows the pictures too.
  if (raw['wordsOnly'] !== undefined && bool(raw['wordsOnly'])) out.wordsOnly = true;
  // Forward compatible: a mode this version does not know shows as the default instead of
  // making the whole share look corrupt.
  const showMode = raw['showMode'];
  if (typeof showMode === 'string' && SCHEDULE_SHOW_MODES.includes(showMode as ScheduleShowMode)) {
    out.showMode = showMode as ScheduleShowMode;
  }
  const tokenCount = optOneOf(raw['tokenCount'], TOKEN_COUNTS);
  if (tokenCount) out.tokenCount = tokenCount;
  if (raw['tokenShape'] !== undefined) {
    const shape = text(raw['tokenShape'], 80);
    if (shape !== 'star' && shape !== 'smiley' && !symbolIds.has(shape)) fail();
    out.tokenShape = shape;
  }
  const printFormat = optOneOf(raw['printFormat'], PRINT_FORMATS);
  if (printFormat) out.printFormat = printFormat;
  const paperSize = optOneOf(raw['paperSize'], PAPER_SIZES);
  if (paperSize) out.paperSize = paperSize;
  if (raw['fitSheet'] !== undefined) out.fitSheet = bool(raw['fitSheet']);
  const cardMode = optOneOf(raw['printCardMode'], PRINT_CARD_MODES);
  if (cardMode) out.printCardMode = cardMode;
  if (raw['printCopies'] !== undefined) out.printCopies = positiveInt(raw['printCopies'], 50);
  return out;
}

export interface ValidateOptions {
  /** Photo symbols are accepted (files). Links must pass false: they never carry photos. */
  allowPhotos?: boolean;
}

/** Strictly validates untrusted data and returns a clean copy; throws {@link ShareError}. */
export function validateSharePayload(
  input: unknown,
  { allowPhotos = true }: ValidateOptions = {},
): SharePayload {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) fail('format');
  const raw = input as Obj;
  if (raw['app'] !== SHARE_APP) fail('format');
  const version = raw['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) fail();
  if (version > SHARE_VERSION) fail('version');

  const boardRaw = obj(raw['board']);
  const type = boardRaw['type'];
  if (typeof type !== 'string' || !BOARD_TYPES.includes(type as BoardType)) fail('type');
  const boardType = type as BoardType;

  const symbols = list(raw['symbols'], boardType === 'week' ? MAX_WEEK_CARDS : MAX_SYMBOLS).map(
    (entry) => symbol(entry, allowPhotos),
  );
  const symbolIds = new Set(symbols.map((entry) => entry.id));
  if (symbolIds.size !== symbols.length) fail();

  const [min, max] = BOARD_ITEM_LIMITS[boardType];
  const items = list(boardRaw['items'], max).map((entry) => item(entry, symbolIds));
  if (items.length < min) fail();
  const boardStyle = style(boardRaw['style'], symbolIds);
  if (boardType === 'token') {
    if (boardStyle.tokenCount !== items.length) fail();
  } else {
    delete boardStyle.tokenCount;
    delete boardStyle.tokenShape;
  }
  if (boardType !== 'schedule') {
    delete boardStyle.orientation;
    delete boardStyle.showDoneColumn;
    delete boardStyle.showMode;
    if (boardType !== 'firstThen' && boardType !== 'week') delete boardStyle.wordsOnly;
  }

  const title = text(boardRaw['title']);
  if (!title.trim()) fail();
  const board: SharedBoard = { type: boardType, title, items, style: boardStyle };
  if (boardType === 'week') board.days = parseDays(boardRaw['days'], items.length) ?? fail();
  const header = optText(boardRaw['header']);
  // The editor offers a header on every type but first-then.
  if (header !== undefined && boardType !== 'firstThen') board.header = header;
  if (boardType === 'token' && boardRaw['reward'] !== undefined) {
    board.reward = item(boardRaw['reward'], symbolIds);
  }
  // Pictures the board does not use are never imported.
  const usedIds = new Set<string>();
  for (const entry of [...items, board.reward]) if (entry?.symbolId) usedIds.add(entry.symbolId);
  if (boardStyle.tokenShape) usedIds.add(boardStyle.tokenShape);
  return {
    app: SHARE_APP,
    version: SHARE_VERSION,
    board,
    symbols: symbols.filter((entry) => usedIds.has(entry.id)),
  };
}

function validateStoryShare(raw: Obj, allowPhotos: boolean): StorySharePayload {
  const storyRaw = obj(raw['story']);
  const symbols = list(raw['symbols'], MAX_STORY_SYMBOLS).map((entry) =>
    symbol(entry, allowPhotos),
  );
  const symbolIds = new Set(symbols.map((entry) => entry.id));
  if (symbolIds.size !== symbols.length) fail();
  const title = text(storyRaw['title']);
  if (!title.trim()) fail();
  const usedIds = new Set<string>();
  const pages = list(storyRaw['pages'], MAX_STORY_PAGES).map((entry) => {
    const page = obj(entry);
    const ids = list(page['symbolIds'], MAX_STORY_PAGE_SYMBOLS).map((id) => {
      if (typeof id !== 'string' || !symbolIds.has(id)) fail();
      usedIds.add(id);
      return id;
    });
    return { symbolIds: ids, text: text(page['text'], MAX_STORY_TEXT) };
  });
  if (pages.length < MIN_STORY_PAGES) fail();
  const autoRead = storyRaw['autoRead'] !== undefined && bool(storyRaw['autoRead']);
  const styleRaw = obj(storyRaw['style']);
  const font = optText(styleRaw['fontFamily'], MAX_FONT);
  const storyStyle: Story['style'] = {
    fontSize: oneOf(styleRaw['fontSize'], STORY_FONT_SIZES),
    letterCase: oneOf(styleRaw['letterCase'], ['upper', 'lower', 'asTyped'] as const),
  };
  if (font !== undefined) storyStyle.fontFamily = /andika/i.test(font) ? 'Andika' : 'Nunito';
  return {
    app: SHARE_APP,
    version: STORY_SHARE_VERSION,
    story: { title, pages, style: storyStyle, ...(autoRead ? { autoRead } : {}) },
    symbols: symbols.filter((entry) => usedIds.has(entry.id)),
  };
}

function validateTalkShare(raw: Obj, allowPhotos: boolean): TalkSharePayload {
  const boardRaw = obj(raw['talkBoard']);
  const size = oneOf(boardRaw['size'], GRID_SIZES);
  const { count } = grid(size);
  const symbols = list(raw['symbols'], count).map((entry) => symbol(entry, allowPhotos));
  const symbolIds = new Set(symbols.map((entry) => entry.id));
  if (symbolIds.size !== symbols.length) fail();
  const title = text(boardRaw['title']);
  if (!title.trim()) fail();
  const usedIds = new Set<string>();
  const cells = list(boardRaw['cells'], count).map((entry): SharedTalkCell | null => {
    if (entry === null) return null;
    const cell = obj(entry);
    const id = cell['symbolId'];
    if (id !== null && (typeof id !== 'string' || !symbolIds.has(id))) fail();
    const label = text(cell['label']);
    if (!label.trim()) fail();
    const out: SharedTalkCell = { symbolId: id as string | null, label };
    if (out.symbolId) usedIds.add(out.symbolId);
    const group = optOneOf(cell['group'], FITZGERALD_GROUPS);
    if (group) out.group = group;
    return out;
  });
  if (cells.length !== count) fail();
  return {
    app: SHARE_APP,
    version: TALK_SHARE_VERSION,
    talkBoard: {
      title,
      size,
      cells,
      sound: bool(boardRaw['sound']),
      sentence: bool(boardRaw['sentence']),
    },
    symbols: symbols.filter((entry) => usedIds.has(entry.id)),
  };
}

function validateScaleShare(raw: Obj, allowPhotos: boolean): ScaleSharePayload {
  const scaleRaw = obj(raw['scale']);
  const levelCount = oneOf(scaleRaw['levelCount'], SCALE_LEVEL_COUNTS);
  const symbols = list(raw['symbols'], levelCount).map((entry) => symbol(entry, allowPhotos));
  const symbolIds = new Set(symbols.map((entry) => entry.id));
  if (symbolIds.size !== symbols.length) fail();
  const title = text(scaleRaw['title']);
  if (!title.trim()) fail();
  const usedIds = new Set<string>();
  const levels = list(scaleRaw['levels'], levelCount).map((entry, index) => {
    const level = obj(entry);
    if (level['number'] !== index + 1) fail();
    const id = level['symbolId'];
    if (id !== null && (typeof id !== 'string' || !symbolIds.has(id))) fail();
    const levelColor = level['color'];
    if (!isOpaqueHexColor(levelColor)) fail();
    const label = text(level['label']);
    if (!label.trim()) fail();
    const out: SharedScale['levels'][number] = {
      number: index + 1,
      color: levelColor.trim(),
      label,
      symbolId: id as string | null,
    };
    if (out.symbolId) usedIds.add(out.symbolId);
    const description = optText(level['description']);
    if (description) out.description = description;
    const strategy = optText(level['strategy']);
    if (strategy) out.strategy = strategy;
    return out;
  });
  if (levels.length !== levelCount) fail();
  return {
    app: SHARE_APP,
    version: SCALE_SHARE_VERSION,
    scale: {
      title,
      levelCount,
      levels,
      orientation: oneOf(scaleRaw['orientation'], SCALE_ORIENTATIONS),
      sound: bool(scaleRaw['sound']),
    },
    symbols: symbols.filter((entry) => usedIds.has(entry.id)),
  };
}

function validateKeyringShare(raw: Obj, allowPhotos: boolean): KeyringSharePayload {
  const setRaw = obj(raw['keyring']);
  const symbols = list(raw['symbols'], MAX_KEYRING_CARDS).map((entry) =>
    symbol(entry, allowPhotos),
  );
  const symbolIds = new Set(symbols.map((entry) => entry.id));
  if (symbolIds.size !== symbols.length) fail();
  const title = text(setRaw['title'], MAX_KEYRING_TITLE_LENGTH);
  if (!title.trim()) fail();
  const usedIds = new Set<string>();
  const cards = list(setRaw['cards'], MAX_KEYRING_CARDS).map((entry) => {
    const card = obj(entry);
    const id = card['symbolId'];
    if (id !== null && (typeof id !== 'string' || !symbolIds.has(id))) fail();
    const label = text(card['label'], MAX_KEYRING_LABEL_LENGTH);
    if (!label.trim()) fail();
    if (id) usedIds.add(id as string);
    return { symbolId: id as string | null, label };
  });
  return {
    app: SHARE_APP,
    version: KEYRING_SHARE_VERSION,
    keyring: {
      title,
      cards,
      size: oneOf(setRaw['size'], KEYRING_SIZES),
      labelPosition: oneOf(setRaw['labelPosition'], ['above', 'below', 'none'] as const),
      letterCase: oneOf(setRaw['letterCase'], ['upper', 'lower', 'asTyped'] as const),
      fontFamily: oneOf(setRaw['fontFamily'], KEYRING_FONTS),
      holeCorner: oneOf(setRaw['holeCorner'], KEYRING_HOLE_CORNERS),
      rounded: bool(setRaw['rounded']),
      sides: oneOf(setRaw['sides'], KEYRING_SIDES),
    },
    symbols: symbols.filter((entry) => usedIds.has(entry.id)),
  };
}

function validateWorksheetShare(raw: Obj, allowPhotos: boolean): WorksheetSharePayload {
  const sheetRaw = obj(raw['worksheet']);
  // A kind added later: only a newer app can have made it.
  if (!TYPES.some(({ id }) => id === text(sheetRaw['kind']))) fail('version');
  // The list of pictures and up to six more, for the columns or the steps.
  const symbols = list(raw['symbols'], MAX_WORKSHEET_PICTURES + 6).map((entry) =>
    symbol(entry, allowPhotos),
  );
  const symbolIds = new Set(symbols.map((entry) => entry.id));
  if (symbolIds.size !== symbols.length) fail();
  list(sheetRaw['pictures'], MAX_WORKSHEET_PICTURES).forEach((key) => text(key));
  const clean = cleanWorksheet({
    title: text(sheetRaw['title']),
    kind: sheetRaw['kind'],
    pictures: sheetRaw['pictures'],
    settings: sheetRaw['settings'],
    id: 'shared',
    createdAt: 0,
    updatedAt: 0,
  });
  if (!clean) fail();
  // What the page would hide, the preview cannot show: it is not taken.
  const worksheet = visibleContent(clean);
  const usedIds = new Set(worksheetSymbolIds(worksheet));
  if ([...usedIds].some((id) => !symbolIds.has(id))) fail();
  return {
    app: SHARE_APP,
    version: WORKSHEET_SHARE_VERSION,
    worksheet,
    symbols: symbols.filter((entry) => usedIds.has(entry.id)),
  };
}

/** Anything that can be shared, strictly validated; throws {@link ShareError}. */
export function validateReceivedShare(
  input: unknown,
  { allowPhotos = true }: ValidateOptions = {},
): ReceivedShare {
  if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
    const raw = input as Obj;
    if (raw['app'] === SHARE_APP) {
      if (raw['version'] === STORY_SHARE_VERSION) return validateStoryShare(raw, allowPhotos);
      if (raw['version'] === TALK_SHARE_VERSION) return validateTalkShare(raw, allowPhotos);
      if (raw['version'] === SCALE_SHARE_VERSION) return validateScaleShare(raw, allowPhotos);
      if (raw['version'] === KEYRING_SHARE_VERSION) return validateKeyringShare(raw, allowPhotos);
      if (raw['version'] === WORKSHEET_SHARE_VERSION) {
        return validateWorksheetShare(raw, allowPhotos);
      }
    }
  }
  return validateSharePayload(input, { allowPhotos });
}

// --- File ---------------------------------------------------------------------------------

export function encodeShareFile(payload: ReceivedShare): string {
  return JSON.stringify(payload);
}

/** Parses the text of a shared file; throws {@link ShareError}. */
export function decodeShareFile(content: string): ReceivedShare {
  if (content.length > MAX_FILE_CHARS) fail('too-large');
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return fail('format');
  }
  return validateReceivedShare(parsed);
}

// --- Link ---------------------------------------------------------------------------------

/** `z`: raw deflate (preferred). `r`: plain UTF-8 JSON, for browsers without CompressionStream. */
type LinkMode = 'z' | 'r';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(value) || value.length % 4 === 1) fail();
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function streamOf(bytes: Uint8Array): ReadableStream<BufferSource> {
  return new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(bytes as Uint8Array<ArrayBuffer>);
      controller.close();
    },
  });
}

async function collect(
  stream: ReadableStream<Uint8Array>,
  maxBytes = Number.POSITIVE_INFINITY,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      void reader.cancel().catch(() => undefined);
      fail('too-large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export const canCompress = (): boolean =>
  typeof CompressionStream === 'function' && typeof ReadableStream === 'function';
export const canDecompress = (): boolean =>
  typeof DecompressionStream === 'function' && typeof ReadableStream === 'function';

/** The value of the `b` query parameter: a mode letter, then base64url. Never contains photos. */
export async function encodeLinkParam(payload: ReceivedShare): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(payload));
  if (canCompress()) {
    try {
      const packed = await collect(
        streamOf(json).pipeThrough(new CompressionStream('deflate-raw')),
      );
      return 'z' + toBase64Url(packed);
    } catch {
      // Fall through to the uncompressed form.
    }
  }
  return 'r' + toBase64Url(json);
}

/** Decodes the `b` parameter of an import link; throws {@link ShareError}. */
export async function decodeLinkParam(param: string): Promise<ReceivedShare> {
  if (param.length > MAX_LINK_PARAM_CHARS) fail('too-large');
  if (param.length < 2) fail('format');
  const mode = param[0] as LinkMode | string;
  if (mode !== 'z' && mode !== 'r') fail('format');
  let bytes = fromBase64Url(param.slice(1));
  if (mode === 'z') {
    if (!canDecompress()) fail('unsupported');
    let inflater: DecompressionStream;
    try {
      inflater = new DecompressionStream('deflate-raw');
    } catch {
      // The browser has the API but not this format (older engines): not the link's fault.
      return fail('unsupported');
    }
    try {
      bytes = new Uint8Array(
        await collect(streamOf(bytes).pipeThrough(inflater), MAX_INFLATED_BYTES),
      );
    } catch (error) {
      if (error instanceof ShareError) throw error;
      return fail();
    }
  } else if (bytes.length > MAX_INFLATED_BYTES) {
    fail('too-large');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return fail();
  }
  return validateReceivedShare(parsed, { allowPhotos: false });
}

/**
 * The `/import` address for an encoded board, relative to the app's base address (works under a
 * subpath). The board still travels in the query (`?b=…`): a device whose offline copy of the app
 * predates fragment links would open a `#b=…` link as an empty import form. Reading the fragment
 * ships first (`linkParamOf`); once that release has reached installed devices, switch this to
 * `url.hash` so the board stays out of server and CDN logs.
 */
export function buildImportUrl(param: string, baseUri: string): string {
  const url = new URL('import', baseUri);
  url.searchParams.set('b', param);
  return url.toString();
}

/**
 * The encoded board of an `/import` address: from the fragment (`#b=…`), or else from the query
 * (`?b=…`), which older links used and which keeps working. `null` when neither has one.
 */
export function linkParamOf(query: string | null, fragment: string | null): string | null {
  const fromFragment = fragment ? new URLSearchParams(fragment.replace(/^#/, '')).get('b') : null;
  return fromFragment ?? query;
}

/** A friendly Ukrainian message for any error thrown while reading a share. */
export function shareErrorMessage(error: unknown): string {
  return error instanceof ShareError ? error.message : messages.corrupt;
}
