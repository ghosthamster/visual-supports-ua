import {
  createBoardTile,
  createScaleTile,
  createStoryTile,
  createTalkTile,
  createTimerTile,
  MAX_KID_TILES,
} from '../kid-home/kid-home-config';
import {
  freeKidTiles,
  planKidTiles,
  SHELTER_KID_DEFAULT_SLOTS,
  shelterKidTile,
} from './shelter-kid';

describe('shelter tiles on the child screen', () => {
  const board = createBoardTile('b');
  const talk = createTalkTile('t');

  it('makes the tile of each slot', () => {
    expect(shelterKidTile('board', 'b')).toEqual(board);
    expect(shelterKidTile('talk', 't')).toEqual(talk);
    expect(shelterKidTile('scale', 's')).toEqual(createScaleTile('s'));
    expect(shelterKidTile('story0', 'x')).toEqual(createStoryTile('x'));
    expect(shelterKidTile('story1', 'y')).toEqual(createStoryTile('y'));
    expect(SHELTER_KID_DEFAULT_SLOTS).toEqual(['board', 'talk']);
  });

  it('adds after the existing tiles and keeps them as they were', () => {
    const existing = [createTimerTile(60), createStoryTile('mine')];
    const plan = planKidTiles(existing, [board, talk]);
    expect(plan.tiles).toEqual([...existing, board, talk]);
    expect(plan.added).toEqual([board, talk]);
    expect(plan.skipped).toEqual([]);
    expect(existing).toHaveLength(2);
  });

  it('never evicts a tile to make room: what does not fit is skipped', () => {
    const full = Array.from({ length: MAX_KID_TILES - 1 }, (_, i) => createStoryTile(`s${i}`));
    expect(freeKidTiles(full)).toBe(1);
    const plan = planKidTiles(full, [board, talk]);
    expect(plan.tiles).toEqual([...full, board]);
    expect(plan.added).toEqual([board]);
    expect(plan.skipped).toEqual([talk]);
  });

  it('adds nothing to a full screen and does not touch it', () => {
    const full = Array.from({ length: MAX_KID_TILES }, (_, i) => createStoryTile(`s${i}`));
    expect(freeKidTiles(full)).toBe(0);
    const plan = planKidTiles(full, [board]);
    expect(plan.tiles).toEqual(full);
    expect(plan.added).toEqual([]);
    expect(plan.skipped).toEqual([board]);
  });

  it('does not add a tile twice', () => {
    const plan = planKidTiles([board], [board, talk, talk]);
    expect(plan.tiles).toEqual([board, talk]);
    expect(plan.present).toEqual([board, talk]);
    expect(plan.added).toEqual([talk]);
  });

  it('counts the free places, never below zero', () => {
    expect(freeKidTiles([])).toBe(MAX_KID_TILES);
    expect(freeKidTiles([board, talk])).toBe(MAX_KID_TILES - 2);
  });
});
