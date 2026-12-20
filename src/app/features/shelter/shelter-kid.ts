import {
  createBoardTile,
  createScaleTile,
  createStoryTile,
  createTalkTile,
  type KidTileConfig,
  MAX_KID_TILES,
} from '../kid-home/kid-home-config';
import type { ShelterSlot } from '../../core/shelter-pack';

/** The child-screen tile for a slot's item. */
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

/** Slots whose tile is added by default in the «Додати на дитячий екран» checklist. */
export const SHELTER_KID_DEFAULT_SLOTS: readonly ShelterSlot[] = ['board', 'talk'];

/** How many more tiles the child screen takes. */
export function freeKidTiles(existing: readonly KidTileConfig[]): number {
  return Math.max(0, MAX_KID_TILES - existing.length);
}

export interface KidTilePlan {
  /** The child screen after the change: the existing tiles untouched, in order, then the new ones. */
  readonly tiles: readonly KidTileConfig[];
  /** Tiles that were added. */
  readonly added: readonly KidTileConfig[];
  /** Tiles that were already on the screen (nothing to do). */
  readonly present: readonly KidTileConfig[];
  /** Tiles that did not fit; the screen never makes room by removing a tile. */
  readonly skipped: readonly KidTileConfig[];
}

/** Adds `wanted` after the existing tiles: no tile is ever removed or moved, and none is doubled. */
export function planKidTiles(
  existing: readonly KidTileConfig[],
  wanted: readonly KidTileConfig[],
): KidTilePlan {
  const tiles = [...existing];
  const added: KidTileConfig[] = [];
  const present: KidTileConfig[] = [];
  const skipped: KidTileConfig[] = [];
  for (const tile of wanted) {
    if (tiles.some((other) => other.id === tile.id)) present.push(tile);
    else if (tiles.length >= MAX_KID_TILES) skipped.push(tile);
    else {
      tiles.push(tile);
      added.push(tile);
    }
  }
  return { tiles, added, present, skipped };
}
