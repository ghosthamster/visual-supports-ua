import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import { stampedAside } from '../content-edit';
import type { ChildProfile } from '../models';
import { APP_DB } from './app-db';
import { newId } from './record-utils';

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

  async delete(id: string): Promise<void> {
    const { boards, stories, childProfiles } = this.db;
    const now = Date.now();
    await this.db.transaction('rw', boards, stories, childProfiles, async () => {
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
    });
  }
}
