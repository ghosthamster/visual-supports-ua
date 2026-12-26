import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import { stamped, withoutContentEdit } from '../content-edit';
import type {
  AppSettings,
  Board,
  BoardItem,
  BoardType,
  ScheduleShowMode,
  SymbolRecord,
} from '../models';
import { type PictureSwap, swapPicture } from '../picture-swap';
import { isCancelled, tidyPlan } from '../plan-change';
import { parseDays, resetProgress, resizeWeek, usualBoard } from '../week';
import { boardRecordingIds, type RecordingRecord, withoutRecording } from '../recording';
import { APP_DB } from './app-db';
import { copiesForEach, type CopyFor, newId } from './record-utils';
import {
  recordingCleanupTables,
  retireRecordings,
  storeDraftRecordings,
} from './recording-cleanup';
import { SettingsService } from './settings.service';
import { deleteWithUndo, type UndoDelete } from './undo-delete';

export class BoardDeletedError extends Error {}
export class BoardConflictError extends Error {}

const titles: Record<BoardType, string> = {
  firstThen: 'Спочатку / Потім',
  schedule: 'Візуальний розклад',
  token: 'Жетонна дошка',
  choice: 'Дошка вибору',
  week: 'Тиждень',
};

function checkWeek(board: Board): void {
  if (board.type === 'week' && !parseDays(board.days, board.items.length)) {
    throw new Error('Перевірте кількість днів і карток у розкладі.');
  }
}

function emptyItem(): BoardItem {
  return { symbolId: null, done: false };
}

export function resizeTokens(board: Board, count: 3 | 5 | 10): Board {
  return {
    ...board,
    style: { ...board.style, tokenCount: count },
    items: Array.from({ length: count }, (_, i) =>
      board.items[i] ? { ...board.items[i] } : emptyItem(),
    ),
  };
}

export function boardUsesSymbol(board: Board, symbolId: string): boolean {
  return (
    board.items.some((item) => item.symbolId === symbolId) ||
    board.reward?.symbolId === symbolId ||
    board.style.tokenShape === symbolId
  );
}

/** Every picture id a board refers to (the built-in token shapes are not pictures). */
function boardSymbolIds(board: Board): string[] {
  const shape = board.style.tokenShape;
  const ids = [
    ...board.items.map((item) => item.symbolId),
    board.reward?.symbolId,
    shape && shape !== 'star' && shape !== 'smiley' ? shape : undefined,
  ];
  return [...new Set(ids.filter((id): id is string => !!id))];
}

/**
 * Clears every listed picture from the board in one pass, with one new timestamp. A card with a
 * caption of its own keeps it and its recording; without one the word is gone, so its recording
 * goes too and never voices the next picture put there.
 */
export function clearBoardSymbols(
  board: Board,
  symbolIds: ReadonlySet<string>,
  now: number,
): Board {
  const clear = (item: BoardItem): BoardItem => {
    if (!item.symbolId || !symbolIds.has(item.symbolId)) return item;
    const empty = { ...item, symbolId: null, done: false };
    return item.label?.trim() ? empty : withoutRecording(empty);
  };
  const shape = board.style.tokenShape;
  const cleared: Board = {
    ...board,
    // An empty place is not cancelled, and nothing stands in for it.
    items: tidyPlan(board.items.map(clear)),
    style: {
      ...board.style,
      ...(shape && symbolIds.has(shape) ? { tokenShape: 'star' } : {}),
    },
    updatedAt: Math.max(now, board.updatedAt + 1),
  };
  if (board.reward) cleared.reward = clear(board.reward);
  return cleared;
}

export function clearBoardSymbol(board: Board, symbolId: string, now: number): Board {
  return clearBoardSymbols(board, new Set([symbolId]), now);
}

/** Ticks, headings, colours and recordings stay as they are. */
export function swapBoardPicture(board: Board, swap: PictureSwap): Board {
  const change = (item: BoardItem): BoardItem => {
    const next = swapPicture(item, swap);
    return next === item || item.label?.trim() || !swap.word ? next : { ...next, label: swap.word };
  };
  const swapped: Board = { ...board, items: board.items.map(change) };
  if (board.reward) swapped.reward = change(board.reward);
  if (board.style.tokenShape === swap.from) {
    swapped.style = { ...board.style, tokenShape: swap.to };
  }
  return swapped;
}

/** An empty board of this type, with the letters of the settings. */
export function newBoard(
  type: BoardType,
  { fontFamily, letterCase, labelPosition }: AppSettings,
): Board {
  const now = Date.now();
  let board: Board = {
    id: newId(),
    type,
    title: titles[type],
    items: [],
    style: {
      fontFamily,
      letterCase,
      labelPosition,
      symbolSize: 'M',
      boardColor: '#ffffff',
      highContrast: false,
    },
    createdAt: now,
    updatedAt: now,
  };
  switch (type) {
    case 'firstThen':
      board.items = [
        { ...emptyItem(), heading: 'Спочатку', color: '#dc2626' },
        { ...emptyItem(), heading: 'Потім', color: '#16a34a' },
      ];
      break;
    case 'week':
      board = resizeWeek(board, 5);
      break;
    case 'schedule':
      board.items = Array.from({ length: 5 }, emptyItem);
      board.style.orientation = 'vertical';
      board.style.showDoneColumn = true;
      break;
    case 'token':
      board = resizeTokens(board, 5);
      board.style.tokenShape = 'star';
      board.reward = emptyItem();
      break;
    case 'choice':
      board.items = Array.from({ length: 3 }, emptyItem);
      board.header = 'Я хочу…';
      break;
  }
  return board;
}

