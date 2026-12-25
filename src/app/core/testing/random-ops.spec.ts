import { Injector, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BOARD_TEMPLATES } from '../../features/library/board-templates.gallery';
import { BoardTemplateService, pinnedId } from '../../features/library/board-template.service';
import { STORY_TEMPLATES } from '../../features/stories/story-templates';
import { StoryTemplateService } from '../../features/stories/story-template.service';
import { AppDb } from '../db';
import type { KeyringSet } from '../keyring';
import type { Board, BoardItem, BoardType, Story, SymbolRecord } from '../models';
import {
  MAX_PASSPORT_ITEMS_PER_SECTION,
  PASSPORT_SECTION_IDS,
  passportSectionMeta,
  type Passport,
} from '../passport';
import { recordingIdsOf, type RecordingRecord } from '../recording';
import { resizeScaleLevels, type Scale, type ScaleLevelCount } from '../scale';
import {
  decodeShareFile,
  isKeyringShare,
  isScaleShare,
  isStoryShare,
  isTalkShare,
  isWorksheetShare,
  ShareError,
} from '../share/board-share';
import { boardShare } from './share-fixtures';
import { GRID_SIZES, resizeCells, type GridSize, type TalkBoard } from '../talk-board';
import { replaceDay, resizeWeek } from '../week';
import { APP_DB } from '../services/app-db';
import { ArasaacClient } from '../services/arasaac-client';
import { BackupService } from '../services/backup.service';
import { BoardShareService } from '../services/board-share.service';
import {
  BoardConflictError,
  BoardDeletedError,
  BoardRepository,
  resizeTokens,
} from '../services/board-repository';
import { ChildProfileRepository } from '../services/child-profile-repository';
import { KeyringRepository } from '../services/keyring-repository';
import { WorksheetChangedError, WorksheetRepository } from '../services/worksheet-repository';
import { PassportConflictError, PassportRepository } from '../services/passport-repository';
import { PHOTO_CROP, PhotoService } from '../services/photo.service';
import { newId } from '../services/record-utils';
import { RecordingRepository } from '../services/recording-repository';
import { ScaleRepository } from '../services/scale-repository';
import { SettingsService } from '../services/settings.service';
import {
  StoryConflictError,
  StoryDeletedError,
  StoryRepository,
} from '../services/story-repository';
import { SymbolInUseError, SymbolLibraryService } from '../services/symbol-library.service';
import type { SymbolSearchResult } from '../services/symbol-search.service';
import { TalkBoardRepository } from '../services/talk-board-repository';
import { setupTestDb } from '../services/test-db';
import type { UndoDelete } from '../services/undo-delete';
import { findIntegrityViolations } from './integrity';
import { imageBlob } from './image-fixtures';

/*
 * Randomized, seeded "model-based" test. Each seed drives two fresh databases (two devices that
 * exchange backups) through a sequence of random user actions, using the real services:
 * create (also from templates and share files), edit, duplicate, delete, delete a picture or a
 * child, record voice clips, back up and restore (merge and replace, the same file twice, without
 * clips), "two tabs" actions (a picture or child is chosen, deleted elsewhere, then saved) and,
 * in some steps, two actions at once.
 *
 * After EVERY step, on both devices, it checks that
 *   1. the database has no broken references (`findIntegrityViolations`, strict: no orphan
 *      recordings, because each action ends the way an editor does when it is closed), and
 *   2. a fresh backup export is accepted by `inspectBackup`.
 * Also: restoring a clean device's own backup (replace, or merge twice) changes nothing, and a
 * backup, share file or import never throws. Actions may throw *expected* errors (validation,
 * "changed elsewhere" when something really changed it, picture in use); any other throw is a
 * finding too. Ids and the clock come from counters, so a seed behaves the same on every run,
 * races included.
 *
 * Reproduce a failure with the printed seed (keep RANDOM_OPS_STEPS / RANDOM_OPS_RACES the same):
 *   RANDOM_OPS_SEED_START=<seed> RANDOM_OPS_SEEDS=1 npx ng test --watch=false \
 *     --include src/app/core/testing/random-ops.spec.ts
 * Longer local runs: RANDOM_OPS_SEEDS=200 RANDOM_OPS_STEPS=100. RANDOM_OPS_VERBOSE=1 prints counts.
 * RANDOM_OPS_RACES=<0..1> sets the share of steps that run two actions at once (default 0.15).
 */

const nodeProcess = (
  globalThis as {
    process?: { env?: Record<string, string | undefined>; stdout?: { write(text: string): void } };
  }
).process;
const env = nodeProcess?.env;
const stdout = (text: string) => nodeProcess?.stdout?.write(text);
const SEEDS = Number(env?.['RANDOM_OPS_SEEDS']) || 60;
const STEPS = Number(env?.['RANDOM_OPS_STEPS']) || 60;
const SEED_START = Number(env?.['RANDOM_OPS_SEED_START']) || 1;
/** Generous: a long local run (many steps) must not trip the default 5 s limit. */
const TEST_TIMEOUT_MS = 20_000 + STEPS * 500;
/** Share of steps that run two actions at once. Races are deterministic for a seed. */
const RACE_CHANCE = Number(env?.['RANDOM_OPS_RACES'] ?? 0.15);
const VERBOSE = !!env?.['RANDOM_OPS_VERBOSE'];
const DEFAULT_RUN = !env?.['RANDOM_OPS_SEEDS'] && !env?.['RANDOM_OPS_STEPS'];

/**
 * Bugs this test has found that are not fixed yet. A finding (an integrity violation or an
 * unexpected throw, as text) is ignored only when
 *   - it matches `pattern` and the step that just ran includes one of `ops` (how the bug is
 *     reached) and, when `with` is given, one of those operations at the same time (a race), or
 *   - it is a copy of one already accepted this way: it points at the same missing id (a duplicate
 *     or a backup carried the broken reference along).
 * Any other finding fails the test. Delete the entry in the PR that fixes the bug.
 */
export interface KnownViolation {
  id: string;
  pattern: RegExp;
  ops: readonly string[];
  with?: readonly string[];
  description: string;
}

/** Currently empty: every bug the random test has found (R-1..R-7) is fixed. */
export const KNOWN_VIOLATIONS: readonly KnownViolation[] = [];

/** The id a finding says is missing; findings with the same one share a root cause. */
function missingTarget(finding: string): string | undefined {
  return /missing (?:symbol|recording|child profile) (\S+)/.exec(finding)?.[1];
}

// ---------------------------------------------------------------------------------------------
// Random numbers

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Rng {
  private next: () => number;
  constructor(seed: number) {
    this.next = mulberry32(seed);
  }
  reseed(seed: number): void {
    this.next = mulberry32(seed);
  }
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(items: readonly T[]): T {
    return items[this.int(items.length)];
  }
}

// ---------------------------------------------------------------------------------------------
// Fixtures

/** WebM magic bytes (EBML) plus filler: a clip every validator accepts. */
function clip(): Blob {
  const bytes = new Uint8Array(1500);
  bytes.set([0x1a, 0x45, 0xdf, 0xa3]);
  return new Blob([bytes], { type: 'audio/webm;codecs=opus' });
}

const PNG = () => imageBlob('image/png');
const BOARD_TYPES: BoardType[] = ['firstThen', 'schedule', 'token', 'choice', 'week'];

function hash(text: string): number {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return h >>> 0;
}

function isExpected(error: unknown): boolean {
  if (
    error instanceof BoardConflictError ||
    error instanceof BoardDeletedError ||
    error instanceof StoryConflictError ||
    error instanceof StoryDeletedError ||
    error instanceof PassportConflictError ||
    error instanceof WorksheetChangedError ||
    error instanceof SymbolInUseError ||
    error instanceof ShareError
  ) {
    return true;
  }
  // The app's own validation and "changed elsewhere" messages are plain Errors in Ukrainian.
  return error instanceof Error && error.constructor === Error && /[Ѐ-ӿ]/.test(error.message);
}

/** "Changed or deleted elsewhere" errors: only expected when something else really changed it. */
function isStaleError(error: unknown): boolean {
  return (
    error instanceof BoardConflictError ||
    error instanceof BoardDeletedError ||
    error instanceof StoryConflictError ||
    error instanceof StoryDeletedError ||
    error instanceof PassportConflictError ||
    error instanceof WorksheetChangedError ||
    (error instanceof Error && /вже змінено або видалено|не знайдено/.test(error.message))
  );
}

function describeError(error: unknown): string {
  return error instanceof Error ? `${error.constructor.name}: ${error.message}` : String(error);
}

// ---------------------------------------------------------------------------------------------
// The world

