import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import type { Board, BoardItem, BoardType, ScheduleShowMode, SymbolRecord } from '../models';
import { clearTalkBoardSymbol, talkBoardUsesSymbol } from '../talk-board';
import { parseDays, resetProgress, resizeWeek } from '../week';
import { APP_DB } from './app-db';
import { newId } from './record-utils';
import { SettingsService } from './settings.service';

export class BoardDeletedError extends Error {}
export class BoardConflictError extends Error {}

const titles: Record<BoardType, string> = {
  firstThen: 'Спочатку / Потім',
  schedule: 'Візуальний розклад',
  token: 'Дошка жетонів',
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

function clearItem(item: BoardItem, symbolId: string): BoardItem {
  return item.symbolId === symbolId ? { ...item, symbolId: null, done: false } : item;
}

export function clearBoardSymbol(board: Board, symbolId: string, now: number): Board {
  const cleared: Board = {
    ...board,
    items: board.items.map((item) => clearItem(item, symbolId)),
    style: {
      ...board.style,
      ...(board.style.tokenShape === symbolId ? { tokenShape: 'star' } : {}),
    },
    updatedAt: Math.max(now, board.updatedAt + 1),
  };
  if (board.reward) cleared.reward = clearItem(board.reward, symbolId);
  return cleared;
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
    const { fontFamily, letterCase, labelPosition } = await this.settings.load();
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
        board.header = 'Я хочу...';
        break;
    }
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
          const existing = await symbols.bulkGet(referenced);
          const toRestore: SymbolRecord[] = [];
          for (let i = 0; i < referenced.length; i++) {
            if (existing[i]) continue;
            const fallback = fallbackById.get(referenced[i]);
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

  async save(board: Board, expectedUpdatedAt = board.updatedAt): Promise<Board> {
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
      true,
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
            item.color !== expected.color
          );
        })
      ) {
        throw new BoardConflictError();
      }
      return patch(stored);
    });
  }

  /**
   * Writes the patched board. With `dropDeadReferences`, a picture or child deleted in another
   * tab since the editor loaded is dropped inside the same transaction instead of being stored.
   */
  private update(
    id: string,
    patch: (stored: Board) => Board,
    dropDeadReferences = false,
  ): Promise<Board> {
    const { boards, symbols, childProfiles } = this.db;
    return this.db.transaction('rw', boards, symbols, childProfiles, async () => {
      const stored = await this.requireBoard(id);
      let next = patch(stored);
      if (dropDeadReferences) next = await this.withoutDeadReferences(next);
      const saved = { ...next, updatedAt: Math.max(Date.now(), stored.updatedAt + 1) };
      await boards.put(saved);
      return saved;
    });
  }

  /** Call inside a transaction on boards' symbol and child tables. */
  private async withoutDeadReferences(board: Board): Promise<Board> {
    const { symbols, childProfiles } = this.db;
    let next = board;
    const ids = boardSymbolIds(board);
    if (ids.length) {
      const found = await symbols.bulkGet(ids);
      for (let i = 0; i < ids.length; i++) {
        if (!found[i]) next = clearBoardSymbol(next, ids[i], board.updatedAt);
      }
    }
    if (next.childProfileId && !(await childProfiles.get(next.childProfileId))) {
      next = { ...next };
      delete next.childProfileId;
    }
    return next;
  }

  async duplicate(id: string): Promise<Board> {
    const { boards, symbols, childProfiles } = this.db;
    return this.db.transaction('rw', boards, symbols, childProfiles, async () => {
      const board = await this.requireBoard(id);
      const now = Date.now();
      const copy: Board = {
        ...(await this.withoutDeadReferences(board)),
        id: newId(),
        title: board.title.trimEnd().replace(/(?:\s+\(копія\))+$/, '') + ' (копія)',
        createdAt: now,
        updatedAt: now,
      };
      await boards.add(copy);
      return copy;
    });
  }

  async rename(id: string, title: string): Promise<Board> {
    const { boards, symbols, childProfiles } = this.db;
    return this.db.transaction('rw', boards, symbols, childProfiles, async () => {
      const board = await this.requireBoard(id);
      return this.save({ ...board, title });
    });
  }

  async delete(id: string): Promise<void> {
    await this.db.boards.delete(id);
  }

  /** Counts regular and communication boards once each, including hidden cells. */
  async countBoardsUsingSymbol(symbolId: string): Promise<number> {
    const { boards, talkBoards } = this.db;
    return this.db.transaction('r', boards, talkBoards, async () => {
      const [regular, talk] = await Promise.all([
        boards.filter((board) => boardUsesSymbol(board, symbolId)).count(),
        talkBoards.filter((board) => talkBoardUsesSymbol(board, symbolId)).count(),
      ]);
      return regular + talk;
    });
  }

  /** Clears every reference on both kinds of board and returns how many boards changed. */
  async removeSymbolReferences(symbolId: string): Promise<number> {
    const { boards, talkBoards } = this.db;
    return this.db.transaction('rw', boards, talkBoards, async () => {
      const affected = await boards.filter((board) => boardUsesSymbol(board, symbolId)).toArray();
      const affectedTalk = await talkBoards
        .filter((board) => talkBoardUsesSymbol(board, symbolId))
        .toArray();
      const now = Date.now();
      for (const board of affected) {
        await boards.put(clearBoardSymbol(board, symbolId, now));
      }
      for (const board of affectedTalk) {
        await talkBoards.put(clearTalkBoardSymbol(board, symbolId, now));
      }
      return affected.length + affectedTalk.length;
    });
  }

  private async requireBoard(id: string): Promise<Board> {
    const board = await this.get(id);
    if (!board) throw new BoardDeletedError('Дошку не знайдено.');
    return board;
  }
}