@Injectable({ providedIn: 'root' })
export class BoardRepository {
  private readonly db = inject(APP_DB);
  private readonly settings = inject(SettingsService);
  readonly boards = liveQuery(() => this.list());

  async create(
    type: BoardType,
    {
      childProfileId,
      ensureSymbols,
    }: { childProfileId?: string; ensureSymbols?: readonly SymbolRecord[] } = {},
    /** Fills the new board before it is stored, so a half-made board is never saved. */
    customize?: (board: Board) => Board,
  ): Promise<Board> {
    let board = newBoard(type, await this.settings.load());
    const { boards, childProfiles, symbols } = this.db;
    await this.db.transaction('rw', boards, childProfiles, symbols, async () => {
      if (childProfileId) {
        const profile = await childProfiles.get(childProfileId);
        if (!profile) throw new Error('Профіль не знайдено.');
        board.childProfileId = profile.id;
        board.style.boardColor = profile.boardColor;
        board.style.symbolSize = profile.preferredSymbolSize;
      }
      if (customize) board = customize(board);
      checkWeek(board);
      if (ensureSymbols !== undefined) {
        // Pictures the caller saved a moment ago may be deleted by another tab before this
        // transaction. Put them back from the records the caller holds.
        const referenced = boardSymbolIds(board);
        if (referenced.length) {
          const fallbackById = new Map(ensureSymbols.map((record) => [record.id, record]));
          const existing = new Set(await symbols.where(':id').anyOf(referenced).primaryKeys());
          const toRestore: SymbolRecord[] = [];
          for (const id of referenced) {
            if (existing.has(id)) continue;
            const fallback = fallbackById.get(id);
            if (!fallback)
              throw new Error('Одну з піктограм дошки було видалено. Спробуйте ще раз.');
            toRestore.push(fallback);
          }
          if (toRestore.length) await symbols.bulkPut(toRestore);
        }
      }
      await boards.add(board);
    });
    return board;
  }

  async get(id: string): Promise<Board | undefined> {
    return this.db.boards.get(id);
  }

  async list(): Promise<Board[]> {
    return this.db.boards.orderBy('updatedAt').reverse().toArray();
  }

  /** `drafts`: new and undoable clips live in the editor until a saved card refers to them. */
  async save(
    board: Board,
    expectedUpdatedAt = board.updatedAt,
    drafts?: Map<string, RecordingRecord>,
  ): Promise<Board> {
    checkWeek(board);
    const title = board.title.trim();
    if (!title) throw new Error('Введіть назву дошки.');
    return this.update(
      board.id,
      (stored) => {
        // Check inside the write transaction, even if the tab never lost visibility.
        if (stored.updatedAt !== expectedUpdatedAt) throw new BoardConflictError();
        return { ...board, title };
      },
      { dropDeadReferences: true, drafts },
    );
  }

  setDone(board: Board, index: number, done: boolean): Promise<Board> {
    return this.updateProgress(board, (stored) => ({
      ...stored,
      items: stored.items.map((item, i) => (i === index ? { ...item, done } : item)),
    }));
  }

  resetDone(board: Board, day?: number): Promise<Board> {
    return this.updateProgress(board, (stored) => ({
      ...stored,
      items: resetProgress(stored, day),
    }));
  }

  /** Show mode: only the way a schedule is shown changes, so a concurrent rename survives. */
  setShowMode(board: Board, showMode: ScheduleShowMode): Promise<Board> {
    return this.updateProgress(board, (stored) => ({
      ...stored,
      style: { ...stored.style, showMode },
    }));
  }

  setChoice(board: Board, index: number | null): Promise<Board> {
    return this.updateProgress(board, (stored) => ({
      ...stored,
      items: stored.items.map((item, i) => ({ ...item, done: index !== null && i === index })),
    }));
  }

  private updateProgress(shown: Board, patch: (stored: Board) => Board): Promise<Board> {
    return this.update(shown.id, (stored) => {
      // A tap targets the cards the child saw. Allow independent renames and progress
      // updates, but never apply an old index to a different set or order of cards.
      if (
        stored.type !== shown.type ||
        (stored.type === 'week' &&
          (stored.days?.length !== shown.days?.length ||
            stored.days?.some((day, i) => day.count !== shown.days?.[i].count))) ||
        stored.items.length !== shown.items.length ||
        stored.items.some((item, i) => {
          const expected = shown.items[i];
          return (
            item.symbolId !== expected.symbolId ||
            item.label !== expected.label ||
            item.heading !== expected.heading ||
            item.color !== expected.color ||
            isCancelled(item) !== isCancelled(expected)
          );
        })
      ) {
        throw new BoardConflictError();
      }
      return patch(stored);
    });
  }

