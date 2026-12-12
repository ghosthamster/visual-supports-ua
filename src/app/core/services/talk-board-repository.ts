import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import type { SymbolRecord } from '../models';
import { recordingIdsOf } from '../recording';
import { grid, GRID_SIZES, TalkBoard, validTalkBoard } from '../talk-board';
import { APP_DB } from './app-db';
import { newId } from './record-utils';
import { deleteUnreferencedRecordings, recordingCleanupTables } from './recording-cleanup';

@Injectable({ providedIn: 'root' })
export class TalkBoardRepository {
  private readonly db = inject(APP_DB);
  readonly boards = liveQuery(() => this.db.talkBoards.orderBy('updatedAt').reverse().toArray());

  async create(
    title = 'Нова дошка',
    cells: TalkBoard['cells'] = [],
    pictures: SymbolRecord[] = [],
  ) {
    const count = Math.max(grid('3×4').count, cells.length);
    const size = GRID_SIZES.find((candidate) => grid(candidate).count >= count);
    if (!size) throw new Error('Забагато клітинок для дошки.');
    const now = Date.now();
    const board: TalkBoard = {
      id: newId(),
      title,
      size,
      cells: Array.from({ length: grid(size).count }, (_, i) => cells[i] ?? null),
      sentence: false,
      sound: true,
      createdAt: now,
      updatedAt: now,
    };
    if (!validTalkBoard(board)) throw new Error('Перевірте назву дошки та підписи.');
    const { symbols, talkBoards } = this.db;
    await this.db.transaction('rw', talkBoards, symbols, async () => {
      // Keep local favourites, renames and cached images for existing starter symbols.
      const unique = [...new Map(pictures.map((p) => [p.id, p])).values()];
      const existing = await symbols.bulkGet(unique.map((p) => p.id));
      await symbols.bulkAdd(unique.filter((_, i) => !existing[i]));
      await talkBoards.add(board);
    });
    return board;
  }

  get(id: string) {
    return this.db.talkBoards.get(id);
  }

  async pictures(board: TalkBoard) {
    const ids = new Set(board.cells.flatMap((cell) => (cell ? [cell.symbolId] : [])));
    const records = await this.db.symbols.bulkGet([...ids]);
    return new Map(records.flatMap((record) => (record ? [[record.id, record] as const] : [])));
  }

  /**
   * Persists `board`. Recordings the previous revision used and this one no longer does are
   * deleted in the same transaction (unless another board or scale still uses them), so a failed
   * save never loses a recording and a successful one leaves no orphans.
   */
  save(board: TalkBoard): Promise<TalkBoard> {
    const { talkBoards } = this.db;
    return this.db.transaction('rw', recordingCleanupTables(this.db), async () => {
      const current = await this.get(board.id);
      if (!current || current.updatedAt !== board.updatedAt) {
        throw new Error('Дошку вже змінено або видалено. Відкрийте її знову.');
      }
      if (!validTalkBoard(board)) throw new Error('Перевірте назву дошки та підписи.');
      const saved = {
        ...board,
        title: board.title.trim(),
        updatedAt: Math.max(Date.now(), current.updatedAt + 1),
      };
      await talkBoards.put(saved);
      const kept = new Set(recordingIdsOf(saved.cells));
      await deleteUnreferencedRecordings(
        this.db,
        recordingIdsOf(current.cells).filter((id) => !kept.has(id)),
      );
      return saved;
    });
  }

  /** Deletes the board together with the teacher recordings only it uses. */
  delete(id: string) {
    const { talkBoards } = this.db;
    return this.db.transaction('rw', recordingCleanupTables(this.db), async () => {
      const board = await talkBoards.get(id);
      await talkBoards.delete(id);
      await deleteUnreferencedRecordings(this.db, recordingIdsOf(board?.cells ?? []));
    });
  }
}
