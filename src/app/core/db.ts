import type { TalkBoard } from './talk-board';
import Dexie, { type EntityTable } from 'dexie';
import type { AppSettings, Board, ChildProfile, Story, SymbolRecord } from './models';

/** Single IndexedDB database for the whole app. Bump the version when the schema changes. */
export class AppDb extends Dexie {
  symbols!: EntityTable<SymbolRecord, 'id'>;
  talkBoards!: EntityTable<TalkBoard, 'id'>;
  boards!: EntityTable<Board, 'id'>;
  stories!: EntityTable<Story, 'id'>;
  childProfiles!: EntityTable<ChildProfile, 'id'>;
  settings!: EntityTable<AppSettings, 'id'>;

  constructor(name = 'visual-supports-ua') {
    super(name);
    this.version(1).stores({
      symbols: 'id, source, labelUk, *keywords, favourite, lastUsedAt',
      boards: 'id, type, updatedAt, childProfileId',
      childProfiles: 'id',
      settings: 'id',
    });
    this.version(2).stores({
      symbols: 'id, source, labelUk, *keywords, favourite, lastUsedAt',
      boards: 'id, type, updatedAt, childProfileId',
      stories: 'id, updatedAt, childProfileId',
      childProfiles: 'id',
      settings: 'id',
    });
    this.version(3).stores({ talkBoards: 'id, updatedAt' });
  }
}

export const db = new AppDb();
