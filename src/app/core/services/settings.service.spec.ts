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

describe('SettingsService and the values it does not own', () => {
  it('keeps the shelter pack and the number shapes when the general form is saved', async () => {
    const db = setupTestDb();
    try {
      const service = TestBed.inject(SettingsService);
      const settings = await service.load();
      await db.settings.put({
        ...settings,
        shelterPack: { boardId: 'b', storyIds: ['', 's'] },
        numberShapes: { colors: { 1: '#112233' } } as never,
      });
      await service.save({ ...settings, letterCase: 'lower' });
      const stored = await db.settings.get('app');
      expect(stored?.shelterPack).toEqual({ boardId: 'b', storyIds: ['', 's'] });
      expect(stored?.numberShapes).toEqual({ colors: { 1: '#112233' } });
      expect(stored?.letterCase).toBe('lower');
    } finally {
      await db.delete();
    }
  });

  it('stores no pack of its own when none was ever made', async () => {
    const db = setupTestDb();
    try {
      const service = TestBed.inject(SettingsService);
      await service.save(await service.load());
      expect((await db.settings.get('app'))?.shelterPack).toBeUndefined();
    } finally {
      await db.delete();
    }
  });
});
