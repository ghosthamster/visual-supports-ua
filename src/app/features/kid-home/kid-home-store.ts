import { computed, DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import {
  KID_HOME_STORAGE_KEY,
  type KidHomeConfig,
  type KidTileConfig,
  loadKidHomeConfig,
  parseKidHomeConfig,
  saveKidHomeConfig,
  tryLoadKidHomeConfig,
} from './kid-home-config';

/**
 * App-scoped store for the configured kid home screen tiles.
 * Shares in-memory state between `/kid/setup` and `/kid` so the child screen never shows stale
 * selections when `localStorage` is blocked or full, while persisting opportunistically.
 */
@Injectable({ providedIn: 'root' })
export class KidHomeStore {
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  private readonly state = signal<KidHomeConfig>(loadKidHomeConfig());
  private readonly _saveFailed = signal(false);

  readonly config = this.state.asReadonly();
  readonly tiles = computed(() => this.state().tiles);
  readonly saveFailed = this._saveFailed.asReadonly();

  constructor() {
    const win = this.document.defaultView;
    if (win) {
      const onStorage = (event: StorageEvent) => {
        if (event.key === null || event.key === KID_HOME_STORAGE_KEY) {
          this.reloadFromStorage();
        }
      };
      win.addEventListener('storage', onStorage);
      this.destroyRef.onDestroy(() => {
        win.removeEventListener('storage', onStorage);
      });
    }
  }

  /** Updates in-memory state immediately and persists opportunistically to `localStorage`. */
  setTiles(tiles: readonly KidTileConfig[]): boolean {
    const clean = parseKidHomeConfig({ tiles });
    this.state.set(clean);
    const saved = saveKidHomeConfig(clean);
    this._saveFailed.set(!saved);
    return saved;
  }

  /**
   * Persists first and changes the in-memory tiles only when the write succeeded, so a failure
   * leaves the screen (and any dialog that reads it) exactly as it was and the caller can retry.
   * Use it where a failed save must not look like a saved one; {@link setTiles} keeps the screen
   * working in memory instead.
   */
  saveTiles(tiles: readonly KidTileConfig[]): boolean {
    const clean = parseKidHomeConfig({ tiles });
    if (!saveKidHomeConfig(clean)) return false;
    this.state.set(clean);
    this._saveFailed.set(false);
    return true;
  }

  /** Syncs from `localStorage` when available, without clobbering in-memory state if blocked. */
  reloadFromStorage(): void {
    const loaded = tryLoadKidHomeConfig();
    if (loaded !== null) {
      this.state.set(loaded);
      this._saveFailed.set(false);
    }
  }
}
