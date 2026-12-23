import { describe, expect, it, vi } from 'vitest';
import type { Board, Story } from '../../core/models';
import { defaultScaleLevels, type Scale } from '../../core/scale';
import type { TalkBoard } from '../../core/talk-board';
import {
  addKidTile,
  createBoardTile,
  createScaleTile,
  createStoryTile,
  createTalkTile,
  createTimerTile,
  KID_HOME_STORAGE_KEY,
  loadKidHomeConfig,
  MAX_KID_TILES,
  moveKidTile,
  parseKidHomeConfig,
  removeKidTile,
  resolveKidTiles,
  resolveShelterTiles,
  saveKidHomeConfig,
  SHELTER_TILE,
  shortTimerDuration,
  tryLoadKidHomeConfig,
} from './kid-home-config';

function makeBoard(overrides: Partial<Board> = {}): Board {
  return {
    id: 'b1',
    type: 'firstThen',
    title: 'Урок і перерва',
    items: [
      { symbolId: 'arasaac:100', done: false },
      { symbolId: 'arasaac:200', done: false },
    ],
    style: {
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'lower',
      fontFamily: 'Nunito',
      boardColor: '#ffffff',
      highContrast: false,
    },
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function makeStory(overrides: Partial<Story> = {}): Story {
  return {
    id: 's1',
    title: 'Я мию руки',
    pages: [
      { symbolIds: ['arasaac:300'], text: 'Я відкриваю воду.' },
      { symbolIds: ['arasaac:301'], text: 'Я беру мило.' },
    ],
    style: { fontSize: 'L', letterCase: 'asTyped' },
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function makeTalkBoard(overrides: Partial<TalkBoard> = {}): TalkBoard {
  return {
    id: 't1',
    title: 'Урок',
    size: '2×2',
    cells: [
      { symbolId: 'arasaac:400', label: 'читати' },
      null,
      null,
      null,
      // Hidden cell outside 2×2
      { symbolId: 'arasaac:999', label: 'сховано' },
    ],
    sound: true,
    sentence: false,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('kid-home-config', () => {
  describe('persistence and parsing', () => {
    it('saves and reloads tiles from storage', () => {
      const store = new Map<string, string>();
      const storage = {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
      };

      const tiles = [
        createBoardTile('b1'),
        createStoryTile('s1'),
        createTalkTile('t1'),
        createTimerTile(300),
      ];
      saveKidHomeConfig({ tiles }, storage);

      expect(store.has(KID_HOME_STORAGE_KEY)).toBe(true);
      expect(loadKidHomeConfig(storage)).toEqual({ tiles });
    });

    it('falls back to empty config on invalid JSON, bad shapes, or unavailable storage', () => {
      const badStorage = {
        getItem: () => '{broken json',
      };
      expect(loadKidHomeConfig(badStorage)).toEqual({ tiles: [] });
      expect(parseKidHomeConfig(null)).toEqual({ tiles: [] });
      expect(parseKidHomeConfig({ tiles: 'nope' })).toEqual({ tiles: [] });

      const throwing = {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
      };
      expect(loadKidHomeConfig(throwing)).toEqual({ tiles: [] });
      expect(tryLoadKidHomeConfig(throwing)).toBeNull();
      expect(saveKidHomeConfig({ tiles: [createTimerTile(60)] }, throwing)).toBe(false);
    });

    it('drops malformed entries, deduplicates ids, clamps timer durations, and caps at 6 tiles', () => {
      const parsed = parseKidHomeConfig({
        tiles: [
          { kind: 'board', boardId: ' b1 ' },
          { kind: 'board', boardId: 'b1' }, // duplicate
          { kind: 'board', boardId: '   ' }, // blank
          { kind: 'story', storyId: 's1' },
          { kind: 'talk', talkBoardId: 't1' },
          { kind: 'timer', durationSec: 1 }, // clamped to 5s
          { kind: 'timer', durationSec: Number.NaN }, // invalid
          { kind: 'unknown', id: 'x' }, // invalid kind
          { kind: 'board', boardId: 'b2' },
          { kind: 'board', boardId: 'b3' },
          { kind: 'board', boardId: 'b4' },
          { kind: 'board', boardId: 'b5' }, // over MAX_KID_TILES
        ],
      });

      expect(parsed.tiles).toHaveLength(MAX_KID_TILES);
      expect(parsed.tiles).toEqual([
        createBoardTile('b1'),
        createStoryTile('s1'),
        createTalkTile('t1'),
        createTimerTile(5),
        createBoardTile('b2'),
        createBoardTile('b3'),
      ]);
    });

    it('ignores storage errors when saving via global localStorage', () => {
      const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('quota');
      });
      expect(() => saveKidHomeConfig({ tiles: [createTimerTile(120)] })).not.toThrow();
      spy.mockRestore();
    });
  });

  describe('ordering and editing', () => {
    it('adds tiles up to MAX_KID_TILES and prevents duplicates', () => {
      let tiles = addKidTile([], createBoardTile('b1'));
      tiles = addKidTile(tiles, createBoardTile('b1'));
      expect(tiles).toHaveLength(1);

      for (let i = 2; i <= 8; i++) {
        tiles = addKidTile(tiles, createBoardTile(`b${i}`));
      }
      expect(tiles).toHaveLength(MAX_KID_TILES);
      expect(tiles.map((t) => t.id)).toEqual([
        'board:b1',
        'board:b2',
        'board:b3',
        'board:b4',
        'board:b5',
        'board:b6',
      ]);
    });

    it('moves tiles cleanly and ignores out-of-bounds moves', () => {
      const initial = [createBoardTile('b1'), createStoryTile('s1'), createTalkTile('t1')];

      const movedDown = moveKidTile(initial, 0, 1);
      expect(movedDown.map((t) => t.id)).toEqual(['story:s1', 'board:b1', 'talk:t1']);

      const movedToEnd = moveKidTile(movedDown, 0, 2);
      expect(movedToEnd.map((t) => t.id)).toEqual(['board:b1', 'talk:t1', 'story:s1']);

      expect(moveKidTile(initial, 0, -1)).toBe(initial);
      expect(moveKidTile(initial, 2, 3)).toBe(initial);
      expect(moveKidTile(initial, 1, 1)).toBe(initial);
    });

    it('removes tiles by id', () => {
      const initial = [createBoardTile('b1'), createStoryTile('s1')];
      const next = removeKidTile(initial, 'board:b1');
      expect(next).toEqual([createStoryTile('s1')]);
      expect(removeKidTile(initial, 'missing')).toBe(initial);
    });
  });

  describe('tile resolution', () => {
    it('resolves boards, stories, talk boards, and timers with first symbols and ?from=kid routes', () => {
      const tokenBoard = makeBoard({
        id: 'token-1',
        type: 'token',
        title: 'Зірочки',
        items: [{ symbolId: null, done: false }],
        reward: { symbolId: 'arasaac:777', done: false },
      });
      const storyWithEmptyFirstPage = makeStory({
        id: 's2',
        pages: [
          { symbolIds: [], text: 'Початок' },
          { symbolIds: ['arasaac:555'], text: 'Картинка' },
        ],
      });
      const emptyVisibleTalk = makeTalkBoard({
        id: 't2',
        cells: [null, null, null, null, { symbolId: 'arasaac:999', label: 'сховано' }],
      });

      const resolved = resolveKidTiles(
        [
          createBoardTile('b1'),
          createBoardTile('token-1'),
          createStoryTile('s1'),
          createStoryTile('s2'),
          createTalkTile('t1'),
          createTalkTile('t2'),
          createTimerTile(300),
        ],
        {
          boards: [makeBoard(), tokenBoard],
          stories: [makeStory(), storyWithEmptyFirstPage],
          talkBoards: [makeTalkBoard(), emptyVisibleTalk],
        },
      );

      expect(resolved).toMatchObject([
        {
          id: 'board:b1',
          label: 'Урок і перерва',
          symbolId: 'arasaac:100',
          route: ['/board', 'b1', 'show'],
          queryParams: { from: 'kid' },
        },
        {
          id: 'board:token-1',
          label: 'Зірочки',
          symbolId: 'arasaac:777',
          route: ['/board', 'token-1', 'show'],
          queryParams: { from: 'kid' },
        },
        {
          id: 'story:s1',
          label: 'Я мию руки',
          symbolId: 'arasaac:300',
          route: ['/stories', 's1', 'read'],
          queryParams: { from: 'kid' },
        },
        {
          id: 'story:s2',
          label: 'Я мию руки',
          symbolId: 'arasaac:555',
          route: ['/stories', 's2', 'read'],
          queryParams: { from: 'kid' },
        },
        {
          id: 'talk:t1',
          label: 'Урок',
          symbolId: 'arasaac:400',
          route: ['/talk', 't1', 'show'],
          queryParams: { from: 'kid' },
        },
        {
          id: 'talk:t2',
          label: 'Урок',
          symbolId: null,
          route: ['/talk', 't2', 'show'],
          queryParams: { from: 'kid' },
        },
        {
          id: 'timer:300',
          label: 'Таймер · 5 хв',
          symbolId: null,
          route: ['/timer'],
          queryParams: { from: 'kid', duration: '300' },
        },
      ]);
    });

    it('drops deleted boards, stories, and talk boards gracefully while keeping remaining order', () => {
      const resolved = resolveKidTiles(
        [
          createBoardTile('deleted-board'),
          createStoryTile('s1'),
          createStoryTile('deleted-story'),
          createTalkTile('deleted-talk'),
          createTimerTile(120),
          createBoardTile('b1'),
        ],
        {
          boards: [makeBoard()],
          stories: [makeStory()],
          talkBoards: [],
        },
      );

      expect(resolved.map((tile) => tile.id)).toEqual(['story:s1', 'timer:120', 'board:b1']);
    });

    it('formats short timer durations in Ukrainian', () => {
      expect(shortTimerDuration(30)).toBe('30 с');
      expect(shortTimerDuration(60)).toBe('1 хв');
      expect(shortTimerDuration(95)).toBe('1 хв 35 с');
    });

    it('parses and resolves scale tiles to /scales/:id/show?from=kid', () => {
      const scale: Scale = {
        id: 'sc1',
        title: 'Мій голос',
        levelCount: 3,
        levels: defaultScaleLevels(3).map((l, i) => ({
          ...l,
          symbolId: i === 1 ? 'arasaac:5936' : null,
        })),
        orientation: 'vertical',
        sound: true,
        createdAt: 1,
        updatedAt: 1,
      };
      const parsed = parseKidHomeConfig({
        tiles: [createScaleTile('sc1'), createScaleTile('gone')],
      });
      expect(parsed.tiles).toEqual([createScaleTile('sc1'), createScaleTile('gone')]);

      const resolved = resolveKidTiles(parsed.tiles, {
        boards: [],
        stories: [],
        talkBoards: [],
        scales: [scale],
      });
      expect(resolved).toEqual([
        {
          config: createScaleTile('sc1'),
          id: 'scale:sc1',
          kind: 'scale',
          label: 'Мій голос',
          subtitle: 'Шкала · 3 рівні',
          symbolId: 'arasaac:5936',
          route: ['/scales', 'sc1', 'show'],
          queryParams: { from: 'kid' },
        },
      ]);
    });
  });
});

describe('the «Укриття» tile', () => {
  const sources = {
    boards: [makeBoard()],
    stories: [makeStory()],
    talkBoards: [],
    scales: [],
  };

  it('is stored and read back like any other tile, once', () => {
    expect(parseKidHomeConfig({ tiles: [{ kind: 'shelter' }, { kind: 'shelter' }] })).toEqual({
      tiles: [SHELTER_TILE],
    });
  });

  it('opens the pack group on the child screen', () => {
    const [tile] = resolveKidTiles([SHELTER_TILE], { ...sources, shelterPack: { boardId: 'b1' } });
    expect(tile).toMatchObject({
      id: 'shelter',
      label: 'Укриття',
      route: ['/kid'],
      queryParams: { group: 'shelter' },
    });
  });

  it('is left out when the pack has nothing to open', () => {
    expect(resolveKidTiles([SHELTER_TILE], sources)).toEqual([]);
    expect(
      resolveKidTiles([SHELTER_TILE], { ...sources, shelterPack: { boardId: 'deleted' } }),
    ).toEqual([]);
  });

  it('lists the items that still exist, each once, and brings the child back to the group', () => {
    const tiles = resolveShelterTiles({
      ...sources,
      shelterPack: { boardId: 'b1', talkBoardId: 'deleted', storyIds: ['s1', 's1'] },
    });
    expect(tiles.map((tile) => tile.id)).toEqual(['board:b1', 'story:s1']);
    for (const tile of tiles) {
      expect(tile.queryParams).toEqual({ from: 'kid', group: 'shelter' });
    }
  });
});
