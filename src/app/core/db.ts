import Dexie, { type EntityTable } from 'dexie';
import type { AppSettings, Board, ChildProfile, Story, SymbolRecord } from './models';
import type { RecordingRecord } from './recording';
import type { Scale } from './scale';
import type { TalkBoard } from './talk-board';

/** Single IndexedDB database for the whole app. Bump the version when the schema changes. */
export class AppDb extends Dexie {
  symbols!: EntityTable<SymbolRecord, 'id'>;
  boards!: EntityTable<Board, 'id'>;
  stories!: EntityTable<Story, 'id'>;
  talkBoards!: EntityTable<TalkBoard, 'id'>;
  scales!: EntityTable<Scale, 'id'>;
  childProfiles!: EntityTable<ChildProfile, 'id'>;
  settings!: EntityTable<AppSettings, 'id'>;
  recordings!: EntityTable<RecordingRecord, 'id'>;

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
    this.version(4).stores({ scales: 'id, updatedAt' });
    // Teacher voice recordings (blobs), referenced by id from talk cells and scale levels.
    this.version(5).stores({ recordings: 'id, createdAt' });
  }
}

export const db = new AppDb();
