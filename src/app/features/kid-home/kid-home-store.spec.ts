import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createBoardTile,
  createStoryTile,
  createTimerTile,
  KID_HOME_STORAGE_KEY,
  loadKidHomeConfig,
  saveKidHomeConfig,
} from './kid-home-config';
import { KidHomeStore } from './kid-home-store';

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
});