  /**
   * Writes the patched board. With `dropDeadReferences`, a picture, child or recording deleted in
   * another tab since the editor loaded is dropped inside the same transaction instead of being
   * stored, and recordings the board no longer uses are deleted (their copies go to `drafts`).
   */
  protected update(
    id: string,
    patch: (stored: Board) => Board,
    {
      dropDeadReferences = false,
      drafts,
    }: { dropDeadReferences?: boolean; drafts?: Map<string, RecordingRecord> } = {},
  ): Promise<Board> {
    const { boards } = this.db;
    const write = async () => {
      const stored = await this.requireBoard(id);
      let next = patch(stored);
      if (dropDeadReferences) next = await this.withoutDeadReferences(next, drafts);
      const saved = stamped(stored, next);
      await boards.put(saved);
      if (dropDeadReferences) {
        const kept = new Set(boardRecordingIds(saved));
        await retireRecordings(
          this.db,
          boardRecordingIds(stored).filter((clip) => !kept.has(clip)),
          drafts,
        );
      }
      return saved;
    };
    // Progress taps (done, reset, show mode) need no picture or child checks, so they must not
    // wait for, or block, writes to those tables.
    return dropDeadReferences
      ? this.db.transaction('rw', this.referenceTables(), write)
      : this.db.transaction('rw', boards, write);
  }

  /** What a write that checks a board's pictures, child and recordings needs. */
  private referenceTables() {
    return [...recordingCleanupTables(this.db), this.db.symbols, this.db.childProfiles];
  }

  /**
   * Call inside a transaction on {@link referenceTables}. Reads primary keys only. A clip that is
   * only in `drafts` is stored.
   */
  private async withoutDeadReferences(
    board: Board,
    drafts?: ReadonlyMap<string, RecordingRecord>,
  ): Promise<Board> {
    const { symbols, childProfiles } = this.db;
    let next = board;
    const ids = boardSymbolIds(board);
    if (ids.length) {
      const found = new Set(await symbols.where(':id').anyOf(ids).primaryKeys());
      const gone = new Set(ids.filter((id) => !found.has(id)));
      if (gone.size) next = clearBoardSymbols(next, gone, board.updatedAt);
    }
    if (next.childProfileId) {
      const kept = await childProfiles.where(':id').equals(next.childProfileId).primaryKeys();
      if (!kept.length) {
        next = { ...next };
        delete next.childProfileId;
      }
    }
    const lost = await storeDraftRecordings(this.db, boardRecordingIds(next), drafts);
    if (lost.size) {
      const clean = (item: BoardItem) =>
        item.recordingId && lost.has(item.recordingId) ? withoutRecording(item) : item;
      next = { ...next, items: next.items.map(clean) };
      if (next.reward) next.reward = clean(next.reward);
    }
    return next;
  }

  /**
   * A copy with the same content, for the same child or another one, without ticks, tokens or a
   * choice, and with the usual plan; the teacher's recordings, if any, are shared with it.
   */
  async duplicate(id: string, copyFor?: CopyFor): Promise<Board> {
    return (await this.duplicateForEach(id, [copyFor]))[0];
  }

  /** One copy for each child, as {@link duplicate} makes it: all of them or none. */
  async duplicateForEach(id: string, copyFor: readonly CopyFor[]): Promise<Board[]> {
    const { boards, childProfiles } = this.db;
    return this.db.transaction('rw', this.referenceTables(), async () => {
      const board = usualBoard(await this.withoutDeadReferences(await this.requireBoard(id)));
      const now = Date.now();
      const copies = await copiesForEach(board, copyFor, boards, childProfiles, (own, index) => {
        const copy: Board = {
          ...withoutContentEdit(board),
          ...own,
          id: newId(),
          items: resetProgress(board),
          createdAt: now - index, // The list shows the newest first: keep the order of the children.
          updatedAt: now - index,
        };
        if (board.reward) copy.reward = { ...board.reward, done: false };
        if (!own.childProfileId) delete copy.childProfileId;
        return copy;
      });
      await boards.bulkAdd(copies);
      return copies;
    });
  }

  async rename(id: string, title: string): Promise<Board> {
    return this.db.transaction('rw', this.referenceTables(), async () => {
      const board = await this.requireBoard(id);
      return this.save({ ...board, title });
    });
  }

  /** Deletes the board with the teacher recordings only it uses; the result brings it back. */
  delete(id: string): Promise<UndoDelete | undefined> {
    return deleteWithUndo(this.db, this.db.boards, id, {
      pictures: boardSymbolIds,
      clearPicture: clearBoardSymbol,
      recordings: {
        ids: boardRecordingIds,
        map: (board, change) => ({
          ...board,
          items: board.items.map(change),
          ...(board.reward ? { reward: change(board.reward) } : {}),
        }),
      },
    });
  }

  private async requireBoard(id: string): Promise<Board> {
    const board = await this.get(id);
    if (!board) throw new BoardDeletedError('Дошку не знайдено.');
    return board;
  }
}