interface Ctx {
  rnd: Rng;
  db: AppDb;
  boards: BoardRepository;
  stories: StoryRepository;
  talk: TalkBoardRepository;
  scales: ScaleRepository;
  passports: PassportRepository;
  keyrings: KeyringRepository;
  worksheets: WorksheetRepository;
  profiles: ChildProfileRepository;
  recordings: RecordingRepository;
  library: SymbolLibraryService;
  photos: PhotoService;
  share: BoardShareService;
  backups: BackupService;
  boardTemplates: BoardTemplateService;
  storyTemplates: StoryTemplateService;
  snapshots: Blob[];
  counter: number;
  /** The other device: backups are exchanged between the two. */
  peer?: Ctx;
  name: string;
  /** Another action runs at the same time, so before/after comparisons mean nothing. */
  racing: boolean;
  /** The running action was given an id that does not exist. */
  ghost: boolean;
  /** Waits for the background picture caching a board import starts. */
  settle: () => Promise<void>;
}

async function symbolIds(c: Ctx): Promise<string[]> {
  return (await c.db.symbols.toCollection().primaryKeys()) as string[];
}
async function symbolOrNull(c: Ctx, nullChance = 0.2): Promise<string | null> {
  const ids = await symbolIds(c);
  return ids.length && !c.rnd.chance(nullChance) ? c.rnd.pick(ids) : null;
}
async function symbolRecords(c: Ctx, max: number): Promise<SymbolRecord[]> {
  const all = await c.db.symbols.toArray();
  return all.filter(() => c.rnd.chance(0.5)).slice(0, max);
}
async function pickId(
  c: Ctx,
  table:
    | 'boards'
    | 'stories'
    | 'talkBoards'
    | 'scales'
    | 'passports'
    | 'keyringSets'
    | 'worksheets'
    | 'childProfiles',
  ghostChance = 0.05,
): Promise<string | undefined> {
  const ids = (await c.db[table].toCollection().primaryKeys()) as string[];
  if (!ids.length || c.rnd.chance(ghostChance)) {
    c.ghost = true;
    return 'ghost-' + c.rnd.int(1000);
  }
  return c.rnd.pick(ids);
}
async function profileOrUndefined(c: Ctx): Promise<string | undefined> {
  const ids = (await c.db.childProfiles.toCollection().primaryKeys()) as string[];
  return ids.length && c.rnd.chance(0.6) ? c.rnd.pick(ids) : undefined;
}
function label(c: Ctx, prefix: string): string {
  return `${prefix} ${++c.counter}`;
}

/** A recording in an editor leaves with it: clips no saved owner uses are deleted. */
async function closeEditor(c: Ctx, made: Iterable<string>): Promise<void> {
  await c.recordings.deleteUnreferenced(made);
}

/** Everything stored, as text (picture and clip bytes only by size), for before/after checks. */
async function stateOf(db: AppDb): Promise<Record<string, unknown[]>> {
  const bytes = (blob?: Blob) => (blob ? `${blob.type}:${blob.size}` : null);
  const byId = <T extends { id: string }>(rows: T[]) =>
    rows.sort((a, b) => a.id.localeCompare(b.id));
  const [symbols, recordings] = await Promise.all([db.symbols.toArray(), db.recordings.toArray()]);
  return {
    symbols: byId(symbols).map(({ imageBlob, ...rest }) => ({ ...rest, image: bytes(imageBlob) })),
    // A clip's Blob type may carry codecs, the record's own mimeType never does.
    recordings: byId(recordings).map(({ blob, ...rest }) => ({ ...rest, audioBytes: blob.size })),
    boards: byId(await db.boards.toArray()),
    stories: byId(await db.stories.toArray()),
    talkBoards: byId(await db.talkBoards.toArray()),
    scales: byId(await db.scales.toArray()),
    passports: byId(await db.passports.toArray()),
    keyringSets: byId(await db.keyringSets.toArray()),
    worksheets: byId(await db.worksheets.toArray()),
    childProfiles: byId(await db.childProfiles.toArray()),
    settings: await db.settings.toArray(),
  };
}

/** Which tables (and which rows) differ between two states, for a readable failure. */
function diffStates(before: Record<string, unknown[]>, after: Record<string, unknown[]>): string {
  const out: string[] = [];
  for (const table of Object.keys(before)) {
    const a = before[table].map((row) => JSON.stringify(row));
    const b = after[table].map((row) => JSON.stringify(row));
    const lost = a.filter((row) => !b.includes(row));
    const gained = b.filter((row) => !a.includes(row));
    if (lost.length || gained.length) {
      out.push(`${table}: before ${lost.join(' | ')} => after ${gained.join(' | ')}`);
    }
  }
  return out.join('\n');
}

interface Op {
  name: string;
  weight: number;
  /** Any throw is a finding: the app's own backups and share files must always be accepted. */
  strict?: boolean;
  run: (c: Ctx) => Promise<string | void>;
}

// ---- symbols ----------------------------------------------------------------------------------

const addSymbol: Op = {
  name: 'symbol.add',
  weight: 8,
  async run(c) {
    const arasaacId = 100 + c.rnd.int(24);
    const pick: SymbolSearchResult = {
      arasaacId,
      labelUk: `символ ${arasaacId}`,
      imageUrl: `https://static.arasaac.org/pictograms/${arasaacId}/${arasaacId}_500.png`,
      matchedBy: 'pinned',
    };
    const saved = await c.library.save(pick, c.rnd.chance(0.3) ? label(c, 'мітка') : undefined);
    return saved.id;
  },
};
const addPhoto: Op = {
  name: 'symbol.photo',
  weight: 4,
  async run(c) {
    const photo = await c.photos.add(
      new File(['x'], 'p.jpg', { type: 'image/jpeg' }),
      label(c, 'фото'),
    );
    return photo.id;
  },
};
const tweakSymbol: Op = {
  name: 'symbol.tweak',
  weight: 3,
  async run(c) {
    const id = await symbolOrNull(c, 0.1);
    if (!id) return 'none';
    if (c.rnd.chance(0.5)) await c.library.toggleFavourite(id);
    else await c.library.rename(id, label(c, 'нова мітка'));
    return id;
  },
};
const deleteSymbol: Op = {
  name: 'symbol.delete',
  weight: 7,
  async run(c) {
    const id = (await symbolOrNull(c, 0.1)) ?? 'ghost-symbol';
    if (c.rnd.chance(0.2)) {
      await c.library.delete(id);
      return `plain ${id}`;
    }
    const undo = await deleteSymbolConfirmed(c, id);
    if (!undo || c.rnd.chance(0.6)) return `confirmed ${id}`;
    // Taken back, at times after something else was deleted.
    const other = c.rnd.chance(0.4) ? await symbolOrNull(c, 0) : null;
    if (other) await deleteSymbolConfirmed(c, other);
    await undo();
    return `taken back ${id}`;
  },
};
/** «Замінити скрізь», at times taken back, also after something else changed the items. */
const replaceSymbol: Op = {
  name: 'symbol.replaceEverywhere',
  weight: 5,
  async run(c) {
    const ids = await symbolIds(c);
    if (ids.length < 2) return 'too few';
    const from = c.rnd.pick(ids);
    const to = c.rnd.pick(ids.filter((id) => id !== from));
    const usage = await c.library.findUsage(from);
    const { undo } = await c.library.replaceEverywhere(from, to, usage);
    if (c.rnd.chance(0.2)) await deleteSymbolConfirmed(c, c.rnd.pick([from, to]));
    if (c.rnd.chance(0.5)) await undo();
    return `${from} -> ${to}`;
  },
};

// ---- child profiles ---------------------------------------------------------------------------

const createProfile: Op = {
  name: 'profile.create',
  weight: 4,
  async run(c) {
    const p = await c.profiles.create({
      displayName: label(c, 'Дитина'),
      boardColor: '#ffeecc',
      preferredSymbolSize: c.rnd.pick(['S', 'M', 'L', 'XL'] as const),
    });
    return p.id;
  },
};
const updateProfile: Op = {
  name: 'profile.update',
  weight: 3,
  async run(c) {
    const id = (await pickId(c, 'childProfiles'))!;
    await c.profiles.update(id, {
      displayName: c.rnd.chance(0.1) ? '  ' : label(c, 'Нове ім’я'),
      boardColor: '#ccddff',
      preferredSymbolSize: 'L',
    });
    return id;
  },
};
const deleteProfile: Op = {
  name: 'profile.delete',
  weight: 3,
  async run(c) {
    const id = (await pickId(c, 'childProfiles'))!;
    await c.profiles.delete(id);
    return id;
  },
};

// ---- boards -----------------------------------------------------------------------------------

async function randomItems(c: Ctx, count: number): Promise<BoardItem[]> {
  const items: BoardItem[] = [];
  for (let i = 0; i < count; i++) items.push({ symbolId: await symbolOrNull(c), done: false });
  return items;
}

