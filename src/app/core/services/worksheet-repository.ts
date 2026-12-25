import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import { stamped, withoutContentEdit } from '../content-edit';
import {
  cleanWorksheet,
  clearWorksheetSymbol,
  kindTitle,
  mapWorksheetPictures,
  MAX_WORKSHEET_TITLE_LENGTH,
  type Worksheet,
  type WorksheetContent,
  worksheetSymbolIds,
} from '../worksheet';
import { APP_DB } from './app-db';
import { copyTitle, newId } from './record-utils';
import { deleteWithUndo, type UndoDelete } from './undo-delete';

/** The stored worksheet is no longer the one the editor opened. */
export class WorksheetChangedError extends Error {
  constructor(readonly deleted: boolean) {
    super(
      deleted ? 'Це завдання видалено в іншій вкладці.' : 'Це завдання змінено в іншій вкладці.',
    );
  }
}

@Injectable({ providedIn: 'root' })
export class WorksheetRepository {
  private readonly db = inject(APP_DB);
  readonly worksheets = liveQuery(() => this.list());

  /** An empty title becomes the name of the kind. */
  create(content: WorksheetContent): Promise<Worksheet> {
    const now = Date.now();
    const title = content.title.trim() || kindTitle(content.kind);
    const { worksheets, symbols } = this.db;
    return this.db.transaction('rw', worksheets, symbols, async () => {
      const sheet = await this.storable({
        ...content,
        title,
        id: newId(),
        createdAt: now,
        updatedAt: now,
      });
      await worksheets.add(sheet);
      return sheet;
    });
  }

  get(id: string): Promise<Worksheet | undefined> {
    return this.db.worksheets.get(id);
  }

  list(): Promise<Worksheet[]> {
    return this.db.worksheets.orderBy('updatedAt').reverse().toArray();
  }

  /**
   * Stores `content` over the version with the date `revision`; when that is not the stored one any
   * more, throws {@link WorksheetChangedError}.
   */
  save(id: string, content: WorksheetContent, revision: number): Promise<Worksheet> {
    const { worksheets, symbols } = this.db;
    return this.db.transaction('rw', worksheets, symbols, async () => {
      const current = await worksheets.get(id);
      if (current?.updatedAt !== revision) throw new WorksheetChangedError(!current);
      const { createdAt, updatedAt } = current;
      const next = await this.storable({ ...content, id, createdAt, updatedAt });
      const saved = stamped(current, next);
      await worksheets.put(saved);
      return saved;
    });
  }

  /** A copy with the same content. */
  duplicate(id: string): Promise<Worksheet> {
    const { worksheets } = this.db;
    return this.db.transaction('rw', worksheets, async () => {
      const sheet = await worksheets.get(id);
      if (!sheet) throw new Error('Завдання вже видалено.');
      const now = Date.now();
      const copy: Worksheet = {
        ...withoutContentEdit(sheet),
        id: newId(),
        title: copyTitle(sheet.title, MAX_WORKSHEET_TITLE_LENGTH),
        createdAt: now,
        updatedAt: now,
      };
      await worksheets.add(copy);
      return copy;
    });
  }

  /** Deletes the worksheet; the result brings it back. */
  delete(id: string): Promise<UndoDelete | undefined> {
    return deleteWithUndo(this.db, this.db.worksheets, id, {
      pictures: worksheetSymbolIds,
      clearPicture: clearWorksheetSymbol,
    });
  }

  /**
   * Checked, and without pictures the library no longer has (a photo deleted in another tab), so a
   * save never recreates a reference to nothing. Call it inside the transaction of the write.
   */
  private async storable(sheet: Worksheet): Promise<Worksheet> {
    const clean = cleanWorksheet(sheet);
    if (!clean) throw new Error('Перевірте налаштування завдання.');
    const ids = worksheetSymbolIds(clean);
    if (!ids.length) return clean;
    const found = new Set(await this.db.symbols.where(':id').anyOf(ids).primaryKeys());
    const missing = new Set(ids.filter((id) => !found.has(id)));
    return missing.size
      ? mapWorksheetPictures(clean, (key) => (missing.has(key) ? null : key))
      : clean;
  }
}
