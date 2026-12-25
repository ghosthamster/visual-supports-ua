import { APP_LOCAL_STORAGE_KEYS } from '../../core/app-storage';
import type { Board, BoardType, Story } from '../../core/models';
import type { Scale } from '../../core/scale';
import {
  SHELTER_SLOTS,
  type ShelterPack,
  type ShelterSlot,
  shelterSlotId,
} from '../../core/shelter-pack';
import type { TalkBoard } from '../../core/talk-board';
import { clampSeconds } from '../timer/timer-settings';
import { KID_GROUP_PARAM, KID_SHELTER_GROUP } from './kid-session';
import { boardPicture, scalePicture, storyPicture, talkPicture } from './tile-picture';

export const KID_HOME_STORAGE_KEY = APP_LOCAL_STORAGE_KEYS.kidHome;
export const KID_HOME_SETS_KEY = APP_LOCAL_STORAGE_KEYS.kidHomeSets;
export const MAX_KID_TILES = 6;

export type KidTileKind = 'board' | 'story' | 'talk' | 'scale' | 'timer' | 'games' | 'shelter';

export interface KidBoardTile {
  readonly id: string;
  readonly kind: 'board';
  readonly boardId: string;
}

export interface KidStoryTile {
  readonly id: string;
  readonly kind: 'story';
  readonly storyId: string;
}

export interface KidTalkTile {
  readonly id: string;
  readonly kind: 'talk';
  readonly talkBoardId: string;
}

export interface KidScaleTile {
  readonly id: string;
  readonly kind: 'scale';
  readonly scaleId: string;
}

export interface KidTimerTile {
  readonly id: string;
  readonly kind: 'timer';
  readonly durationSec: number;
}

export const GAMES_TILE = { id: 'games', kind: 'games' } as const;

/** The whole «Укриття» pack behind one tile: it opens the pack's items on the child screen. */
export const SHELTER_TILE = { id: 'shelter', kind: 'shelter' } as const;

export type KidTileConfig =
  | typeof GAMES_TILE
  | typeof SHELTER_TILE
  | KidBoardTile
  | KidStoryTile
  | KidTalkTile
  | KidScaleTile
  | KidTimerTile;

export interface KidHomeConfig {
  readonly tiles: readonly KidTileConfig[];
}

/** The tiles of a child who has a set of their own, as stored and in a backup. */
export interface KidHomeSet extends KidHomeConfig {
  readonly childProfileId: string;
}

/** The children's own sets by profile id. A child without one has the common tiles. */
export type KidHomeSets = ReadonlyMap<string, readonly KidTileConfig[]>;

export interface KidTileSources {
  readonly boards: readonly Board[];
  readonly stories: readonly Story[];
  readonly talkBoards: readonly TalkBoard[];
  readonly scales?: readonly Scale[];
  readonly shelterPack?: ShelterPack;
  /** The game the «Ігри» tile opens, for the setup page. */
  readonly gameTitle?: string;
}

export interface ResolvedKidTile {
  readonly config: KidTileConfig;
  readonly id: string;
  readonly kind: KidTileKind;
  readonly label: string;
  readonly subtitle: string;
  readonly symbolId: string | null;
  readonly route: readonly string[];
  readonly queryParams: Readonly<Record<string, string>>;
}

const BOARD_TYPE_LABELS: Record<BoardType, string> = {
  firstThen: 'Спочатку → Потім',
  schedule: 'Розклад',
  week: 'Тиждень',
  token: 'Жетонна дошка',
  choice: 'Дошка вибору',
};

export function boardTypeLabel(type: BoardType): string {
  return BOARD_TYPE_LABELS[type];
}

export function createBoardTile(boardId: string): KidBoardTile {
  return { id: `board:${boardId}`, kind: 'board', boardId };
}

export function createStoryTile(storyId: string): KidStoryTile {
  return { id: `story:${storyId}`, kind: 'story', storyId };
}

export function createTalkTile(talkBoardId: string): KidTalkTile {
  return { id: `talk:${talkBoardId}`, kind: 'talk', talkBoardId };
}

export function createScaleTile(scaleId: string): KidScaleTile {
  return { id: `scale:${scaleId}`, kind: 'scale', scaleId };
}

export function createTimerTile(durationSec: number): KidTimerTile {
  const clamped = clampSeconds(durationSec);
  return { id: `timer:${clamped}`, kind: 'timer', durationSec: clamped };
}

/** The child-screen tile for an item of the shelter pack. */
export function shelterKidTile(slot: ShelterSlot, id: string): KidTileConfig {
  switch (slot) {
    case 'board':
      return createBoardTile(id);
    case 'talk':
      return createTalkTile(id);
    case 'scale':
      return createScaleTile(id);
    case 'story0':
    case 'story1':
      return createStoryTile(id);
  }
}

