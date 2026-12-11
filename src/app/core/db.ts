import Dexie, { type EntityTable } from 'dexie';
import type { AppSettings, Board, ChildProfile, SymbolRecord } from './models';

/** Single IndexedDB database for the whole app. Bump the version when the schema changes. */
export class AppDb extends Dexie {
  symbols!: EntityTable<SymbolRecord, 'id'>;
  boards!: EntityTable<Board, 'id'>;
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
  }
}

export const db = new AppDb();
