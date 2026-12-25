import { ChildProfileRepository } from './child-profile-repository';
import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../db';
import type { Story } from '../models';
import { SettingsService } from './settings.service';
import {
  clearStorySymbol,
  StoryConflictError,
  StoryDeletedError,
  StoryRepository,
  storyUsesSymbol,
} from './story-repository';
import { setupTestDb } from './test-db';

describe('StoryRepository', () => {
  let db: AppDb;
  let repo: StoryRepository;

  beforeEach(() => {
    db = setupTestDb();
    repo = TestBed.inject(StoryRepository);
  });

  afterEach(async () => {
    await db.delete();
  });

  it('creates a default story using current typography settings', async () => {
    const settings = TestBed.inject(SettingsService);
    await settings.save({ ...(await settings.load()), fontFamily: 'Andika', letterCase: 'upper' });

    const story = await repo.create();
    expect(story.title).toBe('Нова соціальна історія');
    expect(story.pages).toEqual([{ symbolIds: [], text: '' }]);
    expect(story.style).toEqual({ fontSize: 'L', letterCase: 'upper', fontFamily: 'Andika' });
    expect(await repo.get(story.id)).toEqual(story);
  });

  it('links a valid child profile and rejects a missing one', async () => {
    await db.childProfiles.add({
      id: 'p1',
      displayName: 'Максим',
      favouriteRewardSymbolIds: [],
      preferredSymbolSize: 'L',
      boardColor: '#ffffff',
    });

    const story = await repo.create({ childProfileId: 'p1' });
    expect(story.childProfileId).toBe('p1');
    await expect(repo.create({ childProfileId: 'missing' })).rejects.toThrow('Профіль');
    expect(await repo.list()).toHaveLength(1);
  });

  it('does not re-introduce a picture deleted elsewhere since the last save', async () => {
    await db.symbols.bulkAdd([
      { id: 'keep', source: 'arasaac', sourceId: '1', labelUk: 'a', keywords: [], attribution: '' },
    ]);
    const story = await repo.create({}, (draft) => ({
      ...draft,
      pages: [{ symbolIds: ['keep'], text: 'Текст' }],
    }));
    // Undo in the editor brings back 'gone', which another tab deleted meanwhile.
    const saved = await repo.save({
      ...story,
      pages: [{ symbolIds: ['gone', 'keep'], text: 'Текст' }],
    });
    expect(saved.pages[0].symbolIds).toEqual(['keep']);
    expect((await repo.get(story.id))!.pages[0].symbolIds).toEqual(['keep']);
  });

  it('copies a story for another child or for nobody', async () => {
    const profiles = TestBed.inject(ChildProfileRepository);
    const sonia = await profiles.create({
      displayName: 'Соня',
      boardColor: '#ffffff',
      preferredSymbolSize: 'M',
    });
    const story = await repo.create();
    const copy = await repo.duplicate(story.id, sonia.id);
    expect(copy).toMatchObject({ title: story.title, childProfileId: sonia.id });
    const free = await repo.duplicate(copy.id, null);
    expect(free).not.toHaveProperty('childProfileId');
    expect(free.title).toBe(story.title + ' (копія)');
    await expect(repo.duplicate(story.id, 'gone')).rejects.toThrow('Профіль');
    const before = await repo.list();
    await expect(repo.duplicateForEach(story.id, [sonia.id, 'gone'])).rejects.toThrow('Профіль');
    expect(await repo.list()).toEqual(before);
    const lev = await profiles.create({
      displayName: 'Лев',
      boardColor: '#ffffff',
      preferredSymbolSize: 'M',
    });
    const both = await repo.duplicateForEach(story.id, [lev.id, sonia.id]);
    expect(both.map(({ title, childProfileId }) => [title, childProfileId])).toEqual([
      [story.title, lev.id],
      [story.title + ' (копія)', sonia.id],
    ]);
  });

  it('lists newest first, duplicates independently, renames, and deletes', async () => {
    const original = await repo.create({}, (story) => ({
      ...story,
      title: 'Я мию руки',
      pages: [{ symbolIds: ['arasaac:8975'], text: 'Я мию руки з милом.' }],
    }));

    const copy = await repo.duplicate(original.id);
    expect(copy.id).not.toBe(original.id);
    expect(copy.title).toBe('Я мию руки (копія)');
    expect(copy.pages).toEqual(original.pages);

    // Repeating duplicate keeps a single copy suffix.
    expect((await repo.duplicate(copy.id)).title).toBe('Я мию руки (копія)');

    copy.pages[0].text = 'Оновлений текст.';
    const saved = await repo.save(copy);
    expect(saved.updatedAt).toBeGreaterThan(copy.updatedAt);
    expect((await repo.get(original.id))?.pages[0].text).toBe('Я мию руки з милом.');

    const renamed = await repo.rename(copy.id, '  Чисті руки  ');
    expect(renamed.title).toBe('Чисті руки');
    expect((await repo.list())[0].id).toBe(copy.id);

    await repo.delete(copy.id);
    expect(await repo.get(copy.id)).toBeUndefined();
    await expect(repo.rename(copy.id, 'Нова')).rejects.toBeInstanceOf(StoryDeletedError);
  });

  it('rejects blank titles, stale saves, and deleted stories', async () => {
    const story = await repo.create();
    await expect(repo.save({ ...story, title: '   ' })).rejects.toThrow('Введіть назву історії.');
    await expect(repo.rename(story.id, '')).rejects.toThrow('Введіть назву історії.');

    const updated = await repo.rename(story.id, 'Перша назва');
    await expect(
      repo.save({ ...story, title: 'Застаріла' }, story.updatedAt),
    ).rejects.toBeInstanceOf(StoryConflictError);
    expect((await repo.get(story.id))?.title).toBe('Перша назва');

    await repo.delete(story.id);
    await expect(repo.save({ ...updated, title: 'Після видалення' })).rejects.toBeInstanceOf(
      StoryDeletedError,
    );
  });

  it('clamps page symbols to 2 and guarantees at least one page on save', async () => {
    const story = await repo.create({}, (s) => ({
      ...s,
      pages: [{ symbolIds: ['a', 'b', 'c'], text: 'Три символи' }],
    }));
    expect(story.pages[0].symbolIds).toEqual(['a', 'b']);

    const emptied = await repo.save({ ...story, pages: [] });
    expect(emptied.pages).toEqual([{ symbolIds: [], text: '' }]);
  });

  it('stores customised stories atomically and rolls back when customising fails', async () => {
    await expect(
      repo.create({}, () => {
        throw new Error('broken template');
      }),
    ).rejects.toThrow('broken template');
    expect(await db.stories.count()).toBe(0);
  });

  it('publishes live story list updates', async () => {
    const seen: Story[][] = [];
    const sub = repo.stories.subscribe((stories) => seen.push(stories));
    try {
      await vi.waitFor(() => expect(seen).toEqual([[]]));
      const story = await repo.create();
      await vi.waitFor(() => expect(seen.at(-1)).toEqual([story]));
      await repo.delete(story.id);
      await vi.waitFor(() => expect(seen.at(-1)).toEqual([]));
    } finally {
      sub.unsubscribe();
    }
  });

  it('sees and clears symbol references on every page of a story', async () => {
    const first = await repo.create({}, (story) => ({
      ...story,
      pages: [
        { symbolIds: ['arasaac:1', 'arasaac:2'], text: 'Один' },
        { symbolIds: ['arasaac:1'], text: 'Два' },
      ],
    }));
    const second = await repo.create({}, (story) => ({
      ...story,
      pages: [{ symbolIds: ['arasaac:2'], text: 'Інша' }],
    }));

    expect(storyUsesSymbol(first, 'arasaac:1')).toBe(true);
    expect(storyUsesSymbol(second, 'arasaac:1')).toBe(false);

    const cleaned = clearStorySymbol(first, 'arasaac:1', 0);
    expect(cleaned.pages).toEqual([
      { symbolIds: ['arasaac:2'], text: 'Один' },
      { symbolIds: [], text: 'Два' },
    ]);
    expect(cleaned.updatedAt).toBeGreaterThan(first.updatedAt);
    expect(storyUsesSymbol(cleaned, 'arasaac:1')).toBe(false);
  });
});
