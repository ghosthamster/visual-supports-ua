import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createBoardTile,
  createStoryTile,
  createTimerTile,
  KID_HOME_SETS_KEY,
  KID_HOME_STORAGE_KEY,
  loadKidHomeConfig,
  parseKidHomeSets,
  saveKidHomeConfig,
  saveKidHomeSets,
} from './kid-home-config';
import { KidHomeStore } from './kid-home-store';
import { KidSession } from './kid-session';

describe('KidHomeStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('loads persisted config, updates in-memory state, and persists opportunistically', () => {
    saveKidHomeConfig({ tiles: [createBoardTile('b1')] });
    TestBed.configureTestingModule({});
    const store = TestBed.inject(KidHomeStore);

    expect(store.tiles()).toEqual([createBoardTile('b1')]);
    expect(store.saveFailed()).toBe(false);

    const saved = store.setTiles([createBoardTile('b1'), createTimerTile(120)]);
    expect(saved).toBe(true);
    expect(store.saveFailed()).toBe(false);
    expect(store.tiles()).toEqual([createBoardTile('b1'), createTimerTile(120)]);
    expect(loadKidHomeConfig().tiles).toEqual([createBoardTile('b1'), createTimerTile(120)]);
  });

  it('keeps fresh in-memory state and flags saveFailed when localStorage.setItem throws', () => {
    saveKidHomeConfig({ tiles: [createBoardTile('old-board')] });
    TestBed.configureTestingModule({});
    const store = TestBed.inject(KidHomeStore);

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    const saved = store.setTiles([createStoryTile('new-story'), createTimerTile(300)]);
    expect(saved).toBe(false);
    expect(store.saveFailed()).toBe(true);
    // In-memory store reflects the new selection, not the stale localStorage value.
    expect(store.tiles()).toEqual([createStoryTile('new-story'), createTimerTile(300)]);
    expect(loadKidHomeConfig().tiles).toEqual([createBoardTile('old-board')]);
  });

  describe('keepTile', () => {
    const [a, b, c] = ['a', 'b', 'c'].map(createBoardTile);
    const undoable = (restored = true) => vi.fn(async () => restored);

    it('puts the tile of a returned item back in its place', async () => {
      const store = TestBed.inject(KidHomeStore);
      store.setTiles([a, b, c]);
      const undo = store.keepTile(b.id)(undoable())!;
      // The setup page, in another tab, took it off.
      store.setTiles([a, c]);
      expect(await undo()).toBe(true);
      expect(loadKidHomeConfig().tiles).toEqual([a, b, c]);
    });

    it('changes nothing when the tile stayed, the item was back already or the screen is full', async () => {
      const store = TestBed.inject(KidHomeStore);
      store.setTiles([a, b]);
      const stayed = store.keepTile(b.id)(undoable())!;
      await stayed();
      expect(store.tiles()).toEqual([a, b]);

      const already = store.keepTile(b.id)(undoable(false))!;
      const full = store.keepTile(b.id)(undoable())!;
      store.setTiles([a]);
      await already();
      expect(store.tiles()).toEqual([a]);
      const others = [1, 2, 3, 4, 5, 6].map((minute) => createTimerTile(minute * 60));
      store.setTiles(others);
      await full();
      expect(store.tiles()).toEqual(others);
    });

    it('leaves the undo of an item without a tile alone', () => {
      const undo = undoable();
      const keep = TestBed.inject(KidHomeStore).keepTile('board:x');
      expect(keep(undo)).toBe(undo);
      expect(keep(undefined)).toBeUndefined();
    });
  });

  it('saveTiles persists first and changes nothing in memory when the write fails, so it can be retried', () => {
    saveKidHomeConfig({ tiles: [createBoardTile('old-board')] });
    TestBed.configureTestingModule({});
    const store = TestBed.inject(KidHomeStore);
    const next = [createBoardTile('old-board'), createTimerTile(120)];

    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(store.saveTiles(next)).toBe(false);
    expect(store.tiles()).toEqual([createBoardTile('old-board')]);
    expect(loadKidHomeConfig().tiles).toEqual([createBoardTile('old-board')]);

    // Retry once the browser lets it write.
    setItem.mockRestore();
    expect(store.saveTiles(next)).toBe(true);
    expect(store.tiles()).toEqual(next);
    expect(store.saveFailed()).toBe(false);
    expect(loadKidHomeConfig().tiles).toEqual(next);
  });

  it('syncs cross-tab storage events without wiping in-memory state when storage is blocked', () => {
    TestBed.configureTestingModule({});
    const store = TestBed.inject(KidHomeStore);

    saveKidHomeConfig({ tiles: [createTimerTile(60)] });
    window.dispatchEvent(new StorageEvent('storage', { key: KID_HOME_STORAGE_KEY }));
    expect(store.tiles()).toEqual([createTimerTile(60)]);

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    window.dispatchEvent(new StorageEvent('storage', { key: KID_HOME_STORAGE_KEY }));
    expect(store.tiles()).toEqual([createTimerTile(60)]);
  });

  describe('tiles of one child', () => {
    const [a, b, c] = ['a', 'b', 'c'].map(createBoardTile);
    afterEach(() => sessionStorage.clear());

    it('shows a session the set of its child, or the common one', () => {
      const store = TestBed.inject(KidHomeStore);
      const session = TestBed.inject(KidSession);
      store.setTiles([a]);
      store.setTiles([b], 'anna');
      expect(store.tiles()).toEqual([a]);
      session.start('anna');
      expect(store.tiles()).toEqual([b]);
      // The tiles do not change under the adult who is leaving.
      session.end();
      expect(store.tiles()).toEqual([b]);
      session.start('ben');
      expect(store.tiles()).toEqual([a]);
      session.start('anna');
      expect(store.dropSet('anna')).toEqual([b]);
      expect(store.tiles()).toEqual([a]);
      expect(localStorage.getItem(KID_HOME_SETS_KEY)).toBeNull();
    });

    it('puts the tile of a returned item back in every set that had it', async () => {
      const store = TestBed.inject(KidHomeStore);
      store.setTiles([a, b]);
      store.setTiles([b, c], 'anna');
      store.setTiles([c], 'ben');
      store.setTiles([b], 'gone');
      const undo = store.keepTile(b.id)(async () => true)!;
      store.setTiles([a]);
      store.setTiles([c], 'anna');
      store.dropSet('gone');
      await undo();
      expect(store.commonTiles()).toEqual([a, b]);
      expect(store.tilesOf('anna')).toEqual([b, c]);
      expect(store.tilesOf('ben')).toEqual([c]);
      expect(store.sets().has('gone')).toBe(false);
    });

    it('does not lose what another tab stored for another child', () => {
      const store = TestBed.inject(KidHomeStore);
      // No storage event: the browser had put this page aside.
      saveKidHomeSets(new Map([['anna', [a]]]));
      store.setTiles([b], 'ben');
      expect([...store.sets().keys()]).toEqual(['anna', 'ben']);
      saveKidHomeSets(new Map());
      window.dispatchEvent(new StorageEvent('storage', { key: KID_HOME_SETS_KEY }));
      expect(store.sets().size).toBe(0);
    });

    it('keeps all sets in memory while the browser cannot store them', () => {
      const store = TestBed.inject(KidHomeStore);
      const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
      expect(store.setTiles([a], 'anna')).toBe(false);
      expect(store.setTiles([b], 'ben')).toBe(false);
      expect(store.saveFailed()).toBe(true);
      expect(store.saveTiles([c], 'ben')).toBe(false);
      expect(store.sets()).toEqual(
        new Map([
          ['anna', [a]],
          ['ben', [b]],
        ]),
      );
      full.mockRestore();
      expect(store.saveTiles([c], 'ben')).toBe(true);
      expect(store.tilesOf('anna')).toEqual([a]);
    });

    it('goes on warning about an unsaved set after the common tiles were saved', () => {
      const store = TestBed.inject(KidHomeStore);
      const setItem = Storage.prototype.setItem;
      const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
        this: Storage,
        key,
        value,
      ) {
        if (key === KID_HOME_SETS_KEY) throw new Error('QuotaExceededError');
        setItem.call(this, key, value);
      });
      expect(store.setTiles([a], 'anna')).toBe(false);
      expect(store.setTiles([b])).toBe(true);
      expect(store.saveFailed()).toBe(true);
      // Another tab changed the common tiles: that says nothing about Anna's.
      saveKidHomeConfig({ tiles: [c] });
      window.dispatchEvent(new StorageEvent('storage', { key: KID_HOME_STORAGE_KEY }));
      expect(store.commonTiles()).toEqual([c]);
      expect(store.tilesOf('anna')).toEqual([a]);
      expect(store.saveFailed()).toBe(true);
      full.mockRestore();
      expect(store.setTiles([a], 'anna')).toBe(true);
      expect(store.saveFailed()).toBe(false);
    });

    it('rebuilds stored sets from known fields', () => {
      const tiles = [{ kind: 'timer', durationSec: 60, x: 1 }, { kind: 'link' }];
      const sets = parseKidHomeSets([
        { childProfileId: '__proto__', tiles, name: 'x' },
        { childProfileId: '__proto__', tiles: [] },
        { childProfileId: 7, tiles },
        { childProfileId: 'b' },
        null,
      ]);
      expect([...sets]).toEqual([['__proto__', [createTimerTile(60)]]]);
      expect(parseKidHomeSets({ a: 1 }).size).toBe(0);
    });
  });
});
