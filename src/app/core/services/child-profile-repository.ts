import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import { type DatedItem, stampedAside } from '../content-edit';
import type { ChildProfile } from '../models';
import { APP_DB } from './app-db';
import { newId } from './record-utils';
import type { UndoDelete } from './undo-delete';

export type ProfileDetails = Pick<
  ChildProfile,
  'displayName' | 'boardColor' | 'preferredSymbolSize'
>;

function details(profile: ProfileDetails): ProfileDetails {
  const displayName = profile.displayName.trim();
  if (!displayName) throw new Error('Введіть ім’я або псевдонім.');
  return {
    displayName,
    boardColor: profile.boardColor,
    preferredSymbolSize: profile.preferredSymbolSize,
  };
}

@Injectable({ providedIn: 'root' })
export class ChildProfileRepository {
  private readonly db = inject(APP_DB);
  readonly profiles = liveQuery(async () => {
    const profiles = await this.db.childProfiles.toArray();
    return profiles.sort((a, b) => a.displayName.localeCompare(b.displayName, 'uk'));
  });

  async create(input: ProfileDetails): Promise<ChildProfile> {
    const profile = { ...details(input), id: newId(), favouriteRewardSymbolIds: [] };
    await this.db.childProfiles.add(profile);
    return profile;
  }

  async update(id: string, input: ProfileDetails): Promise<void> {
    if (!(await this.db.childProfiles.update(id, details(input)))) {
      throw new Error('Профіль не знайдено.');
    }
  }

  /**
   * The child's boards and stories stay, without the child. Returns the way back (see
   * {@link UndoDelete}), which also gives them their child again.
   */
  async delete(id: string): Promise<UndoDelete | undefined> {
    const { boards, stories, childProfiles } = this.db;
    const now = Date.now();
    return this.db.transaction('rw', boards, stories, childProfiles, async () => {
      const profile = await childProfiles.get(id);
      const owned = {
        boards: await boards.where('childProfileId').equals(id).primaryKeys(),
        stories: await stories.where('childProfileId').equals(id).primaryKeys(),
      };
      await boards
        .where('childProfileId')
        .equals(id)
        .modify((board, ref) => {
          const next = { ...board };
          delete next.childProfileId;
          ref.value = stampedAside(board, next, Math.max(now, board.updatedAt + 1));
        });
      await stories
        .where('childProfileId')
        .equals(id)
        .modify((story, ref) => {
          const next = { ...story };
          delete next.childProfileId;
          ref.value = stampedAside(story, next, Math.max(now, story.updatedAt + 1));
        });
      await childProfiles.delete(id);
      return profile && (() => this.restore(profile, owned));
    });
  }

  private restore(
    profile: ChildProfile,
    owned: { boards: string[]; stories: string[] },
  ): Promise<boolean> {
    const { boards, stories, childProfiles, symbols } = this.db;
    const now = Date.now();
    /** The item with its child again, unless it got another one meanwhile. */
    const giveBack = <T extends DatedItem & { childProfileId?: string }>(item: T): T =>
      item.childProfileId
        ? item
        : stampedAside(
            item,
            { ...item, childProfileId: profile.id },
            Math.max(now, item.updatedAt + 1),
          );
    return this.db.transaction('rw', boards, stories, childProfiles, symbols, async () => {
      // Already back, from another tab or a backup: that one may be newer.
      if (await childProfiles.get(profile.id)) return false;
      const rewards = await symbols.bulkGet(profile.favouriteRewardSymbolIds);
      await childProfiles.add({
        ...profile,
        favouriteRewardSymbolIds: profile.favouriteRewardSymbolIds.filter((_, i) => rewards[i]),
      });
      await boards
        .where('id')
        .anyOf(owned.boards)
        .modify((board, ref) => {
          ref.value = giveBack(board);
        });
      await stories
        .where('id')
        .anyOf(owned.stories)
        .modify((story, ref) => {
          ref.value = giveBack(story);
        });
      return true;
    });
  }
}