export function shortTimerDuration(seconds: number): string {
  const clamped = clampSeconds(seconds);
  const minutes = Math.floor(clamped / 60);
  const rest = clamped % 60;
  if (minutes === 0) return `${rest} с`;
  if (rest === 0) return `${minutes} хв`;
  return `${minutes} хв ${rest} с`;
}

function parseTile(raw: unknown): KidTileConfig | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const value = raw as Record<string, unknown>;
  switch (value['kind']) {
    case 'board': {
      const boardId = typeof value['boardId'] === 'string' ? value['boardId'].trim() : '';
      return boardId ? createBoardTile(boardId) : null;
    }
    case 'story': {
      const storyId = typeof value['storyId'] === 'string' ? value['storyId'].trim() : '';
      return storyId ? createStoryTile(storyId) : null;
    }
    case 'talk': {
      const talkBoardId =
        typeof value['talkBoardId'] === 'string' ? value['talkBoardId'].trim() : '';
      return talkBoardId ? createTalkTile(talkBoardId) : null;
    }
    case 'scale': {
      const scaleId = typeof value['scaleId'] === 'string' ? value['scaleId'].trim() : '';
      return scaleId ? createScaleTile(scaleId) : null;
    }
    case 'games':
      return GAMES_TILE;
    case 'shelter':
      return SHELTER_TILE;
    case 'timer': {
      const duration = value['durationSec'];
      if (typeof duration !== 'number' || !Number.isFinite(duration)) return null;
      return createTimerTile(duration);
    }
    default:
      return null;
  }
}

export function parseKidHomeConfig(raw: unknown): KidHomeConfig {
  if (typeof raw !== 'object' || raw === null) return { tiles: [] };
  const value = raw as Record<string, unknown>;
  if (!Array.isArray(value['tiles'])) return { tiles: [] };
  const seen = new Set<string>();
  const tiles: KidTileConfig[] = [];
  for (const entry of value['tiles']) {
    if (tiles.length >= MAX_KID_TILES) break;
    const tile = parseTile(entry);
    if (!tile || seen.has(tile.id)) continue;
    seen.add(tile.id);
    tiles.push(tile);
  }
  return { tiles };
}

/** Untrusted input (a backup, the browser storage): each set is rebuilt, a broken one is dropped. */
export function parseKidHomeSets(raw: unknown): KidHomeSets {
  const sets = new Map<string, readonly KidTileConfig[]>();
  for (const entry of Array.isArray(raw) ? (raw as unknown[]) : []) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { childProfileId: id, tiles } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || !id || sets.has(id) || !Array.isArray(tiles)) continue;
    sets.set(id, parseKidHomeConfig({ tiles }).tiles);
  }
  return sets;
}

export function kidHomeSetList(sets: KidHomeSets): KidHomeSet[] {
  return [...sets].map(([childProfileId, tiles]) => ({ childProfileId, tiles }));
}

/** `null` when the storage cannot be read. */
export function tryLoadKidHomeSets(
  storage: Pick<Storage, 'getItem'> | null = safeStorage(),
): KidHomeSets | null {
  let raw: string | null;
  try {
    if (!storage) return null;
    raw = storage.getItem(KID_HOME_SETS_KEY);
  } catch {
    return null;
  }
  try {
    return parseKidHomeSets(JSON.parse(raw ?? '[]'));
  } catch {
    return new Map();
  }
}

export function saveKidHomeSets(
  sets: KidHomeSets,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = safeStorage(),
): boolean {
  if (!storage) return false;
  try {
    if (sets.size) storage.setItem(KID_HOME_SETS_KEY, JSON.stringify(kidHomeSetList(sets)));
    else storage.removeItem(KID_HOME_SETS_KEY);
    return true;
  } catch {
    return false;
  }
}

export function tryLoadKidHomeConfig(
  storage: Pick<Storage, 'getItem'> | null = safeStorage(),
): KidHomeConfig | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(KID_HOME_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return { tiles: [] };
  try {
    return parseKidHomeConfig(JSON.parse(raw));
  } catch {
    return { tiles: [] };
  }
}

export function loadKidHomeConfig(
  storage: Pick<Storage, 'getItem'> | null = safeStorage(),
): KidHomeConfig {
  return tryLoadKidHomeConfig(storage) ?? { tiles: [] };
}

