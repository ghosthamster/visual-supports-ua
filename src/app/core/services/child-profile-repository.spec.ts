import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../db';
import type { ChildProfile } from '../models';
import { BoardRepository } from './board-repository';
import { ChildProfileRepository } from './child-profile-repository';
import { StoryRepository } from './story-repository';
import { setupTestDb } from './test-db';

describe('ChildProfileRepository', () => {
  let db: AppDb;
  let repo: ChildProfileRepository;
  const details = {
    displayName: '  Лев  ',
    boardColor: '#aaeecc',
    preferredSymbolSize: 'L' as const,
  };

  beforeEach(() => {
    db = setupTestDb();
    repo = TestBed.inject(ChildProfileRepository);
  });
  afterEach(async () => {
    await db.delete();
  });

  it('publishes sorted profiles and preserves rewards on edit', async () => {
    let current: ChildProfile[] = [];
    const sub = repo.profiles.subscribe((profiles) => (current = profiles));
    try {
      const first = await repo.create(details);
      expect(first).toMatchObject({ displayName: 'Лев', favouriteRewardSymbolIds: [] });
      const other = await repo.create({ ...details, displayName: 'Аня' });
      await vi.waitFor(() => expect(current).toEqual([other, first]));
      await db.childProfiles.update(first.id, { favouriteRewardSymbolIds: ['star'] });
      await repo.update(first.id, { ...details, displayName: ' Кіт ', preferredSymbolSize: 'XL' });
      await vi.waitFor(() =>
        expect(current[1]).toMatchObject({
          displayName: 'Кіт',
          preferredSymbolSize: 'XL',
          favouriteRewardSymbolIds: ['star'],
        }),
      );
      await repo.delete(first.id);
      await vi.waitFor(() => expect(current).toEqual([other]));
      await expect(repo.update(first.id, details)).rejects.toThrow('Профіль не знайдено');
    } finally {
      sub.unsubscribe();
    }
  });

  it('rejects blank names and detaches boards without changing their appearance', async () => {
    await expect(repo.create({ ...details, displayName: ' ' })).rejects.toThrow('Введіть ім’я');
    const profile = await repo.create(details);
    const boards = TestBed.inject(BoardRepository);
    const stories = TestBed.inject(StoryRepository);
    const board = await boards.create('choice', { childProfileId: profile.id });
    const story = await stories.create({ childProfileId: profile.id });
    await repo.delete(profile.id);
    const saved = await boards.get(board.id);
    expect(saved?.style).toEqual(board.style);
    expect(saved?.childProfileId).toBeUndefined();
    expect((await stories.get(story.id))?.childProfileId).toBeUndefined();
  });
});
