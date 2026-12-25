import { computed, DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import type { UndoDelete } from '../../core/services/undo-delete';
import {
  KID_HOME_SETS_KEY,
  KID_HOME_STORAGE_KEY,
  type KidHomeConfig,
  type KidHomeSets,
  type KidTileConfig,
  loadKidHomeConfig,
  MAX_KID_TILES,
  parseKidHomeConfig,
  saveKidHomeConfig,
  saveKidHomeSets,
  tryLoadKidHomeConfig,
  tryLoadKidHomeSets,
} from './kid-home-config';
import { KID_HOME_CHILD_KEY, KidSession } from './kid-session';

/**
 * App-scoped store for the configured kid home screen tiles.
 * Shares in-memory state between `/kid/setup` and `/kid` so the child screen never shows stale
 * selections when `localStorage` is blocked or full, while persisting opportunistically.
 *
 * There is one common set. A child (profile) may have a set of their own; without one they have the
 * common tiles. `child` below is a profile id, empty for the common set.
 */
@Injectable({ providedIn: 'root' })
export class KidHomeStore {
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly session = inject(KidSession);

  private readonly state = signal<KidHomeConfig>(loadKidHomeConfig());
  private readonly own = signal<KidHomeSets>(tryLoadKidHomeSets() ?? new Map());
  private readonly _chosen = signal(this.readChosen());
  /**
   * Set when the last write of the common tiles, or of the own sets, failed: then memory knows better
   * than the storage. Two of them, because saving the one says nothing about the other.
   */
  private readonly commonUnsaved = signal(false);
  private readonly setsUnsaved = signal(false);

  readonly commonTiles = computed(() => this.state().tiles);
  /** The children's own sets, also one whose profile is gone: look a child up by its profile. */
  readonly sets = this.own.asReadonly();
  /** The tiles of the running child session. Pages for the adult ask {@link tilesOf}. */
  readonly tiles = computed(() => this.tilesOf(this.session.child()));
  /** Whose screen the teacher arranged last. The profile may be gone: see `KidScreenChoice`. */
  readonly chosen = this._chosen.asReadonly();
  readonly saveFailed = computed(() => this.commonUnsaved() || this.setsUnsaved());

  constructor() {
    const win = this.document.defaultView;
    if (win) {
      const onStorage = (event: StorageEvent) => {
        // Only what the other tab wrote: the rest may be unsaved here, in memory only.
        if (event.key === null) this.reloadFromStorage();
        else if (event.key === KID_HOME_STORAGE_KEY) this.reloadCommon();
        else if (event.key === KID_HOME_SETS_KEY) this.reloadSets();
      };
      win.addEventListener('storage', onStorage);
      this.destroyRef.onDestroy(() => {
        win.removeEventListener('storage', onStorage);
      });
    }
  }

  tilesOf(child: string): readonly KidTileConfig[] {
    return this.own().get(child) ?? this.commonTiles();
  }

  /** Remembers whose screen it is, also for a child screen opened by its address. */
  choose(child: string): void {
    this._chosen.set(child);
    try {
      if (child) localStorage.setItem(KID_HOME_CHILD_KEY, child);
      else localStorage.removeItem(KID_HOME_CHILD_KEY);
    } catch {
      // Blocked or full storage: remembered until the app is closed.
    }
  }

  /**
   * Updates in-memory state immediately and persists opportunistically to `localStorage`. A child
   * without a set of their own gets one; the common tiles stay as they are.
   */
  setTiles(tiles: readonly KidTileConfig[], child = ''): boolean {
    const clean = parseKidHomeConfig({ tiles });
    if (child) return this.setSets(new Map(this.latestSets()).set(child, clean.tiles));
    this.state.set(clean);
    const saved = saveKidHomeConfig(clean);
    this.commonUnsaved.set(!saved);
    return saved;
  }

  /** All own sets at once. */
  setSets(sets: KidHomeSets): boolean {
    this.own.set(sets);
    const saved = saveKidHomeSets(sets);
    this.setsUnsaved.set(!saved);
    return saved;
  }

  /** The child goes back to the common tiles. Returns the set they had, to put it back. */
  dropSet(child: string): readonly KidTileConfig[] | undefined {
    const sets = new Map(this.latestSets());
    const tiles = sets.get(child);
    if (sets.delete(child)) this.setSets(sets);
    return tiles;
  }

  /**
   * Persists first and changes the in-memory tiles only when the write succeeded, so a failure
   * leaves the screen (and any dialog that reads it) exactly as it was and the caller can retry.
   * Use it where a failed save must not look like a saved one; {@link setTiles} keeps the screen
   * working in memory instead.
   */
  saveTiles(tiles: readonly KidTileConfig[], child = ''): boolean {
    const clean = parseKidHomeConfig({ tiles });
    const sets = new Map(this.latestSets()).set(child, clean.tiles);
    if (!(child ? saveKidHomeSets(sets) : saveKidHomeConfig(clean))) return false;
    if (child) {
      this.own.set(sets);
      this.setsUnsaved.set(false);
    } else {
      this.state.set(clean);
      this.commonUnsaved.set(false);
    }
    return true;
  }

  /**
   * Call it before an item is deleted. The setup page takes the tile of a deleted item off, also
   * in another tab; the returned function makes an undo that puts such a tile back in its place, in
   * the common set and in every child's own.
   */
  keepTile(id: string): (undo: UndoDelete | undefined) => UndoDelete | undefined {
    const places = [['', this.commonTiles()] as const, ...this.own()].flatMap(([child, tiles]) => {
      const index = tiles.findIndex((tile) => tile.id === id);
      return index < 0 ? [] : [{ child, index, tile: tiles[index] }];
    });
    return (undo) => {
      if (!undo || !places.length) return undo;
      return async () => {
        const restored = await undo();
        if (!restored) return restored;
        for (const { child, index, tile } of places) {
          const tiles = child ? this.own().get(child) : this.commonTiles();
          if (!tiles || tiles.length >= MAX_KID_TILES || tiles.some((t) => t.id === id)) continue;
          this.setTiles([...tiles.slice(0, index), tile, ...tiles.slice(index)], child);
        }
        return restored;
      };
    };
  }

  /** Syncs from `localStorage` when available, without clobbering in-memory state if blocked. */
  reloadFromStorage(): void {
    this.reloadCommon();
    this.reloadSets();
  }

  private reloadCommon(): void {
    const loaded = tryLoadKidHomeConfig();
    if (loaded === null) return;
    this.state.set(loaded);
    this.commonUnsaved.set(false);
  }

  private reloadSets(): void {
    const sets = tryLoadKidHomeSets();
    if (sets === null) return;
    this.own.set(sets);
    this.setsUnsaved.set(false);
  }

  /** «Видалити всі дані»: nothing stays in memory either. */
  reset(): void {
    this.state.set({ tiles: [] });
    this.own.set(new Map());
    this._chosen.set('');
    this.commonUnsaved.set(false);
    this.setsUnsaved.set(false);
  }

  /**
   * All sets are one value in the storage. A page the browser brought back may have missed what
   * another tab did, so a change starts from the stored sets, unless this tab could not store its own.
   */
  private latestSets(): KidHomeSets {
    return (this.setsUnsaved() ? null : tryLoadKidHomeSets()) ?? this.own();
  }

  private readChosen(): string {
    try {
      return localStorage.getItem(KID_HOME_CHILD_KEY) ?? '';
    } catch {
      return '';
    }
  }
}
