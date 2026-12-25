import Dexie, { type EntityTable } from 'dexie';
import type { KeyringSet } from './keyring';
import type { AppSettings, Board, ChildProfile, Story, SymbolRecord } from './models';
import type { Passport } from './passport';
import type { RecordingRecord } from './recording';
import type { Scale } from './scale';
import type { TalkBoard } from './talk-board';
import type { Worksheet } from './worksheet';

interface VoiceClip {
  file: string;
  blob: Blob;
}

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
  passports!: EntityTable<Passport, 'id'>;
  voiceClips!: EntityTable<VoiceClip, 'file'>;
  keyringSets!: EntityTable<KeyringSet, 'id'>;
  worksheets!: EntityTable<Worksheet, 'id'>;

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
    // «Паспорт дитини»: printable profiles of a child. Existing tables are untouched.
    this.version(6).stores({ passports: 'id, updatedAt' });
    // «Картки на брелок»: printable keyring card sets. Existing tables are untouched.
    this.version(7).stores({ keyringSets: 'id, updatedAt' });
    this.version(8).stores({ voiceClips: 'file' });
    // «Мої завдання»: worksheets saved under a name. Existing tables are untouched.
    this.version(9).stores({ worksheets: 'id, updatedAt' });
  }
}

export const db = new AppDb();
