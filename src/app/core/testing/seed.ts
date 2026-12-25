import { TestBed } from '@angular/core/testing';
import type { AppDb } from '../db';
import {
  ARASAAC_ATTRIBUTION,
  BACKUP_SCHEMA_VERSION,
  type BackupFile,
  type SymbolRecord,
} from '../models';
import { defaultScaleLevels } from '../scale';
import { BoardRepository } from '../services/board-repository';
import { ChildProfileRepository } from '../services/child-profile-repository';
import { KeyringRepository } from '../services/keyring-repository';
import { PassportRepository } from '../services/passport-repository';
import { RecordingRepository } from '../services/recording-repository';
import { ScaleRepository } from '../services/scale-repository';
import { StoryRepository } from '../services/story-repository';
import { TalkBoardRepository } from '../services/talk-board-repository';
import { WorksheetRepository } from '../services/worksheet-repository';
import { imageBlob } from './image-fixtures';

/**
 * Test-only helpers that build a database in which every kind of record refers to a library
 * photo, a starter pictogram, a child profile and teacher recordings. They need no test-runner
 * globals so the app's type check can compile this file.
 */

/** The library photo every owner refers to. */
export const PHOTO_ID = 'photo:p';
/** A second symbol (a starter pictogram without a cached image). */
export const PICTOGRAM_ID = 'arasaac:1';

/** WebM magic bytes (EBML) followed by filler: big enough and recognisable as real audio. */
export function webmBytes(size = 1500, tweak = 0): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([0x1a, 0x45, 0xdf, 0xa3]);
  bytes[size - 1] = tweak;
  return bytes;
}

export function audioBlob(size = 1500, tweak = 0): Blob {
  return new Blob([webmBytes(size, tweak) as BlobPart], { type: 'audio/webm' });
}

export function photoRecord(tweak = 7): SymbolRecord {
  return {
    id: PHOTO_ID,
    source: 'photo',
    sourceId: '',
    labelUk: 'фото',
    keywords: ['фото'],
    attribution: '',
    imageBlob: imageBlob('image/png', [1, 2, 3, tweak]),
    imageVersion: 'version-' + tweak,
  };
}

export function pictogramRecord(): SymbolRecord {
  return {
    id: PICTOGRAM_ID,
    source: 'arasaac',
    sourceId: '1',
    labelUk: 'м’яч',
    keywords: ['м’яч'],
    imageUrl: 'https://static.arasaac.org/pictograms/1/1_300.png',
    attribution: ARASAAC_ATTRIBUTION,
  };
}

export function emptyBackup(): BackupFile {
  return {
    app: 'visual-supports-ua',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: '2026-12-14T00:00:00.000Z',
    symbols: [],
    boards: [],
    stories: [],
    talkBoards: [],
    scales: [],
    childProfiles: [],
  };
}

export interface SeedOptions {
  /** Put symbol ids into the child profile's `favouriteRewardSymbolIds`. */
  favourites?: boolean;
  /** Changes the photo's bytes, so two databases can hold different images under one id. */
  photoTweak?: number;
}

/**
 * Fills the database through the repositories. Must run inside the TestBed injection context of
 * a spec whose database came from `setupTestDb`.
 */
