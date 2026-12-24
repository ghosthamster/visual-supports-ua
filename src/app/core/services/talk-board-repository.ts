import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import { stamped, withoutContentEdit } from '../content-edit';
import type { SymbolRecord } from '../models';
import { recordingIdsOf } from '../recording';
import { grid, GRID_SIZES, TalkBoard, validTalkBoard } from '../talk-board';
import { APP_DB } from './app-db';
import { copyTitle, newId } from './record-utils';
import { deleteUnreferencedRecordings, recordingCleanupTables } from './recording-cleanup';
import { deleteWithUndo, type UndoDelete } from './undo-delete';

/** The same limit as the title field of the editor. */
const MAX_TITLE_LENGTH = 60;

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

  /** Ids of `ids` that are no longer in the picture library (checked by key only, no images). */
  async missingPictures(ids: Iterable<string>): Promise<Set<string>> {
    const wanted = [...new Set(ids)];
    if (!wanted.length) return new Set();
    const present = new Set(await this.db.symbols.where(':id').anyOf(wanted).primaryKeys());
    return new Set(wanted.filter((id) => !present.has(id)));
  }

  /**
   * Persists `board`. Recordings the previous revision used and this one no longer does are
   * deleted in the same transaction (unless another board or scale still uses them), so a failed
   * save never loses a recording and a successful one leaves no orphans.
   */
  save(board: TalkBoard): Promise<TalkBoard> {
    const { talkBoards, recordings } = this.db;
    return this.db.transaction('rw', [...recordingCleanupTables(this.db)], async () => {
      const current = await this.get(board.id);
      if (!current || current.updatedAt !== board.updatedAt) {
        throw new Error('Дошку вже змінено або видалено. Відкрийте її знову.');
      }
      if (!validTalkBoard(board)) throw new Error('Перевірте назву дошки та підписи.');
      // A cell whose picture is missing is kept as it is (label, clip and the dangling id): the
      // label is the word the child hears, and every view shows it as a label-only tile. Only a
      // clip that no longer exists is dropped, so a save never stores a dangling recording.
      const { cells } = board;
      const clipIds = recordingIdsOf(cells);
      const foundClips = clipIds.length
        ? new Set(await recordings.where('id').anyOf(clipIds).primaryKeys())
        : new Set<string>();
      const saved: TalkBoard = stamped(current, {
        ...board,
        title: board.title.trim(),
        cells: cells.map((cell) => {
          if (!cell?.recordingId || foundClips.has(cell.recordingId)) return cell;
          const copy = { ...cell };
          delete copy.recordingId;
          return copy;
        }),
      });
      await talkBoards.put(saved);
      // Clips of replaced, removed or emptied cells go too, unless another owner still uses them.
      const kept = new Set(recordingIdsOf(saved.cells));
      await deleteUnreferencedRecordings(
        this.db,
        [...recordingIdsOf(current.cells), ...recordingIdsOf(board.cells)].filter(
          (id) => !kept.has(id),
        ),
      );
      return saved;
    });
  }

  /** A copy with the same content; the teacher's recordings, if any, are shared with it. */
  duplicate(id: string): Promise<TalkBoard> {
    const { talkBoards } = this.db;
    return this.db.transaction('rw', talkBoards, async () => {
      const board = await talkBoards.get(id);
      if (!board) throw new Error('Дошку вже видалено.');
      const now = Date.now();
      const copy: TalkBoard = {
        ...withoutContentEdit(board),
        id: newId(),
        title: copyTitle(board.title, MAX_TITLE_LENGTH),
        createdAt: now,
        updatedAt: now,
      };
      await talkBoards.add(copy);
      return copy;
    });
  }

  /**
   * Deletes the board with the teacher recordings only it uses; the result brings it back. As in
   * `save`, a cell whose picture was deleted meanwhile keeps its word, clip and dangling id.
   */
  delete(id: string): Promise<UndoDelete | undefined> {
    return deleteWithUndo(this.db, this.db.talkBoards, id, {
      pictures: () => [],
      clearPicture: (board) => board,
      recordings: {
        ids: (board) => recordingIdsOf(board.cells),
        map: (board, change) => ({
          ...board,
          cells: board.cells.map((cell) => cell && change(cell)),
        }),
      },
    });
  }
}
