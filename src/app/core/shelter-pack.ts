/**
 * «Набір для укриття»: the teacher's own copies of the shelter supports, kept in one place.
 * The pack stores only pointers (ids) to ordinary boards, talk boards, scales and stories, so it
 * needs no table of its own: it lives in `AppSettings.shelterPack` and travels in backups.
 */

export interface ShelterPack {
  /** The picture schedule «Укриття під час тривоги» (a board). */
  boardId?: string;
  /** The communication board «Укриття». */
  talkBoardId?: string;
  /** The «Як я почуваюся» scale. */
  scaleId?: string;
  /**
   * The two stories, by position: 0 is «Коли звучить тривога», 1 is «В укритті». An empty string
   * leaves its position without a story.
   */
  storyIds?: string[];
}

export type ShelterSlot = 'board' | 'talk' | 'scale' | 'story0' | 'story1';

export const SHELTER_SLOTS: readonly ShelterSlot[] = ['board', 'talk', 'scale', 'story0', 'story1'];
export const SHELTER_STORY_COUNT = 2;
/** Longer ids are not ours (the app's ids are UUIDs); an import drops them. */
export const MAX_SHELTER_ID_LENGTH = 100;

function cleanId(value: unknown): string {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  return id.length > 0 && id.length <= MAX_SHELTER_ID_LENGTH ? id : '';
}

/**
 * The pack as a valid object, or undefined when nothing usable is left. Anything invalid is
 * dropped, never rejected: a backup with a damaged pack must still import. Ids that point at
 * nothing are kept, because their slot simply shows as empty.
 */
export function normalizeShelterPack(raw: unknown): ShelterPack | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const value = raw as Record<string, unknown>;
  const pack: ShelterPack = {};
  const boardId = cleanId(value['boardId']);
  const talkBoardId = cleanId(value['talkBoardId']);
  const scaleId = cleanId(value['scaleId']);
  if (boardId) pack.boardId = boardId;
  if (talkBoardId) pack.talkBoardId = talkBoardId;
  if (scaleId) pack.scaleId = scaleId;
  if (Array.isArray(value['storyIds'])) {
    const ids = value['storyIds'].slice(0, SHELTER_STORY_COUNT).map(cleanId);
    while (ids.length && !ids[ids.length - 1]) ids.pop();
    if (ids.length) pack.storyIds = ids;
  }
  return Object.keys(pack).length ? pack : undefined;
}

/** The id a slot points at, or undefined when the slot is empty. */
export function shelterSlotId(
  pack: ShelterPack | undefined,
  slot: ShelterSlot,
): string | undefined {
  switch (slot) {
    case 'board':
      return pack?.boardId;
    case 'talk':
      return pack?.talkBoardId;
    case 'scale':
      return pack?.scaleId;
    case 'story0':
      return pack?.storyIds?.[0] || undefined;
    case 'story1':
      return pack?.storyIds?.[1] || undefined;
  }
}

/** A copy of the pack with one slot pointing at `id`, or emptied when `id` is undefined. */
export function withShelterSlot(
  pack: ShelterPack | undefined,
  slot: ShelterSlot,
  id: string | undefined,
): ShelterPack | undefined {
  const next: ShelterPack = { ...pack };
  switch (slot) {
    case 'board':
      if (id) next.boardId = id;
      else delete next.boardId;
      break;
    case 'talk':
      if (id) next.talkBoardId = id;
      else delete next.talkBoardId;
      break;
    case 'scale':
      if (id) next.scaleId = id;
      else delete next.scaleId;
      break;
    case 'story0':
    case 'story1': {
      const stories = [pack?.storyIds?.[0] ?? '', pack?.storyIds?.[1] ?? ''];
      stories[slot === 'story0' ? 0 : 1] = id ?? '';
      next.storyIds = stories;
      break;
    }
  }
  return normalizeShelterPack(next);
}

/** True when at least one slot points at something: the hub shows instead of the first visit. */
export function hasShelterPack(pack: ShelterPack | undefined): boolean {
  return SHELTER_SLOTS.some((slot) => !!shelterSlotId(pack, slot));
}
