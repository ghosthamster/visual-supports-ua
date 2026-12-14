import { inject, Injectable, signal } from '@angular/core';
import { defaultNumiconSettings, normalizeNumiconSettings, type NumiconSettings } from '../numicon';
import { APP_DB } from './app-db';
import { DEFAULT_SETTINGS } from './settings.service';

/**
 * The teacher's Numicon set: piece colours, how many of each piece she owns, and the printed
 * size. Stored with the app settings, so it travels in backups.
 */
@Injectable({ providedIn: 'root' })
export class NumiconSettingsService {
  private readonly db = inject(APP_DB);
  private readonly state = signal<NumiconSettings>(defaultNumiconSettings());
  private readonly ready = signal(false);
  /** The current set; the defaults until the stored one has loaded. */
  readonly settings = this.state.asReadonly();
  readonly loaded = this.ready.asReadonly();

  constructor() {
    void this.reload();
  }

  /** Re-reads the stored set, e.g. when a page opens after a backup was restored. */
  async reload(): Promise<NumiconSettings> {
    try {
      const stored = await this.db.settings.get('app');
      this.state.set(normalizeNumiconSettings(stored?.numicon));
    } catch {
      // Storage unavailable (private mode, blocked IndexedDB): keep the defaults.
    } finally {
      this.ready.set(true);
    }
    return this.state();
  }

  async save(value: NumiconSettings): Promise<void> {
    const next = normalizeNumiconSettings(value);
    await this.db.transaction('rw', this.db.settings, async () => {
      const stored = await this.db.settings.get('app');
      // No general settings saved yet: store the defaults with it, so a backup stays valid.
      await this.db.settings.put({ ...(stored ?? DEFAULT_SETTINGS), numicon: next });
    });
    this.state.set(next);
  }
}