/** Edits like the board editor: assign pictures, resize, rename, change the child. */
async function mutateBoard(c: Ctx, board: Board): Promise<{ board: Board; what: string }> {
  const next: Board = structuredClone(board);
  const r = c.rnd;
  const parts: string[] = [];
  const edits = 1 + r.int(3);
  for (let n = 0; n < edits; n++) {
    switch (r.int(8)) {
      case 0:
      case 1:
        if (next.items.length) {
          const i = r.int(next.items.length);
          next.items[i] = {
            ...next.items[i],
            symbolId: await symbolOrNull(c),
            done: r.chance(0.2),
          };
          parts.push(`item${i}`);
        }
        break;
      case 2:
        if (next.type === 'token') {
          if (next.reward) next.reward = { ...next.reward, symbolId: await symbolOrNull(c) };
          parts.push('reward');
        }
        break;
      case 3:
        if (next.type === 'token') {
          const shape = r.chance(0.5) ? await symbolOrNull(c, 0.5) : r.pick(['star', 'smiley']);
          next.style = { ...next.style, tokenShape: shape ?? 'star' };
          parts.push('shape');
        }
        break;
      case 4:
        if (next.type === 'token') {
          Object.assign(next, resizeTokens(next, r.pick([3, 5, 10] as const)));
          parts.push('tokens');
        } else if (next.type === 'week') {
          Object.assign(next, resizeWeek(next, r.pick([5, 7] as const)));
          parts.push('weeklen');
        } else if (next.type === 'schedule' || next.type === 'choice') {
          // The editor keeps schedules at 3-10 cards and choice boards at 2-4.
          const [min, max] = next.type === 'schedule' ? [3, 8] : [2, 4];
          if (next.items.length < max && r.chance(0.6)) {
            next.items.push(...(await randomItems(c, 1)));
          } else if (next.items.length > min) next.items.pop();
          parts.push('resize');
        }
        break;
      case 5:
        if (next.type === 'week' && next.days) {
          const day = r.int(next.days.length);
          Object.assign(next, replaceDay(next, day, await randomItems(c, r.int(4))));
          parts.push('day' + day);
        }
        break;
      case 6:
        next.childProfileId = await profileOrUndefined(c);
        parts.push('profile');
        break;
      default:
        next.title = r.chance(0.1) ? '  ' : label(c, 'Дошка');
        parts.push('title');
    }
  }
  return { board: next, what: parts.join(',') || 'noop' };
}

const createBoard: Op = {
  name: 'board.create',
  weight: 10,
  async run(c) {
    const type = c.rnd.pick(BOARD_TYPES);
    const childProfileId = await profileOrUndefined(c);
    const board = await c.boards.create(type, childProfileId ? { childProfileId } : {});
    return `${type} ${board.id}`;
  },
};
const editBoard: Op = {
  name: 'board.edit',
  weight: 14,
  async run(c) {
    const id = (await pickId(c, 'boards'))!;
    const board = await c.boards.get(id);
    if (!board) return 'missing ' + id;
    const { board: next, what } = await mutateBoard(c, board);
    await c.boards.save(next);
    return `${id} ${what}`;
  },
};
const boardProgress: Op = {
  name: 'board.progress',
  weight: 3,
  async run(c) {
    const id = (await pickId(c, 'boards', 0.1))!;
    const board = await c.boards.get(id);
    if (!board) return 'missing ' + id;
    const pickOne = c.rnd.int(4);
    if (pickOne === 0 && board.items.length) await c.boards.setDone(board, 0, true);
    else if (pickOne === 1) await c.boards.resetDone(board);
    else if (pickOne === 2) await c.boards.setChoice(board, board.items.length ? 0 : null);
    else await c.boards.setShowMode(board, c.rnd.pick(['all', 'nowNext', 'step'] as const));
    return id;
  },
};
const duplicateBoard: Op = {
  name: 'board.duplicate',
  weight: 4,
  async run(c) {
    const id = (await pickId(c, 'boards'))!;
    return (await c.boards.duplicate(id)).id;
  },
};
const renameBoard: Op = {
  name: 'board.rename',
  weight: 2,
  async run(c) {
    const id = (await pickId(c, 'boards'))!;
    await c.boards.rename(id, c.rnd.chance(0.2) ? '' : label(c, 'Назва'));
    return id;
  },
};
/** «Повернути …» on the list page, right after a delete. */
async function maybeUndo(c: Ctx, undo: UndoDelete | undefined): Promise<void> {
  if (undo && c.rnd.chance(0.4)) await undo();
}
const deleteBoard: Op = {
  name: 'board.delete',
  weight: 6,
  async run(c) {
    const id = (await pickId(c, 'boards'))!;
    await maybeUndo(c, await c.boards.delete(id));
    return id;
  },
};
/** Board editor: record a card or remove its recording, and sometimes press Undo. */
const recordOnBoard: Op = {
  name: 'board.record',
  weight: 8,
  async run(c) {
    const board = await c.boards.get((await pickId(c, 'boards', 0))!);
    if (!board?.items.length) return 'no board';
    const drafts = new Map<string, RecordingRecord>();
    const index = c.rnd.int(board.items.length);
    const items = structuredClone(board.items);
    if (items[index].recordingId && c.rnd.chance(0.5)) delete items[index].recordingId;
    else items[index].recordingId = await c.recordings.add(clip(), 1100, drafts);
    const saved = await c.boards.save({ ...board, items }, board.updatedAt, drafts);
    if (c.rnd.chance(0.3)) await c.boards.duplicate(saved.id);
    if (c.rnd.chance(0.5)) {
      await c.boards.save({ ...saved, items: board.items }, saved.updatedAt, drafts);
    }
    return board.id;
  },
};
const boardFromTemplate: Op = {
  name: 'board.template',
  weight: 4,
  async run(c) {
    const template = c.rnd.pick(BOARD_TEMPLATES);
    const childProfileId = await profileOrUndefined(c);
    const board = await c.boardTemplates.create(template, childProfileId ? { childProfileId } : {});
    return `${template.id} ${board.id}`;
  },
};
const shareBoard: Op = {
  name: 'board.share',
  strict: true,
  weight: 4,
  async run(c) {
    const id = (await pickId(c, 'boards', 0))!;
    const board = await c.boards.get(id);
    if (!board) return 'none';
    const file = await c.share.buildFile(board, c.rnd.chance(0.5));
    const payload = boardShare(decodeShareFile(await file.blob.text()));
    const imported = await c.share.importBoard(payload);
    await c.settle();
    return `${id} -> ${imported.id}`;
  },
};

const shareStory: Op = {
  name: 'story.share',
  strict: true,
  weight: 4,
  async run(c) {
    const id = (await pickId(c, 'stories', 0))!;
    const story = await c.stories.get(id);
    if (!story) return 'none';
    const file = await c.share.buildFile(story, c.rnd.chance(0.5));
    const payload = decodeShareFile(await file.blob.text());
    if (!isStoryShare(payload)) throw new Error('Expected a story');
    const imported = await c.share.importStory(payload);
    await c.settle();
    return `${id} -> ${imported.id}`;
  },
};

const shareTalk: Op = {
  name: 'talk.share',
  strict: true,
  weight: 4,
  async run(c) {
    const id = (await pickId(c, 'talkBoards', 0))!;
    const board = await c.db.talkBoards.get(id);
    if (!board) return 'none';
    const file = await c.share.buildFile(board, c.rnd.chance(0.5));
    const payload = decodeShareFile(await file.blob.text());
    if (!isTalkShare(payload)) throw new Error('Expected a communication board');
    const imported = await c.share.importTalkBoard(payload);
    await c.settle();
    return `${id} -> ${imported.id}`;
  },
};

const shareScale: Op = {
  name: 'scale.share',
  strict: true,
  weight: 4,
  async run(c) {
    const id = (await pickId(c, 'scales', 0))!;
    const scale = await c.db.scales.get(id);
    if (!scale) return 'none';
    const file = await c.share.buildFile(scale, c.rnd.chance(0.5));
    const payload = decodeShareFile(await file.blob.text());
    if (!isScaleShare(payload)) throw new Error('Expected a scale');
    const imported = await c.share.importScale(payload);
    await c.settle();
    return `${id} -> ${imported.id}`;
  },
};

const shareKeyring: Op = {
  name: 'keyring.share',
  strict: true,
  weight: 4,
  async run(c) {
    const id = (await pickId(c, 'keyringSets', 0))!;
    const set = await c.db.keyringSets.get(id);
    if (!set) return 'none';
    const file = await c.share.buildFile(set, c.rnd.chance(0.5));
    const payload = decodeShareFile(await file.blob.text());
    if (!isKeyringShare(payload)) throw new Error('Expected keyring cards');
    const imported = await c.share.importKeyring(payload);
    await c.settle();
    return `${id} -> ${imported.id}`;
  },
};

