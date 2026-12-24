import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import { stamped, withoutContentEdit } from '../content-edit';
import type { Story, StoryPage, SymbolRecord } from '../models';
import type { PictureSwap } from '../picture-swap';
import { recordingIdsOf, type RecordingRecord } from '../recording';
import { APP_DB } from './app-db';
import { type CopyFor, copyTitleFor, newId } from './record-utils';
import {
  recordingCleanupTables,
  retireRecordings,
  storeDraftRecordings,
} from './recording-cleanup';
import { SettingsService } from './settings.service';
import { deleteWithUndo, type UndoDelete } from './undo-delete';

export class StoryDeletedError extends Error {}
export class StoryConflictError extends Error {}

export interface SaveStoryOptions {
  /** New and undoable clips live in the editor until a saved page references them. */
  drafts?: Map<string, RecordingRecord>;
}

const DEFAULT_STORY_TITLE = 'Нова соціальна історія';
const MAX_PAGE_SYMBOLS = 2;

export function emptyStoryPage(): StoryPage {
  return { symbolIds: [], text: '' };
}

function clonePages(pages: readonly StoryPage[]): StoryPage[] {
  return pages.map((page) => ({
    symbolIds: page.symbolIds.filter(Boolean).slice(0, MAX_PAGE_SYMBOLS),
    text: page.text,
    ...(page.recordingId ? { recordingId: page.recordingId } : {}),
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

/** A page that has the new picture already shows it once. */
export function swapStoryPicture(story: Story, { from, to }: PictureSwap): Story {
  return {
    ...story,
    pages: story.pages.map((page) =>
      page.symbolIds.includes(from)
        ? {
            ...page,
            symbolIds: [...new Set(page.symbolIds.map((id) => (id === from ? to : id)))],
          }
        : page,
    ),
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

  async save(
    story: Story,
    expectedUpdatedAt = story.updatedAt,
    options: SaveStoryOptions = {},
  ): Promise<Story> {
    const title = story.title.trim();
    if (!title) throw new Error('Введіть назву історії.');
    const pages = story.pages.length ? clonePages(story.pages) : [emptyStoryPage()];
    return this.update(
      story.id,
      (stored) => {
        if (stored.updatedAt !== expectedUpdatedAt) throw new StoryConflictError();
        return {
          ...story,
          title,
          pages,
          style: { ...story.style },
        };
      },
      options,
    );
  }

  /** A copy for the same child or another one; the teacher's recordings are shared with it. */
  async duplicate(id: string, copyFor?: CopyFor): Promise<Story> {
    return this.db.transaction('rw', this.db.stories, this.db.childProfiles, () =>
      this.duplicateInTransaction(id, copyFor),
    );
  }

  private async duplicateInTransaction(id: string, copyFor: CopyFor): Promise<Story> {
    const { stories, childProfiles } = this.db;
    const story = await this.requireStory(id);
    if (copyFor && !(await childProfiles.get(copyFor))) throw new Error('Профіль не знайдено.');
    const childProfileId = copyFor === undefined ? story.childProfileId : (copyFor ?? undefined);
    const siblings = await stories
      .filter((other) => other.childProfileId === childProfileId)
      .toArray();
    const now = Date.now();
    const copy: Story = {
      ...withoutContentEdit(story),
      id: newId(),
      title: copyTitleFor(story, childProfileId, siblings),
      pages: clonePages(story.pages),
      style: { ...story.style },
      createdAt: now,
      updatedAt: now,
    };
    if (childProfileId) copy.childProfileId = childProfileId;
    else delete copy.childProfileId;
    await stories.add(copy);
    return copy;
  }

  async rename(id: string, title: string): Promise<Story> {
    return this.db.transaction(
      'rw',
      [...recordingCleanupTables(this.db), this.db.symbols, this.db.childProfiles],
      async () => {
        const story = await this.requireStory(id);
        return this.save({ ...story, title });
      },
    );
  }

  /** Deletes the story with the teacher recordings only it uses; the result brings it back. */
  delete(id: string): Promise<UndoDelete | undefined> {
    return deleteWithUndo(this.db, this.db.stories, id, {
      pictures: (story) => story.pages.flatMap((page) => page.symbolIds),
      clearPicture: clearStorySymbol,
      recordings: {
        ids: (story) => recordingIdsOf(story.pages),
        map: (story, change) => ({ ...story, pages: story.pages.map(change) }),
      },
    });
  }

  /**
   * Writes the patched story. Recordings the stored revision used and this one no longer does
   * are deleted in the same transaction unless another owner still uses them. Keep the undo
   * copy in memory: closing a browser tab need not run the editor's destroy hook.
   */
  private update(
    id: string,
    patch: (stored: Story) => Story,
    options: SaveStoryOptions = {},
  ): Promise<Story> {
    const { symbols, childProfiles } = this.db;
    return this.db.transaction(
      'rw',
      [...recordingCleanupTables(this.db), symbols, childProfiles],
      async () => {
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
        // Likewise for a recording that another owner's clean-up deleted since the last save.
        const clips = recordingIdsOf(next.pages);
        const lostClips = await storeDraftRecordings(this.db, clips, options.drafts);
        const saved: Story = stamped(stored, {
          ...next,
          pages:
            gone.size || lostClips.size
              ? next.pages.map((page) => {
                  const { recordingId, ...rest } = page;
                  return {
                    ...rest,
                    symbolIds: page.symbolIds.filter((key) => !gone.has(key)),
                    ...(recordingId && !lostClips.has(recordingId) ? { recordingId } : {}),
                  };
                })
              : next.pages,
        });
        // The child may have been deleted in another tab since the editor opened.
        if (saved.childProfileId && !(await childProfiles.get(saved.childProfileId))) {
          delete saved.childProfileId;
        }
        await this.db.stories.put(saved);
        const removed = recordingIdsOf(stored.pages).filter((clip) => !clips.includes(clip));
        await retireRecordings(this.db, removed, options.drafts);
        return saved;
      },
    );
  }

  private async requireStory(id: string): Promise<Story> {
    const story = await this.get(id);
    if (!story) throw new StoryDeletedError('Історію не знайдено.');
    return story;
  }
}
