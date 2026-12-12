import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import type { Story, StoryPage, SymbolRecord } from '../models';
import { APP_DB } from './app-db';
import { newId } from './record-utils';
import { SettingsService } from './settings.service';

export class StoryDeletedError extends Error {}
export class StoryConflictError extends Error {}

const DEFAULT_STORY_TITLE = 'Нова соціальна історія';
const MAX_PAGE_SYMBOLS = 2;

export function emptyStoryPage(): StoryPage {
  return { symbolIds: [], text: '' };
}

function clonePages(pages: readonly StoryPage[]): StoryPage[] {
  return pages.map((page) => ({
    symbolIds: page.symbolIds.filter(Boolean).slice(0, MAX_PAGE_SYMBOLS),
    text: page.text,
  }));
}

export function storyUsesSymbol(story: Story, symbolId: string): boolean {
  return story.pages.some((page) => page.symbolIds.includes(symbolId));
}

export function clearStorySymbol(story: Story, symbolId: string, now: number): Story {
  return {
    ...story,
    pages: story.pages.map((page) => ({
      ...page,
      symbolIds: page.symbolIds.filter((id) => id !== symbolId),
    })),
    updatedAt: Math.max(now, story.updatedAt + 1),
  };
}

@Injectable({ providedIn: 'root' })
export class StoryRepository {
  private readonly db = inject(APP_DB);
  private readonly settings = inject(SettingsService);
  readonly stories = liveQuery(() => this.list());

  async create(
    {
      childProfileId,
      ensureSymbols,
    }: { childProfileId?: string; ensureSymbols?: readonly SymbolRecord[] } = {},
    /** Fills the new story before it is stored, so a half-made story is never saved. */
    customize?: (story: Story) => Story,
  ): Promise<Story> {
    const { fontFamily, letterCase } = await this.settings.load();
    const now = Date.now();
    let story: Story = {
      id: newId(),
      title: DEFAULT_STORY_TITLE,
      pages: [emptyStoryPage()],
      style: {
        fontSize: 'L',
        letterCase,
        fontFamily,
      },
      createdAt: now,
      updatedAt: now,
    };

    const { stories, childProfiles, symbols } = this.db;
    await this.db.transaction('rw', stories, childProfiles, symbols, async () => {
      if (childProfileId) {
        const profile = await childProfiles.get(childProfileId);
        if (!profile) throw new Error('Профіль не знайдено.');
        story.childProfileId = profile.id;
      }
      if (customize) story = customize(story);
      const title = story.title.trim();
      if (!title) throw new Error('Введіть назву історії.');
      story = {
        ...story,
        title,
        pages: story.pages.length ? clonePages(story.pages) : [emptyStoryPage()],
        style: { ...story.style },
      };
      if (ensureSymbols !== undefined) {
        const referencedIds = [
          ...new Set(story.pages.flatMap((page) => page.symbolIds).filter(Boolean)),
        ];
        if (referencedIds.length) {
          const fallbackById = new Map(ensureSymbols.map((record) => [record.id, record]));
          const existing = await symbols.bulkGet(referencedIds);
          const toRestore: SymbolRecord[] = [];
          for (let i = 0; i < referencedIds.length; i++) {
            if (existing[i]) continue;
            const fallback = fallbackById.get(referencedIds[i]);
            if (!fallback) {
              throw new Error('Один із символів історії було видалено. Спробуйте ще раз.');
            }
            toRestore.push(fallback);
          }
          if (toRestore.length) {
            await symbols.bulkPut(toRestore);
          }
        }
      }
      await stories.add(story);
    });
    return story;
  }

  async get(id: string): Promise<Story | undefined> {
    return this.db.stories.get(id);
  }

  async list(): Promise<Story[]> {
    return this.db.stories.orderBy('updatedAt').reverse().toArray();
  }

  async save(story: Story, expectedUpdatedAt = story.updatedAt): Promise<Story> {
    const title = story.title.trim();
    if (!title) throw new Error('Введіть назву історії.');
    const pages = story.pages.length ? clonePages(story.pages) : [emptyStoryPage()];
    return this.update(story.id, (stored) => {
      if (stored.updatedAt !== expectedUpdatedAt) throw new StoryConflictError();
      return {
        ...story,
        title,
        pages,
        style: { ...story.style },
      };
    });
  }

  async duplicate(id: string): Promise<Story> {
    return this.db.transaction('rw', this.db.stories, async () => this.duplicateInTransaction(id));
  }

  private async duplicateInTransaction(id: string): Promise<Story> {
    const story = await this.requireStory(id);
    const now = Date.now();
    const copy: Story = {
      ...story,
      id: newId(),
      title: story.title.trimEnd().replace(/(?:\s+\(копія\))+$/, '') + ' (копія)',
      pages: clonePages(story.pages),
      style: { ...story.style },
      createdAt: now,
      updatedAt: now,
    };
    await this.db.stories.add(copy);
    return copy;
  }

  async rename(id: string, title: string): Promise<Story> {
    return this.db.transaction('rw', this.db.stories, this.db.symbols, async () => {
      const story = await this.requireStory(id);
      return this.save({ ...story, title });
    });
  }

  async delete(id: string): Promise<void> {
    await this.db.stories.delete(id);
  }

  /** Number of stories that show this symbol on any page. */
  async countStoriesUsingSymbol(symbolId: string): Promise<number> {
    return this.db.stories.filter((story) => storyUsesSymbol(story, symbolId)).count();
  }

  /** Clears every reference to the symbol across all stories. Returns how many stories changed. */
  async removeSymbolReferences(symbolId: string): Promise<number> {
    return this.db.transaction('rw', this.db.stories, async () => {
      const affected = await this.db.stories
        .filter((story) => storyUsesSymbol(story, symbolId))
        .toArray();
      const now = Date.now();
      for (const story of affected) {
        await this.db.stories.put(clearStorySymbol(story, symbolId, now));
      }
      return affected.length;
    });
  }

  private update(id: string, patch: (stored: Story) => Story): Promise<Story> {
    return this.db.transaction('rw', this.db.stories, this.db.symbols, async () => {
      const stored = await this.requireStory(id);
      const next = patch(stored);
      // An editor (e.g. after undo) may re-introduce a picture deleted in another tab
      // since it was last saved. Drop such references instead of storing dangling ids.
      const known = new Set(stored.pages.flatMap((page) => page.symbolIds));
      const added = [
        ...new Set(next.pages.flatMap((page) => page.symbolIds).filter((key) => !known.has(key))),
      ];
      const present = await this.db.symbols.bulkGet(added);
      const gone = new Set(added.filter((_, index) => !present[index]));
      const saved: Story = {
        ...next,
        pages: gone.size
          ? next.pages.map((page) => ({
              ...page,
              symbolIds: page.symbolIds.filter((key) => !gone.has(key)),
            }))
          : next.pages,
        updatedAt: Math.max(Date.now(), stored.updatedAt + 1),
      };
      await this.db.stories.put(saved);
      return saved;
    });
  }

  private async requireStory(id: string): Promise<Story> {
    const story = await this.get(id);
    if (!story) throw new StoryDeletedError('Історію не знайдено.');
    return story;
  }
}
