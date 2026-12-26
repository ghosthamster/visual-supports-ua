import { inject, Injectable } from '@angular/core';
import { ARASAAC_ATTRIBUTION, type AppSettings } from '../models';
import { APP_DB } from './app-db';

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'app',
  fontFamily: 'Nunito',
  letterCase: 'asTyped',
  labelPosition: 'below',
  pageMarginMm: 10,
  attributionText: ARASAAC_ATTRIBUTION,
};

/** A ready item is shown without the storage, so one that does not answer delays it only so long. */
const READY_ITEM_WAIT_MS = 1_000;

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly db = inject(APP_DB);

  async load(): Promise<AppSettings> {
    return { ...DEFAULT_SETTINGS, ...(await this.db.settings.get('app')) };
  }

  /** For showing a ready item without a copy: the default settings when the storage does not work. */
  async loadForReadyItem(): Promise<AppSettings> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settings = await Promise.race([
      this.load().catch(() => DEFAULT_SETTINGS),
      new Promise<AppSettings>((resolve) => {
        timer = setTimeout(() => resolve(DEFAULT_SETTINGS), READY_ITEM_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
    return settings;
  }

  /**
   * Saves the general settings. Values with their own owner are kept as stored, so an older copy of
   * the form never overwrites them: the number-shape set (NumberShapeSettingsService) and the shelter
   * pack's pointers (ShelterPackService).
   */
  async save(settings: AppSettings): Promise<void> {
    await this.db.transaction('rw', this.db.settings, async () => {
      const stored = await this.db.settings.get('app');
      const rest: AppSettings = { ...settings };
      delete rest.numberShapes;
      delete rest.shelterPack;
      await this.db.settings.put({
        ...rest,
        ...(stored?.numberShapes ? { numberShapes: stored.numberShapes } : {}),
        ...(stored?.shelterPack ? { shelterPack: stored.shelterPack } : {}),
      });
    });
  }
}