const shareWorksheet: Op = {
  name: 'worksheet.share',
  strict: true,
  weight: 4,
  async run(c) {
    const id = (await pickId(c, 'worksheets', 0))!;
    const sheet = await c.db.worksheets.get(id);
    if (!sheet) return 'none';
    const file = await c.share.buildFile(sheet, c.rnd.chance(0.5));
    const payload = decodeShareFile(await file.blob.text());
    if (!isWorksheetShare(payload)) throw new Error('Expected a worksheet');
    const imported = await c.share.importWorksheet(payload);
    await c.settle();
    return `${id} -> ${imported.id}`;
  },
};

// ---- stories ----------------------------------------------------------------------------------

const createStory: Op = {
  name: 'story.create',
  weight: 8,
  async run(c) {
    const childProfileId = await profileOrUndefined(c);
    const story = await c.stories.create(childProfileId ? { childProfileId } : {});
    return story.id;
  },
};
const editStory: Op = {
  name: 'story.edit',
  weight: 12,
  async run(c) {
    const id = (await pickId(c, 'stories'))!;
    const story = await c.stories.get(id);
    if (!story) return 'missing ' + id;
    const next: Story = structuredClone(story);
    const drafts = new Map<string, RecordingRecord>();
    const r = c.rnd;
    const parts: string[] = [];
    for (let n = 0, edits = 1 + r.int(3); n < edits; n++) {
      const page = r.int(next.pages.length);
      switch (r.int(7)) {
        case 0:
        case 1: {
          const symbols = [await symbolOrNull(c), await symbolOrNull(c)].filter(
            (s): s is string => !!s,
          );
          next.pages[page] = { ...next.pages[page], symbolIds: symbols.slice(0, 1 + r.int(2)) };
          parts.push('symbols');
          break;
        }
        case 2:
          if (next.pages.length < 6) next.pages.push({ symbolIds: [], text: label(c, 'сторінка') });
          parts.push('addPage');
          break;
        case 3:
          if (next.pages.length > 1) next.pages.splice(page, 1);
          parts.push('removePage');
          break;
        case 4: {
          const clipId = await c.recordings.add(clip(), 1500, drafts);
          next.pages[page] = { ...next.pages[page], recordingId: clipId };
          parts.push('record');
          break;
        }
        case 5: {
          const { recordingId, ...rest } = next.pages[page];
          void recordingId;
          next.pages[page] = rest;
          parts.push('unrecord');
          break;
        }
        default:
          next.childProfileId = await profileOrUndefined(c);
          next.title = r.chance(0.1) ? ' ' : label(c, 'Історія');
          parts.push('meta');
      }
    }
    await c.stories.save(next, story.updatedAt, { drafts });
    return `${id} ${parts.join(',')}`;
  },
};
const duplicateStory: Op = {
  name: 'story.duplicate',
  weight: 4,
  async run(c) {
    const id = (await pickId(c, 'stories'))!;
    return (await c.stories.duplicate(id)).id;
  },
};
const renameStory: Op = {
  name: 'story.rename',
  weight: 2,
  async run(c) {
    const id = (await pickId(c, 'stories'))!;
    await c.stories.rename(id, label(c, 'Нова назва'));
    return id;
  },
};
const deleteStory: Op = {
  name: 'story.delete',
  weight: 5,
  async run(c) {
    const id = (await pickId(c, 'stories'))!;
    await maybeUndo(c, await c.stories.delete(id));
    return id;
  },
};
const storyFromTemplate: Op = {
  name: 'story.template',
  weight: 3,
  async run(c) {
    const template = c.rnd.pick(STORY_TEMPLATES);
    const childProfileId = await profileOrUndefined(c);
    const story = await c.storyTemplates.create(template, childProfileId ? { childProfileId } : {});
    return `${template.id} ${story.id}`;
  },
};

// ---- talk boards ------------------------------------------------------------------------------

const createTalk: Op = {
  name: 'talk.create',
  weight: 7,
  async run(c) {
    const pictures = await symbolRecords(c, 6);
    const cells = pictures.map((p) => ({ symbolId: p.id, label: p.labelUk || 'слово' }));
    const board = await c.talk.create(label(c, 'Розмова'), cells, pictures);
    return board.id;
  },
};
const editTalk: Op = {
  name: 'talk.edit',
  weight: 12,
  async run(c) {
    const id = (await pickId(c, 'talkBoards'))!;
    const board = await c.talk.get(id);
    if (!board) return 'missing ' + id;
    const next: TalkBoard = structuredClone(board);
    const made: string[] = [];
    const r = c.rnd;
    const parts: string[] = [];
    try {
      for (let n = 0, edits = 1 + r.int(3); n < edits; n++) {
        const i = r.int(next.cells.length);
        switch (r.int(6)) {
          case 0:
          case 1: {
            const symbolId = await symbolOrNull(c, 0);
            next.cells[i] = symbolId ? { symbolId, label: label(c, 'слово') } : null;
            parts.push('cell');
            break;
          }
          case 2: {
            const cell = next.cells[i];
            if (cell) {
              const clipId = await c.recordings.add(clip(), 1000);
              made.push(clipId);
              next.cells[i] = { ...cell, recordingId: clipId };
              parts.push('record');
            }
            break;
          }
          case 3:
            next.cells[i] = null;
            parts.push('clear');
            break;
          case 4: {
            const size: GridSize = r.pick(GRID_SIZES);
            next.cells = resizeCells(next, size);
            next.size = size;
            parts.push('resize' + size);
            break;
          }
          default:
            next.title = label(c, 'Розмова');
            next.sentence = r.chance(0.5);
            parts.push('meta');
        }
      }
      await c.talk.save(next);
    } finally {
      await closeEditor(c, made);
    }
    return `${id} ${parts.join(',')}`;
  },
};
const deleteTalk: Op = {
  name: 'talk.delete',
  weight: 5,
  async run(c) {
    const id = (await pickId(c, 'talkBoards'))!;
    await maybeUndo(c, await c.talk.delete(id));
    return id;
  },
};

// ---- scales -----------------------------------------------------------------------------------

const createScale: Op = {
  name: 'scale.create',
  weight: 6,
  async run(c) {
    const pictures = await symbolRecords(c, 3);
    const levelCount = c.rnd.pick([3, 5] as const);
    const scale = await c.scales.create({
      title: label(c, 'Шкала'),
      levelCount,
      orientation: c.rnd.pick(['vertical', 'horizontal'] as const),
      pictures,
      levels: Array.from({ length: levelCount }, (_, i) => ({
        number: i + 1,
        color: '#1f5c99',
        label: `Рівень ${i + 1}`,
        symbolId: pictures[i]?.id ?? null,
      })),
    });
    return scale.id;
  },
};
const editScale: Op = {
  name: 'scale.edit',
  weight: 12,
  async run(c) {
    const id = (await pickId(c, 'scales'))!;
    const scale = await c.scales.get(id);
    if (!scale) return 'missing ' + id;
    const next: Scale = structuredClone(scale);
    const made: string[] = [];
    let spare: Scale['levels'] = [];
    const r = c.rnd;
    const parts: string[] = [];
    try {
      for (let n = 0, edits = 1 + r.int(3); n < edits; n++) {
        const i = r.int(next.levels.length);
        switch (r.int(5)) {
          case 0:
          case 1:
            next.levels[i] = { ...next.levels[i], symbolId: await symbolOrNull(c) };
            parts.push('symbol');
            break;
          case 2: {
            const clipId = await c.recordings.add(clip(), 1000);
            made.push(clipId);
            next.levels[i] = { ...next.levels[i], recordingId: clipId };
            parts.push('record');
            break;
          }
          case 3: {
            const count: ScaleLevelCount = next.levelCount === 3 ? 5 : 3;
            const levels = resizeScaleLevels(next.levels, count, spare);
            spare = count < next.levelCount ? next.levels.slice(count) : [];
            next.levels = levels;
            next.levelCount = count;
            parts.push('resize' + count);
            break;
          }
          default:
            next.title = label(c, 'Шкала');
            next.levels[i] = { ...next.levels[i], label: label(c, 'рівень') };
            parts.push('meta');
        }
      }
      await c.scales.save(next, { keepRecordings: recordingIdsOf(spare) });
    } finally {
      await closeEditor(c, [...made, ...recordingIdsOf(spare)]);
    }
    return `${id} ${parts.join(',')}`;
  },
};
const deleteScale: Op = {
  name: 'scale.delete',
  weight: 4,
  async run(c) {
    const id = (await pickId(c, 'scales'))!;
    await maybeUndo(c, await c.scales.delete(id));
    return id;
  },
};

// ---- passports --------------------------------------------------------------------------------