export async function seedRichData(db: AppDb, options: SeedOptions = {}) {
  const boards = TestBed.inject(BoardRepository);
  const stories = TestBed.inject(StoryRepository);
  const talk = TestBed.inject(TalkBoardRepository);
  const scales = TestBed.inject(ScaleRepository);
  const passports = TestBed.inject(PassportRepository);
  const keyrings = TestBed.inject(KeyringRepository);
  const worksheets = TestBed.inject(WorksheetRepository);
  const profiles = TestBed.inject(ChildProfileRepository);
  const recordings = TestBed.inject(RecordingRepository);

  await db.symbols.bulkPut([photoRecord(options.photoTweak), pictogramRecord()]);
  const profile = await profiles.create({
    displayName: 'Лев',
    boardColor: '#ffffff',
    preferredSymbolSize: 'M',
  });
  if (options.favourites) {
    await db.childProfiles.update(profile.id, {
      favouriteRewardSymbolIds: [PHOTO_ID, PICTOGRAM_ID],
    });
  }
  const clips = {
    story: await recordings.add(audioBlob(1500, 1), 1000),
    talk: await recordings.add(audioBlob(1500, 2), 1000),
    scale: await recordings.add(audioBlob(1500, 3), 1000),
  };

  const schedule = await boards.create('schedule', { childProfileId: profile.id }, (board) => ({
    ...board,
    items: [
      { symbolId: PHOTO_ID, done: false, label: 'фото' },
      { symbolId: PICTOGRAM_ID, done: true },
      ...board.items.slice(2),
    ],
  }));
  const token = await boards.create('token', {}, (board) => ({
    ...board,
    style: { ...board.style, tokenShape: PHOTO_ID },
    items: [{ symbolId: PHOTO_ID, done: false }, ...board.items.slice(1)],
    reward: { symbolId: PHOTO_ID, done: false },
  }));
  const week = await boards.create('week', {}, (board) => ({
    ...board,
    days: board.days!.map((day, i) => (i === 0 ? { count: 2 } : day)),
    items: [
      { symbolId: PHOTO_ID, done: false },
      { symbolId: PICTOGRAM_ID, done: false },
    ],
  }));
  const choice = await boards.create('choice', {}, (board) => ({
    ...board,
    items: [{ symbolId: PICTOGRAM_ID, done: false }, ...board.items.slice(1)],
  }));
  const story = await stories.create({ childProfileId: profile.id }, (draft) => ({
    ...draft,
    title: 'Історія',
    pages: [
      { symbolIds: [PHOTO_ID, PICTOGRAM_ID], text: 'Перша', recordingId: clips.story },
      { symbolIds: [], text: 'Друга' },
    ],
  }));
  const talkBoard = await talk.create('Дошка', [
    { symbolId: PHOTO_ID, label: 'фото', recordingId: clips.talk },
    { symbolId: PICTOGRAM_ID, label: 'м’яч' },
  ]);
  const scale = await scales.create({
    levelCount: 3,
    levels: defaultScaleLevels(3).map((level, i) => ({
      ...level,
      symbolId: i === 0 ? PHOTO_ID : i === 1 ? PICTOGRAM_ID : null,
      ...(i === 0 ? { recordingId: clips.scale } : {}),
    })),
  });
  const passport = await passports.create({
    name: 'Марійка',
    age: '7',
    photoId: PHOTO_ID,
    sections: {
      likes: [
        { text: 'м’яч', symbolId: PICTOGRAM_ID },
        { text: '', symbolId: PHOTO_ID },
      ],
    },
  });
  const keyring = await keyrings.create({
    title: 'Набір',
    cards: [
      { symbolId: PHOTO_ID, label: 'фото' },
      { symbolId: PICTOGRAM_ID, label: 'м’яч' },
      { symbolId: null, label: 'без картинки' },
    ],
  });
  const worksheet = await worksheets.create({
    title: 'Сортування',
    kind: 'sort',
    pictures: [PHOTO_ID, 'word:яблуко', PICTOGRAM_ID],
    settings: {
      count: 4,
      labels: true,
      seed: 1,
      columns: 2,
      categories: [
        { name: 'Наше', image: PHOTO_ID },
        { name: 'Іграшки', image: PICTOGRAM_ID },
        { name: '', image: null },
      ],
      sorting: { source: 'custom', topics: ['topic:fruit', 'topic:toys', 'topic:clothes'] },
    },
  });
  return {
    profile,
    clips,
    boards: { schedule, token, week, choice },
    story,
    talkBoard,
    scale,
    passport,
    keyring,
    worksheet,
  };
}

async function plain(value: unknown, ignore: ReadonlySet<string>): Promise<unknown> {
  if (value instanceof Blob) {
    const bytes = new Uint8Array(await value.arrayBuffer());
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return { blob: value.type, size: value.size, hex };
  }
  if (Array.isArray(value)) return Promise.all(value.map((item) => plain(item, ignore)));
  if (value && typeof value === 'object') {
    const entries = await Promise.all(
      Object.entries(value)
        .filter(([key]) => !ignore.has(key))
        .map(async ([key, item]) => [key, await plain(item, ignore)] as const),
    );
    return Object.fromEntries(entries);
  }
  return value;
}

/**
 * Every table as plain data (blobs as bytes), rows ordered by id. `ignore` names generated
 * fields (for example `imageVersion`) to leave out wherever they occur.
 */
export async function snapshot(db: AppDb, ignore: readonly string[] = []) {
  const skip = new Set(ignore);
  const out: Record<string, unknown[]> = {};
  for (const table of [...db.tables].sort((a, b) => a.name.localeCompare(b.name))) {
    const rows = (await table.toArray()) as { id: string }[];
    rows.sort((a, b) => a.id.localeCompare(b.id));
    out[table.name] = await Promise.all(rows.map((row) => plain(row, skip)));
  }
  return out;
}
