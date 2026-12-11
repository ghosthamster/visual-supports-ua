import { inject, Injectable } from '@angular/core';
import { ARASAAC_ATTRIBUTION, type AppSettings } from '../models';
import { APP_DB } from './app-db';

const DEFAULT_SETTINGS: AppSettings = {
  id: 'app',
  fontFamily: 'Nunito',
  letterCase: 'asTyped',
  labelPosition: 'below',
  pageMarginMm: 10,
  attributionText: ARASAAC_ATTRIBUTION,
};

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly db = inject(APP_DB);

  async load(): Promise<AppSettings> {
    return { ...DEFAULT_SETTINGS, ...(await this.db.settings.get('app')) };
  }

  async save(settings: AppSettings): Promise<void> {
    await this.db.settings.put(settings);
  }
}