const createPassport: Op = {
  name: 'passport.create',
  weight: 5,
  async run(c) {
    const pictures = await symbolRecords(c, 4);
    const passport = await c.passports.create({
      name: label(c, 'Паспорт'),
      age: '7',
      photoId: pictures[0]?.id ?? null,
      sections: { likes: pictures.slice(1).map((p) => ({ text: 'любить', symbolId: p.id })) },
      pictures,
    });
    return passport.id;
  },
};
const editPassport: Op = {
  name: 'passport.edit',
  weight: 9,
  async run(c) {
    const id = (await pickId(c, 'passports'))!;
    const passport = await c.passports.get(id);
    if (!passport) return 'missing ' + id;
    const next: Passport = structuredClone(passport);
    const section = c.rnd.pick(PASSPORT_SECTION_IDS);
    const parts: string[] = [];
    switch (c.rnd.int(4)) {
      case 0:
        next.photoId = await symbolOrNull(c);
        parts.push('photo');
        break;
      case 1:
        if (next.sections[section].length < MAX_PASSPORT_ITEMS_PER_SECTION) {
          next.sections[section].push({
            text: label(c, 'пункт').slice(0, passportSectionMeta(section).maxTextLength),
            symbolId: await symbolOrNull(c),
          });
        }
        parts.push('add ' + section);
        break;
      case 2:
        next.sections[section].pop();
        parts.push('pop ' + section);
        break;
      default:
        next.name = label(c, 'Паспорт');
        parts.push('name');
    }
    await c.passports.save(next);
    return `${id} ${parts.join(',')}`;
  },
};
const duplicateTalk: Op = {
  name: 'talk.duplicate',
  weight: 3,
  async run(c) {
    const id = (await pickId(c, 'talkBoards'))!;
    return (await c.talk.duplicate(id)).id;
  },
};
const duplicateScale: Op = {
  name: 'scale.duplicate',
  weight: 3,
  async run(c) {
    const id = (await pickId(c, 'scales'))!;
    return (await c.scales.duplicate(id)).id;
  },
};
const duplicateKeyring: Op = {
  name: 'keyring.duplicate',
  weight: 3,
  async run(c) {
    const id = (await pickId(c, 'keyringSets'))!;
    return (await c.keyrings.duplicate(id)).id;
  },
};
const duplicatePassport: Op = {
  name: 'passport.duplicate',
  weight: 3,
  async run(c) {
    const id = (await pickId(c, 'passports'))!;
    return (await c.passports.duplicate(id)).id;
  },
};
const deletePassport: Op = {
  name: 'passport.delete',
  weight: 3,
  async run(c) {
    const id = (await pickId(c, 'passports'))!;
    await maybeUndo(c, await c.passports.delete(id));
    return id;
  },
};

// ---- keyring sets -----------------------------------------------------------------------------

const createKeyring: Op = {
  name: 'keyring.create',
  weight: 5,
  async run(c) {
    const pictures = await symbolRecords(c, 5);
    const set = await c.keyrings.create({
      title: label(c, 'Набір'),
      pictures,
      cards: pictures.map((p) => ({ symbolId: p.id, label: p.labelUk || 'картка' })),
    });
    return set.id;
  },
};
const editKeyring: Op = {
  name: 'keyring.edit',
  weight: 9,
  async run(c) {
    const id = (await pickId(c, 'keyringSets'))!;
    const set = await c.keyrings.get(id);
    if (!set) return 'missing ' + id;
    const next: KeyringSet = structuredClone(set);
    const parts: string[] = [];
    switch (c.rnd.int(4)) {
      case 0:
        next.cards.push({
          id: newId(),
          symbolId: await symbolOrNull(c),
          label: label(c, 'картка'),
        });
        parts.push('add');
        break;
      case 1:
        next.cards.pop();
        parts.push('pop');
        break;
      case 2:
        if (next.cards.length) {
          const i = c.rnd.int(next.cards.length);
          next.cards[i] = { ...next.cards[i], symbolId: await symbolOrNull(c) };
        }
        parts.push('symbol');
        break;
      default:
        next.title = label(c, 'Набір');
        parts.push('title');
    }
    await c.keyrings.save(next);
    return `${id} ${parts.join(',')}`;
  },
};
const deleteKeyring: Op = {
  name: 'keyring.delete',
  weight: 3,
  async run(c) {
    const id = (await pickId(c, 'keyringSets'))!;
    await maybeUndo(c, await c.keyrings.delete(id));
    return id;
  },
};

// ---- worksheets -------------------------------------------------------------------------------

const createWorksheet: Op = {
  name: 'worksheet.create',
  weight: 5,
  async run(c) {
    const sheet = await c.worksheets.create({
      title: label(c, 'Завдання'),
      kind: 'sort',
      pictures: ['word:яблуко', ...(await symbolRecords(c, 5)).map(({ id }) => id)],
      settings: {
        count: 4,
        labels: true,
        seed: 1,
        columns: 2,
        categories: [
          { name: 'Одне', image: await symbolOrNull(c) },
          { name: 'Друге', image: null },
          { name: '', image: null },
        ],
        sorting: { source: 'custom', topics: [] },
      },
    });
    return sheet.id;
  },
};
const editWorksheet: Op = {
  name: 'worksheet.edit',
  weight: 7,
  async run(c) {
    const id = (await pickId(c, 'worksheets'))!;
    const sheet = await c.worksheets.get(id);
    if (!sheet) return 'missing ' + id;
    const next = structuredClone(sheet);
    const symbolId = await symbolOrNull(c);
    if (symbolId && c.rnd.chance(0.6)) next.pictures.unshift(symbolId);
    else if (c.rnd.chance(0.5)) next.settings.categories![1].image = symbolId;
    else next.title = label(c, 'Завдання');
    await c.worksheets.save(id, next, sheet.updatedAt);
    return id;
  },
};
const duplicateWorksheet: Op = {
  name: 'worksheet.duplicate',
  weight: 3,
  async run(c) {
    return (await c.worksheets.duplicate((await pickId(c, 'worksheets'))!)).id;
  },
};
const deleteWorksheet: Op = {
  name: 'worksheet.delete',
  weight: 3,
  async run(c) {
    const id = (await pickId(c, 'worksheets'))!;
    await maybeUndo(c, await c.worksheets.delete(id));
    return id;
  },
};

// ---- backup -----------------------------------------------------------------------------------

const takeSnapshot: Op = {
  name: 'backup.snapshot',
  strict: true,
  weight: 4,
  async run(c) {
    c.snapshots.push(await c.backups.exportBackup());
    if (c.snapshots.length > 3) c.snapshots.shift();
    return `${c.snapshots.length} kept`;
  },
};
const restoreSnapshot: Op = {
  name: 'backup.restore',
  strict: true,
  weight: 6,
  async run(c) {
    const file = c.snapshots.length ? c.rnd.pick(c.snapshots) : await c.backups.exportBackup();
    const mode = c.rnd.pick(['merge', 'replace'] as const);
    await c.backups.importBackup(file, mode);
    return mode;
  },
};
const roundTrip: Op = {
  name: 'backup.roundtrip',
  strict: true,
  weight: 5,
  async run(c) {
    const before = await stateOf(c.db);
    // A backup drops references that are already broken (a known bug), so only a clean
    // database must come back unchanged.
    const clean = !c.racing && (await findIntegrityViolations(c.db)).length === 0;
    const file = await c.backups.exportBackup();
    const mode = c.rnd.pick(['merge', 'replace'] as const);
    await c.backups.importBackup(file, mode);
    if (c.rnd.chance(0.5)) await c.backups.importBackup(file, 'merge'); // the same file twice
    // Restoring a device's own backup, or merging it back, must change nothing.
    const diff = clean ? diffStates(before, await stateOf(c.db)) : '';
    if (diff)
      throw new Error(`restoring the own backup (${mode}) changed the stored data:\n${diff}`);
    return mode;
  },
};
const clearAll: Op = {
  name: 'backup.clearAll',
  strict: true,
  weight: 1,
  async run(c) {
    await c.backups.clearAll();
  },
};

/** The other device sends its backup here (a second phone, a colleague's laptop). */
const syncFromPeer: Op = {
  name: 'backup.sync',
  strict: true,
  weight: 10,
  async run(c) {
    const file = await c.peer!.backups.exportBackup();
    const mode = c.rnd.chance(0.2) ? 'replace' : 'merge';
    await c.backups.importBackup(file, mode);
    if (c.rnd.chance(0.3)) await c.backups.importBackup(file, 'merge');
    return `${c.peer!.name} -> ${c.name} ${mode}`;
  },
};

// ---- two browser tabs: a picture or child is chosen, then deleted elsewhere, then saved ------

