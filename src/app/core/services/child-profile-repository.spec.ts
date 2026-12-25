import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../db';
import type { ChildProfile } from '../models';
import { BoardConflictError, BoardRepository } from './board-repository';
import { ChildProfileRepository } from './child-profile-repository';
import { StoryConflictError, StoryRepository } from './story-repository';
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
    const savedBoard = await boards.get(board.id);
    const savedStory = await stories.get(story.id);
    expect(savedBoard?.style).toEqual(board.style);
    expect(savedBoard?.childProfileId).toBeUndefined();
    expect(savedBoard?.updatedAt).toBeGreaterThan(board.updatedAt);
    expect(savedStory?.childProfileId).toBeUndefined();
    expect(savedStory?.updatedAt).toBeGreaterThan(story.updatedAt);

    // A stale editor tab holding the pre-delete revision cannot restore the deleted childProfileId.
    await expect(
      boards.save({ ...board, title: 'Оновлена дошка' }, board.updatedAt),
    ).rejects.toBeInstanceOf(BoardConflictError);
    await expect(
      stories.save({ ...story, title: 'Оновлена історія' }, story.updatedAt),
    ).rejects.toBeInstanceOf(StoryConflictError);
    expect((await boards.get(board.id))?.childProfileId).toBeUndefined();
    expect((await stories.get(story.id))?.childProfileId).toBeUndefined();
  });

  it('brings a deleted profile back with its boards and stories', async () => {
    const profile = await repo.create(details);
    const other = await repo.create({ ...details, displayName: 'Аня' });
    await db.childProfiles.update(profile.id, { favouriteRewardSymbolIds: ['gone'] });
    const boards = TestBed.inject(BoardRepository);
    const stories = TestBed.inject(StoryRepository);
    const mine = { childProfileId: profile.id };
    const [kept, moved, removed] = [
      await boards.create('choice', mine),
      await boards.create('choice', mine),
      await boards.create('choice', mine),
    ];
    const free = await boards.create('choice');
    const story = await stories.create(mine);
    const undo = (await repo.delete(profile.id))!;
    await db.boards.update(moved.id, { childProfileId: other.id });
    await db.boards.delete(removed.id);
    const before = (await boards.get(kept.id))!.updatedAt;

    expect(await undo()).toBe(true);
    expect(await db.childProfiles.get(profile.id)).toEqual(profile);
    expect((await boards.get(kept.id))?.childProfileId).toBe(profile.id);
    expect((await boards.get(kept.id))!.updatedAt).toBeGreaterThan(before);
    expect((await stories.get(story.id))?.childProfileId).toBe(profile.id);
    expect((await boards.get(moved.id))?.childProfileId).toBe(other.id);
    expect((await boards.get(free.id))?.childProfileId).toBeUndefined();
    expect(await db.boards.count()).toBe(3);

    // Back already: nothing is written over.
    expect(await undo()).toBe(false);
    expect(await repo.delete('no-such')).toBeUndefined();
  });
});