export function saveKidHomeConfig(
  config: KidHomeConfig,
  storage: Pick<Storage, 'setItem'> | null = safeStorage(),
): boolean {
  if (!storage) return false;
  try {
    const clean = parseKidHomeConfig(config);
    storage.setItem(KID_HOME_STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    // Private mode or full storage: keep the screen working in memory.
    return false;
  }
}

export function addKidTile(
  tiles: readonly KidTileConfig[],
  tile: KidTileConfig,
): readonly KidTileConfig[] {
  if (tiles.length >= MAX_KID_TILES) return tiles;
  if (tiles.some((existing) => existing.id === tile.id)) return tiles;
  return [...tiles, tile];
}

export function removeKidTile(
  tiles: readonly KidTileConfig[],
  id: string,
): readonly KidTileConfig[] {
  const next = tiles.filter((tile) => tile.id !== id);
  return next.length === tiles.length ? tiles : next;
}

export function moveKidTile(
  tiles: readonly KidTileConfig[],
  from: number,
  to: number,
): readonly KidTileConfig[] {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= tiles.length ||
    to >= tiles.length ||
    !Number.isInteger(from) ||
    !Number.isInteger(to)
  ) {
    return tiles;
  }
  const next = [...tiles];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function resolveKidTiles(
  tiles: readonly KidTileConfig[],
  sources: KidTileSources,
): ResolvedKidTile[] {
  const boards = new Map(sources.boards.map((board) => [board.id, board]));
  const stories = new Map(sources.stories.map((story) => [story.id, story]));
  const talkBoards = new Map(sources.talkBoards.map((board) => [board.id, board]));
  const scales = new Map((sources.scales ?? []).map((scale) => [scale.id, scale]));
  const resolved: ResolvedKidTile[] = [];

  for (const config of tiles) {
    switch (config.kind) {
      case 'board': {
        const board = boards.get(config.boardId);
        if (!board) break;
        resolved.push({
          config,
          id: config.id,
          kind: 'board',
          label: board.title,
          subtitle: boardTypeLabel(board.type),
          symbolId: boardPicture(board),
          route: ['/board', board.id, 'show'],
          queryParams: { from: 'kid' },
        });
        break;
      }
      case 'story': {
        const story = stories.get(config.storyId);
        if (!story) break;
        resolved.push({
          config,
          id: config.id,
          kind: 'story',
          label: story.title,
          subtitle: 'Соціальна історія',
          symbolId: storyPicture(story),
          route: ['/stories', story.id, 'read'],
          queryParams: { from: 'kid' },
        });
        break;
      }
      case 'talk': {
        const talk = talkBoards.get(config.talkBoardId);
        if (!talk) break;
        resolved.push({
          config,
          id: config.id,
          kind: 'talk',
          label: talk.title,
          subtitle: `Спілкування · ${talk.size}`,
          symbolId: talkPicture(talk),
          route: ['/talk', talk.id, 'show'],
          queryParams: { from: 'kid' },
        });
        break;
      }
      case 'scale': {
        const scale = scales.get(config.scaleId);
        if (!scale) break;
        resolved.push({
          config,
          id: config.id,
          kind: 'scale',
          label: scale.title,
          subtitle: scale.levelCount === 3 ? 'Шкала · 3 рівні' : 'Шкала · 5 рівнів',
          symbolId: scalePicture(scale),
          route: ['/scales', scale.id, 'show'],
          queryParams: { from: 'kid' },
        });
        break;
      }
      case 'games':
        resolved.push({
          config,
          ...GAMES_TILE,
          label: 'Ігри',
          subtitle: sources.gameTitle ? `Гра «${sources.gameTitle}»` : 'Гра',
          symbolId: null,
          route: ['/games'],
          queryParams: { from: 'kid' },
        });
        break;
      case 'shelter':
        // A pack with nothing in it (or everything deleted) would open an empty screen.
        if (!resolveShelterTiles(sources).length) break;
        resolved.push({
          config,
          ...SHELTER_TILE,
          label: 'Укриття',
          subtitle: 'Увесь набір для укриття',
          symbolId: null,
          route: ['/kid'],
          queryParams: { [KID_GROUP_PARAM]: KID_SHELTER_GROUP },
        });
        break;
      case 'timer': {
        const duration = shortTimerDuration(config.durationSec);
        resolved.push({
          config,
          id: config.id,
          kind: 'timer',
          label: `Таймер · ${duration}`,
          subtitle: 'Візуальний таймер',
          symbolId: null,
          route: ['/timer'],
          queryParams: { from: 'kid', duration: String(config.durationSec) },
        });
        break;
      }
    }
  }

  return resolved;
}

/**
 * The pack's items as tiles for the screen behind {@link SHELTER_TILE}: the ones that still exist,
 * in the hub's order, each once. They carry the group, so leaving an item returns to that screen.
 */
export function resolveShelterTiles(sources: KidTileSources): ResolvedKidTile[] {
  const configs = new Map<string, KidTileConfig>();
  for (const slot of SHELTER_SLOTS) {
    const id = shelterSlotId(sources.shelterPack, slot);
    if (!id) continue;
    const tile = shelterKidTile(slot, id);
    configs.set(tile.id, tile);
  }
  return resolveKidTiles([...configs.values()], sources).map((tile) => ({
    ...tile,
    queryParams: { ...tile.queryParams, [KID_GROUP_PARAM]: KID_SHELTER_GROUP },
  }));
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