async function deleteSymbolConfirmed(c: Ctx, id: string) {
  const usage = await c.library.findUsage(id);
  return c.library.deleteSafely(id, {
    confirmedBoardIds: usage.boardIds,
    confirmedStoryIds: usage.storyIds,
    confirmedTalkBoardIds: usage.talkBoardIds,
    confirmedScaleIds: usage.scaleIds,
    confirmedPassportIds: usage.passportIds,
    confirmedKeyringSetIds: usage.keyringSetIds,
    confirmedWorksheetIds: usage.worksheetIds,
  });
}

/**
 * Tab A opens an editor and picks picture `s`; tab B deletes `s` (it is not used anywhere yet, so
 * no confirmation is needed); tab A saves. The save must not store the deleted picture.
 */
const stalePickedSymbol: Op = {
  name: 'tabs.pickedSymbolDeleted',
  weight: 6,
  async run(c) {
    const kind = c.rnd.pick([
      'board',
      'talk',
      'story',
      'scale',
      'passport',
      'keyring',
      'worksheet',
    ] as const);
    const ids = await symbolIds(c);
    if (!ids.length) return 'no symbols';
    const symbolId = c.rnd.pick(ids);
    switch (kind) {
      case 'board': {
        const board = await c.boards.get((await pickId(c, 'boards', 0))!);
        if (!board?.items.length) return 'no board';
        const next = structuredClone(board);
        next.items[0] = { ...next.items[0], symbolId };
        await deleteSymbolConfirmed(c, symbolId);
        await c.boards.save(next, board.updatedAt);
        break;
      }
      case 'talk': {
        const board = await c.talk.get((await pickId(c, 'talkBoards', 0))!);
        if (!board) return 'no talk board';
        const next = structuredClone(board);
        next.cells[0] = { symbolId, label: 'слово' };
        await deleteSymbolConfirmed(c, symbolId);
        await c.talk.save(next);
        break;
      }
      case 'story': {
        const story = await c.stories.get((await pickId(c, 'stories', 0))!);
        if (!story) return 'no story';
        const next = structuredClone(story);
        next.pages[0] = { ...next.pages[0], symbolIds: [symbolId] };
        await deleteSymbolConfirmed(c, symbolId);
        await c.stories.save(next, story.updatedAt);
        break;
      }
      case 'scale': {
        const scale = await c.scales.get((await pickId(c, 'scales', 0))!);
        if (!scale) return 'no scale';
        const next = structuredClone(scale);
        next.levels[0] = { ...next.levels[0], symbolId };
        await deleteSymbolConfirmed(c, symbolId);
        await c.scales.save(next);
        break;
      }
      case 'passport': {
        const passport = await c.passports.get((await pickId(c, 'passports', 0))!);
        if (!passport) return 'no passport';
        const next = structuredClone(passport);
        next.photoId = symbolId;
        next.sections.likes.push({ text: 'x', symbolId });
        await deleteSymbolConfirmed(c, symbolId);
        await c.passports.save(next);
        break;
      }
      case 'keyring': {
        const set = await c.keyrings.get((await pickId(c, 'keyringSets', 0))!);
        if (!set) return 'no set';
        const next = structuredClone(set);
        next.cards.push({ id: newId(), symbolId, label: 'x' });
        await deleteSymbolConfirmed(c, symbolId);
        await c.keyrings.save(next);
        break;
      }
      case 'worksheet': {
        const sheet = await c.worksheets.get((await pickId(c, 'worksheets', 0))!);
        if (!sheet) return 'no worksheet';
        await deleteSymbolConfirmed(c, symbolId);
        // The delete itself may have changed the sheet; tab A saves over what is stored now.
        const { updatedAt } = (await c.worksheets.get(sheet.id))!;
        await c.worksheets.save(
          sheet.id,
          { ...sheet, pictures: [symbolId, ...sheet.pictures] },
          updatedAt,
        );
        break;
      }
    }
    return `${kind} ${symbolId}`;
  },
};

/** Same for the child: tab A picks a profile for a board or story, tab B deletes the profile. */
const staleChosenProfile: Op = {
  name: 'tabs.chosenProfileDeleted',
  weight: 3,
  async run(c) {
    const profileId = await profileOrUndefined(c);
    if (!profileId) return 'no profile';
    if (c.rnd.chance(0.5)) {
      const board = await c.boards.get((await pickId(c, 'boards', 0))!);
      if (!board) return 'no board';
      await c.profiles.delete(profileId);
      await c.boards.save({ ...board, childProfileId: profileId }, board.updatedAt);
      return `board ${board.id}`;
    }
    const story = await c.stories.get((await pickId(c, 'stories', 0))!);
    if (!story) return 'no story';
    await c.profiles.delete(profileId);
    await c.stories.save({ ...story, childProfileId: profileId }, story.updatedAt);
    return `story ${story.id}`;
  },
};

/** A backup written without voice clips: a newer copy then replaces owners that had clips. */
const roundTripOmitClips: Op = {
  name: 'backup.roundtripWithoutClips',
  strict: true,
  weight: 3,
  async run(c) {
    const file = await c.backups.exportBackup({ recordings: 'omit' });
    const mode = c.rnd.pick(['merge', 'replace'] as const);
    await c.backups.importBackup(file, mode);
    return mode;
  },
};

/** Story editor: remove a page's recording, then press Undo (the clip comes back from drafts). */
const undoStoryRecording: Op = {
  name: 'story.undoRecording',
  weight: 4,
  async run(c) {
    const story = await c.stories.get((await pickId(c, 'stories', 0))!);
    if (!story) return 'no story';
    const drafts = new Map<string, RecordingRecord>();
    let current = story;
    if (!story.pages.some((page) => page.recordingId)) {
      const clipId = await c.recordings.add(clip(), 1200, drafts);
      const pages = structuredClone(story.pages);
      pages[0] = { ...pages[0], recordingId: clipId };
      current = await c.stories.save({ ...story, pages }, story.updatedAt, { drafts });
    }
    const index = current.pages.findIndex((page) => page.recordingId);
    const clipId = current.pages[index].recordingId!;
    const without = structuredClone(current.pages);
    delete without[index].recordingId;
    const removed = await c.stories.save({ ...current, pages: without }, current.updatedAt, {
      drafts,
    });
    if (c.rnd.chance(0.5)) await c.stories.duplicate(removed.id);
    const restored = structuredClone(removed.pages);
    restored[index] = { ...restored[index], recordingId: clipId };
    await c.stories.save({ ...removed, pages: restored }, removed.updatedAt, { drafts });
    return story.id;
  },
};

/** Scale editor: record a level, switch to 3 levels and back (the cut-off level is restored). */
const scaleShrinkAndGrow: Op = {
  name: 'scale.shrinkAndGrow',
  weight: 4,
  async run(c) {
    const scale = await c.scales.get((await pickId(c, 'scales', 0))!);
    if (!scale) return 'no scale';
    const made: string[] = [];
    let spare: Scale['levels'] = [];
    try {
      let current = scale;
      const last = current.levelCount - 1;
      const clipId = await c.recordings.add(clip(), 900);
      made.push(clipId);
      const levels = structuredClone(current.levels);
      levels[last] = { ...levels[last], recordingId: clipId };
      current = await c.scales.save({ ...current, levels });
      const other: ScaleLevelCount = current.levelCount === 5 ? 3 : 5;
      spare = other < current.levelCount ? current.levels.slice(other) : [];
      current = await c.scales.save(
        { ...current, levelCount: other, levels: resizeScaleLevels(current.levels, other) },
        { keepRecordings: recordingIdsOf(spare) },
      );
      if (c.rnd.chance(0.7)) {
        const back: ScaleLevelCount = other === 5 ? 3 : 5;
        current = await c.scales.save(
          { ...current, levelCount: back, levels: resizeScaleLevels(current.levels, back, spare) },
          { keepRecordings: recordingIdsOf(spare) },
        );
        spare = [];
      }
    } finally {
      await closeEditor(c, [...made, ...recordingIdsOf(spare)]);
    }
    return scale.id;
  },
};

const OPS: readonly Op[] = [
  addSymbol,
  addPhoto,
  tweakSymbol,
  deleteSymbol,
  replaceSymbol,
  createProfile,
  updateProfile,
  deleteProfile,
  createBoard,
  editBoard,
  boardProgress,
  duplicateBoard,
  renameBoard,
  deleteBoard,
  boardFromTemplate,
  recordOnBoard,
  shareBoard,
  shareStory,
  shareTalk,
  shareScale,
  shareKeyring,
  shareWorksheet,
  createStory,
  editStory,
  duplicateStory,
  renameStory,
  deleteStory,
  storyFromTemplate,
  createTalk,
  duplicateTalk,
  editTalk,
  deleteTalk,
  createScale,
  duplicateScale,
  editScale,
  deleteScale,
  createPassport,
  editPassport,
  duplicatePassport,
  deletePassport,
  createKeyring,
  duplicateKeyring,
  editKeyring,
  deleteKeyring,
  createWorksheet,
  editWorksheet,
  duplicateWorksheet,
  deleteWorksheet,
  takeSnapshot,
  restoreSnapshot,
  roundTrip,
  clearAll,
  syncFromPeer,
  roundTripOmitClips,
  undoStoryRecording,
  scaleShrinkAndGrow,
  stalePickedSymbol,
  staleChosenProfile,
];
const TOTAL_WEIGHT = OPS.reduce((sum, op) => sum + op.weight, 0);

