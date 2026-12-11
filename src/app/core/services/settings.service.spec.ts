import { TestBed } from '@angular/core/testing';
import { setupTestDb } from './test-db';
import { ARASAAC_ATTRIBUTION } from '../models';
import { SettingsService } from './settings.service';

describe('SettingsService', () => {
  it('loads fresh defaults and persists typography and appearance settings', async () => {
    const db = setupTestDb();
    try {
      const service = TestBed.inject(SettingsService);
      const settings = await service.load();
      expect(settings).toEqual({
        id: 'app',
        fontFamily: 'Nunito',
        letterCase: 'asTyped',
        labelPosition: 'below',
        pageMarginMm: 10,
        attributionText: ARASAAC_ATTRIBUTION,
      });
      settings.hair = 'black';
      settings.letterCase = 'upper';
      expect((await service.load()).letterCase).toBe('asTyped');
      await service.save(settings);
      expect(await service.load()).toEqual(settings);
    } finally {
      await db.delete();
    }
  });
});