function pickOp(rnd: Rng): Op {
  let n = rnd.int(TOTAL_WEIGHT);
  for (const op of OPS) {
    if ((n -= op.weight) < 0) return op;
  }
  return OPS[0];
}

// ---------------------------------------------------------------------------------------------
// The test

const SERVICES = [
  SettingsService,
  BoardRepository,
  StoryRepository,
  TalkBoardRepository,
  ScaleRepository,
  PassportRepository,
  KeyringRepository,
  WorksheetRepository,
  ChildProfileRepository,
  RecordingRepository,
  SymbolLibraryService,
  PhotoService,
  BoardShareService,
  BackupService,
  BoardTemplateService,
  StoryTemplateService,
];

/** The app's services on top of `db`. The second device gets its own injector and database. */
function makeCtx(
  name: string,
  db: AppDb,
  get: <T>(token: Type<T>) => T,
  rnd: Rng,
  settle: () => Promise<void>,
): Ctx {
  return {
    name,
    rnd,
    db,
    boards: get(BoardRepository),
    stories: get(StoryRepository),
    talk: get(TalkBoardRepository),
    scales: get(ScaleRepository),
    passports: get(PassportRepository),
    keyrings: get(KeyringRepository),
    worksheets: get(WorksheetRepository),
    profiles: get(ChildProfileRepository),
    recordings: get(RecordingRepository),
    library: get(SymbolLibraryService),
    photos: get(PhotoService),
    share: get(BoardShareService),
    backups: get(BackupService),
    boardTemplates: get(BoardTemplateService),
    storyTemplates: get(StoryTemplateService),
    snapshots: [],
    counter: 0,
    racing: false,
    ghost: false,
    settle,
  };
}

describe('randomized add/delete/backup integrity', () => {
  let dbA: AppDb;
  let dbB: AppDb;
  let deviceB: Injector;
  let currentSeed = 0;
  const downloads = new Set<Promise<Blob>>();
  let worlds: Ctx[];
  const stats = new Map<string, { ok: number; expected: number; skipped: number }>();
  const known = new Map<string, number>();
  const durations: number[] = [];
  const expectedMessages = new Map<string, number>();

  beforeEach(() => {
    dbA = setupTestDb();
    dbB = new AppDb('test-' + newId());
    // Some pictures cannot be downloaded, as on a bad connection (the same ones every time
    // within a seed): templates then keep the remote address and no cached image.
    const client = {
      imageUrl: (id: number) => `https://static.arasaac.org/pictograms/${id}/${id}_500.png`,
      fetchImageBlob: (url: string) => {
        const request = (async () => {
          if (mulberry32(hash(url) ^ currentSeed)() < 0.12) {
            throw new Error('Немає з’єднання з ARASAAC.');
          }
          return PNG();
        })();
        downloads.add(request);
        return request;
      },
    };
    const settle = async () => {
      await Promise.allSettled([...downloads]);
      downloads.clear();
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    };
    const photoCrop = async () => imageBlob('image/jpeg', 'jpg');
    TestBed.configureTestingModule({
      providers: [
        { provide: ArasaacClient, useValue: client },
        { provide: PHOTO_CROP, useValue: photoCrop },
      ],
    });
    deviceB = Injector.create({
      parent: TestBed.inject(Injector),
      providers: [
        { provide: APP_DB, useValue: dbB },
        ...SERVICES.map((service) => ({ provide: service, useClass: service })),
      ],
    });
    const rnd = new Rng(0);
    const a = makeCtx('A', dbA, (token) => TestBed.inject(token), rnd, settle);
    const b = makeCtx('B', dbB, (token) => deviceB.get(token), rnd, settle);
    a.peer = b;
    b.peer = a;
    worlds = [a, b];
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const world of worlds) world.library.ngOnDestroy();
    await Promise.all([dbA.delete(), dbB.delete()]);
  });
  afterAll(() => {
    if (VERBOSE) {
      const rows = [...stats].map(
        ([n, s]) =>
          `${n}: ok ${s.ok}, nothing to act on ${s.skipped}, expected error ${s.expected}`,
      );
      stdout(
        [
          'random-ops statistics',
          ...rows,
          `known bugs hit: ${JSON.stringify([...known])}`,
          `expected errors: ${JSON.stringify([...expectedMessages])}`,
          `ms per seed: ${durations.join(' ')}`,
        ].join('\n') + '\n',
      );
    }
    if (DEFAULT_RUN) {
      const never = OPS.filter((op) => !stats.get(op.name)?.ok).map((op) => op.name);
      expect(never, 'ops that never succeeded: the test would be vacuous for them').toEqual([]);
    }
  });

  /** Findings for one device: integrity violations plus a backup export that must be readable. */
  async function check(c: Ctx): Promise<string[]> {
    const findings = (await findIntegrityViolations(c.db)).map((v) => `[${c.name}] ${v}`);
    try {
      await c.backups.inspectBackup(await c.backups.exportBackup());
    } catch (error) {
      findings.push(`[${c.name}] backup export/inspect failed: ${describeError(error)}`);
    }
    return findings;
  }

  const accepted = new Set<string>();
  /** The findings no KNOWN_VIOLATIONS entry explains. */
  function unknown(findings: string[], ops: string[]): string[] {
    return findings.filter((finding) => {
      const target = missingTarget(finding);
      const entries = KNOWN_VIOLATIONS.filter((k) => k.pattern.test(finding));
      if (target && accepted.has(target) && entries.length) return false;
      const entry = entries.find(
        (k) =>
          k.ops.some((op) => ops.includes(op)) &&
          (!k.with || k.with.some((op) => ops.includes(op))),
      );
      if (!entry) return true;
      known.set(entry.id, (known.get(entry.id) ?? 0) + 1);
      if (target) accepted.add(target);
      return false;
    });
  }

  for (let seed = SEED_START; seed < SEED_START + SEEDS; seed++) {
    it(
      `seed ${seed}: ${STEPS} random operations`,
      async () => {
        accepted.clear();
        const started = performance.now();
        onTestFinished(() => void durations.push(Math.round(performance.now() - started)));
        const rnd = worlds[0].rnd;
        rnd.reseed(seed); // one Rng shared by both devices
        currentSeed = seed;
        // Ids and clocks come from counters, so a seed behaves the same on every run: random ids
        // would change the order records are picked in, and real time would change update ties.
        let nextId = 0;
        let clock = Date.UTC(2026, 11, 14);
        vi.spyOn(crypto, 'randomUUID').mockImplementation(
          () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`,
        );
        vi.spyOn(Date, 'now').mockImplementation(() => ++clock);
        const log: string[] = [];
        const fail = (step: number, problems: string[]) => {
          throw new Error(
            `seed ${seed}, step ${step} (reproduce: RANDOM_OPS_SEED_START=${seed} RANDOM_OPS_SEEDS=1)\n` +
              `findings:\n- ${problems.join('\n- ')}\noperations so far:\n${log.join('\n')}`,
          );
        };
        /** Runs one operation; an unexpected throw becomes a finding. */
        const attempt = async (step: number, c: Ctx, op: Op, problems: string[]) => {
          const stat = stats.get(op.name) ?? { ok: 0, expected: 0, skipped: 0 };
          stats.set(op.name, stat);
          const at = `${step}. [${c.name}] ${op.name}`;
          c.ghost = false;
          try {
            const detail = await op.run(c);
            stat.ok++;
            log.push(`${at} ${detail ?? ''}`.trimEnd());
          } catch (error) {
            // A conflict with nothing else running, no made-up id and no second tab is a bug.
            const staleOk = c.racing || c.ghost || op.name.startsWith('tabs.');
            if (!op.strict && isExpected(error) && (staleOk || !isStaleError(error))) {
              stat.expected++;
              expectedMessages.set(
                describeError(error),
                (expectedMessages.get(describeError(error)) ?? 0) + 1,
              );
              log.push(`${at} -> expected ${describeError(error)}`);
            } else {
              log.push(`${at} -> THREW ${describeError(error)}`);
              problems.push(`[${c.name}] ${op.name} threw ${describeError(error)}`);
            }
          }
        };
        for (let step = 1; step <= STEPS; step++) {
          const c = rnd.chance(0.6) ? worlds[0] : worlds[1];
          const op = pickOp(rnd);
          const problems: string[] = [];
          const names = [op.name];
          if (rnd.chance(RACE_CHANCE)) {
            // Two actions at once (two tabs, a double click): they interleave at every await.
            const other = pickOp(rnd);
            const c2 = rnd.chance(0.7) ? c : c.peer!;
            names.push(other.name);
            log.push(`${step}. race:`);
            for (const world of worlds) world.racing = true;
            await Promise.all([attempt(step, c, op, problems), attempt(step, c2, other, problems)]);
            for (const world of worlds) world.racing = false;
          } else {
            await attempt(step, c, op, problems);
          }
          for (const world of worlds) problems.push(...(await check(world)));
          const fresh = unknown(problems, names);
          if (fresh.length) fail(step, fresh);
        }
      },
      TEST_TIMEOUT_MS,
    );
  }
});

// ---------------------------------------------------------------------------------------------
// Minimal, deterministic regression tests for the bugs the random test found (R-1..R-7). Each
// reproduces the race and asserts the correct result.
//
// Not here: a child's favouriteRewardSymbolIds keeping a deleted picture. No action reaches it
// (nothing fills the field), so the random test cannot hit it; delete-integrity.spec.ts [B-3]
// covers it.

describe('random-ops: fixed bugs, minimal regressions', () => {
  let db: AppDb;
  const pick = (arasaacId: number): SymbolSearchResult => ({
    arasaacId,
    labelUk: `символ ${arasaacId}`,
    imageUrl: `https://static.arasaac.org/pictograms/${arasaacId}/${arasaacId}_500.png`,
    matchedBy: 'pinned',
  });
  const profileDetails = {
    displayName: 'Дитина',
    boardColor: '#ffffff',
    preferredSymbolSize: 'M' as const,
  };

  beforeEach(() => {
    db = setupTestDb();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ArasaacClient,
          useValue: {
            imageUrl: (id: number) => `https://static.arasaac.org/pictograms/${id}/${id}_500.png`,
            fetchImageBlob: async () => PNG(),
          },
        },
      ],
    });
  });
  afterEach(async () => {
    TestBed.inject(SymbolLibraryService).ngOnDestroy();
    await db.delete();
  });

  it('R-1: a board saved with a child deleted in another tab drops the dead profile id', async () => {
    const boards = TestBed.inject(BoardRepository);
    const profile = await TestBed.inject(ChildProfileRepository).create(profileDetails);
    const open = await boards.create('choice'); // tab A opens the editor
    await TestBed.inject(ChildProfileRepository).delete(profile.id); // tab B deletes the child
    const saved = await boards.save({ ...open, childProfileId: profile.id }, open.updatedAt); // tab A saves
    expect(saved.childProfileId).toBeUndefined();
    expect(await findIntegrityViolations(db)).toEqual([]);
  });

  it('R-2: a story saved with a child deleted in another tab drops the dead profile id', async () => {
    const stories = TestBed.inject(StoryRepository);
    const profile = await TestBed.inject(ChildProfileRepository).create(profileDetails);
    const open = await stories.create();
    await TestBed.inject(ChildProfileRepository).delete(profile.id);
    const saved = await stories.save({ ...open, childProfileId: profile.id }, open.updatedAt);
    expect(saved.childProfileId).toBeUndefined();
    expect(await findIntegrityViolations(db)).toEqual([]);
  });

  it('R-3: a board saved with a picture deleted in another tab drops the dead picture id', async () => {
    const boards = TestBed.inject(BoardRepository);
    const library = TestBed.inject(SymbolLibraryService);
    const open = await boards.create('choice');
    const { id } = await library.save(pick(2248)); // tab A picks it in the picture dialog
    await library.deleteSafely(id); // tab B deletes it: nothing uses it yet, so no confirmation
    const items = open.items.map((item, i) => (i === 0 ? { ...item, symbolId: id } : item));
    const saved = await boards.save({ ...open, items }, open.updatedAt); // tab A saves
    expect(saved.items[0].symbolId).toBeNull();
    expect(await findIntegrityViolations(db)).toEqual([]);
  });

  // R-4 is not a bug: a talk cell whose picture is gone keeps its label (and voice) and shows as a
  // label-only tile, the same rule as for imported files (see integrity.ts policy).
  it('R-4: a talk board saved with a picture deleted in another tab keeps the cell as a label-only tile', async () => {
    const talk = TestBed.inject(TalkBoardRepository);
    const library = TestBed.inject(SymbolLibraryService);
    const open = await talk.create('Дошка');
    const { id } = await library.save(pick(2248));
    await library.deleteSafely(id);
    const cells = open.cells.map((cell, i) => (i === 0 ? { symbolId: id, label: 'вода' } : cell));
    await talk.save({ ...open, cells });
    expect(await findIntegrityViolations(db)).toEqual([]);
    expect((await talk.get(open.id))?.cells[0]).toMatchObject({ symbolId: id, label: 'вода' });
  });

  it.each(['first template', 'template with a reward'])(
    'R-5: a board made from the %s keeps every picture when they are deleted while it is made',
    async (which) => {
      const boards = TestBed.inject(BoardRepository);
      const library = TestBed.inject(SymbolLibraryService);
      const template =
        which === 'first template' ? BOARD_TEMPLATES[0] : BOARD_TEMPLATES.find((t) => t.reward)!;
      const create = boards.create.bind(boards);
      // The template has saved its pictures; before the board is stored, another tab deletes them
      // (nothing uses them yet) or restores a backup over everything.
      vi.spyOn(boards, 'create').mockImplementation(async (...args) => {
        for (const id of await db.symbols.toCollection().primaryKeys()) {
          await library.deleteSafely(id);
        }
        return create(...args);
      });
      const board = await TestBed.inject(BoardTemplateService).create(template);
      expect(await findIntegrityViolations(db)).toEqual([]);
      // Every picture the template uses (steps and reward) is back, and the board shows each one.
      const expected = [
        ...new Set(
          [...template.steps, ...(template.reward ? [template.reward] : [])].map(
            (step) => `arasaac:${pinnedId(step.word)}`,
          ),
        ),
      ];
      expect(expected.length).toBeGreaterThan(0);
      expect((await db.symbols.bulkGet(expected)).every(Boolean)).toBe(true);
      const shown = [...board.items, ...(board.reward ? [board.reward] : [])].map(
        (item) => item.symbolId,
      );
      for (const id of expected) expect(shown).toContain(id);
      expect(await db.symbols.count()).toBe(expected.length);
    },
  );

  it('R-6: a duplicate of a board never copies a child deleted at the same time', async () => {
    const boards = TestBed.inject(BoardRepository);
    const profiles = TestBed.inject(ChildProfileRepository);
    const profile = await profiles.create(profileDetails);
    const board = await boards.create('choice', { childProfileId: profile.id });
    // Another tab deletes the child while the copy is made: either order is consistent.
    const [copy] = await Promise.all([boards.duplicate(board.id), profiles.delete(profile.id)]);
    expect(await findIntegrityViolations(db)).toEqual([]);
    expect((await boards.get(copy.id))?.childProfileId).toBeUndefined();
  });

  it('R-6: a duplicate drops references that are already dead in the source board', async () => {
    const boards = TestBed.inject(BoardRepository);
    const board = await boards.create('choice');
    // A stored board with a dead child and picture (e.g. from a copy made before the fix).
    await db.boards.put({
      ...board,
      childProfileId: 'gone',
      items: board.items.map((item, i) => (i === 0 ? { ...item, symbolId: 'arasaac:404' } : item)),
    });
    const copy = await boards.duplicate(board.id);
    expect(copy.childProfileId).toBeUndefined();
    expect(copy.items[0].symbolId).toBeNull();
  });

  it('R-7: a talk board saved with a clip wiped by a restore in another tab drops the dead clip id', async () => {
    const talk = TestBed.inject(TalkBoardRepository);
    const backups = TestBed.inject(BackupService);
    const open = await talk.create(
      'Дошка',
      [{ symbolId: 'arasaac:1', label: 'вода' }],
      [
        {
          id: 'arasaac:1',
          source: 'arasaac',
          sourceId: '1',
          labelUk: 'вода',
          keywords: [],
          attribution: '',
        },
      ],
    );
    const file = await backups.exportBackup();
    const clipId = await TestBed.inject(RecordingRepository).add(clip(), 1000); // tab A records
    await backups.importBackup(file, 'replace'); // tab B restores a backup: the new clip is wiped
    const cells = open.cells.map((cell, i) =>
      i === 0 && cell ? { ...cell, recordingId: clipId } : cell,
    );
    const saved = await talk.save({ ...open, cells }); // tab A saves the cell with its clip
    expect(saved.cells[0]?.recordingId).toBeUndefined();
    expect(saved.cells[0]?.label).toBe('вода');
    expect(await findIntegrityViolations(db)).toEqual([]);
  });
});
