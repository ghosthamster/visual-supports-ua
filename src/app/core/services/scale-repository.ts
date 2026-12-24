import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import { stamped, withoutContentEdit } from '../content-edit';
import type { SymbolRecord } from '../models';
import {
  clearScaleSymbol,
  defaultScaleLevels,
  MAX_SCALE_TITLE_LENGTH,
  type Scale,
  type ScaleLevel,
  type ScaleLevelCount,
  type ScaleOrientation,
  validScale,
} from '../scale';
import { recordingIdsOf } from '../recording';
import { APP_DB } from './app-db';
import { copyTitle, newId } from './record-utils';
import { deleteUnreferencedRecordings, recordingCleanupTables } from './recording-cleanup';
import { deleteWithUndo, type UndoDelete } from './undo-delete';

export interface CreateScaleOptions {
  title?: string;
  levelCount?: ScaleLevelCount;
  orientation?: ScaleOrientation;
  levels?: ScaleLevel[];
  pictures?: SymbolRecord[];
  sound?: boolean;
}

export interface SaveScaleOptions {
  /** Recordings that must survive this save even though no level uses them any more. */
  keepRecordings?: Iterable<string>;
}

function normalizeLevel(level: ScaleLevel, index: number): ScaleLevel {
  const description = level.description?.trim();
  const strategy = level.strategy?.trim();
  return {
    number: index + 1,
    color: level.color.trim(),
    label: level.label.trim(),
    ...(description ? { description } : {}),
    symbolId: level.symbolId ? level.symbolId.trim() : null,
    ...(strategy ? { strategy } : {}),
    ...(level.recordingId ? { recordingId: level.recordingId } : {}),
  };
}

@Injectable({ providedIn: 'root' })
export class ScaleRepository {
  private readonly db = inject(APP_DB);
  readonly scales = liveQuery(() => this.db.scales.orderBy('updatedAt').reverse().toArray());

  async create(options: CreateScaleOptions = {}): Promise<Scale> {
    const levelCount: ScaleLevelCount = options.levelCount ?? 5;
    const orientation: ScaleOrientation = options.orientation ?? 'vertical';
    const rawLevels = options.levels ?? defaultScaleLevels(levelCount);
    const now = Date.now();
    const scale: Scale = {
      id: newId(),
      title: (options.title ?? 'Нова шкала').trim(),
      levelCount,
      levels: rawLevels.map(normalizeLevel),
      orientation,
      sound: options.sound ?? true,
      createdAt: now,
      updatedAt: now,
    };
    if (!validScale(scale)) {
      throw new Error('Перевірте назву шкали та підписи рівнів.');
    }
    const pictures = options.pictures ?? [];
    const { symbols, scales } = this.db;
    await this.db.transaction('rw', scales, symbols, async () => {
      if (pictures.length) {
        // Keep local favourites, renames and cached images for existing starter symbols.
        const unique = [...new Map(pictures.map((p) => [p.id, p])).values()];
        const existing = await symbols.bulkGet(unique.map((p) => p.id));
        await symbols.bulkAdd(unique.filter((_, i) => !existing[i]));
      }
      await scales.add(scale);
    });
    return scale;
  }

  get(id: string): Promise<Scale | undefined> {
    return this.db.scales.get(id);
  }

  list(): Promise<Scale[]> {
    return this.db.scales.orderBy('updatedAt').reverse().toArray();
  }

  async pictures(scale: Scale): Promise<Map<string, SymbolRecord>> {
    const ids = new Set(scale.levels.flatMap((level) => (level.symbolId ? [level.symbolId] : [])));
    if (!ids.size) return new Map();
    const records = await this.db.symbols.bulkGet([...ids]);
    return new Map(records.flatMap((record) => (record ? [[record.id, record] as const] : [])));
  }

  /**
   * Persist `scale`. Pictures that no longer exist in the library (e.g. a photo deleted in
   * another tab) are dropped from the saved levels inside the same transaction, so a save can
   * never recreate a dangling reference. Callers compare `levels[].symbolId` to detect that.
   */
  save(scale: Scale, options: SaveScaleOptions = {}): Promise<Scale> {
    const { scales, symbols } = this.db;
    return this.db.transaction('rw', [...recordingCleanupTables(this.db), symbols], async () => {
      const current = await this.get(scale.id);
      if (!current || current.updatedAt !== scale.updatedAt) {
        throw new Error('Шкалу вже змінено або видалено. Відкрийте її знову.');
      }
      const ids = [
        ...new Set(scale.levels.flatMap((l) => (l.symbolId ? [l.symbolId.trim()] : []))),
      ];
      const found = ids.length ? await symbols.bulkGet(ids) : [];
      const missing = new Set(ids.filter((_, i) => !found[i]));
      const normalized: Scale = {
        ...scale,
        title: scale.title.trim(),
        levels: scale.levels
          .map(normalizeLevel)
          .map((level) =>
            level.symbolId && missing.has(level.symbolId) ? { ...level, symbolId: null } : level,
          ),
      };
      // A spare level may outlive a shared recording deleted by another owner's cleanup.
      const recordingIds = recordingIdsOf(normalized.levels);
      if (recordingIds.length) {
        const existing = new Set(
          await this.db.recordings.where('id').anyOf(recordingIds).primaryKeys(),
        );
        for (const level of normalized.levels) {
          if (level.recordingId && !existing.has(level.recordingId)) delete level.recordingId;
        }
      }
      if (!validScale(normalized)) {
        throw new Error('Перевірте назву шкали та підписи рівнів.');
      }
      const saved = stamped(current, normalized);
      await scales.put(saved);
      // Recordings of replaced or removed levels go in the same transaction as the save, unless
      // the editor still holds them (levels cut off by a lower level count can be restored).
      const kept = new Set([
        ...recordingIdsOf(normalized.levels),
        ...(options.keepRecordings ?? []),
      ]);
      await deleteUnreferencedRecordings(
        this.db,
        recordingIdsOf(current.levels).filter((id) => !kept.has(id)),
      );
      return saved;
    });
  }

  /** A copy with the same content; the teacher's recordings, if any, are shared with it. */
  duplicate(id: string): Promise<Scale> {
    const { scales } = this.db;
    return this.db.transaction('rw', scales, async () => {
      const scale = await scales.get(id);
      if (!scale) throw new Error('Шкалу вже видалено.');
      const now = Date.now();
      const copy: Scale = {
        ...withoutContentEdit(scale),
        id: newId(),
        title: copyTitle(scale.title, MAX_SCALE_TITLE_LENGTH),
        createdAt: now,
        updatedAt: now,
      };
      await scales.add(copy);
      return copy;
    });
  }

  /** Deletes the scale with the teacher recordings only it uses; the result brings it back. */
  delete(id: string): Promise<UndoDelete | undefined> {
    return deleteWithUndo(this.db, this.db.scales, id, {
      pictures: (scale) => scale.levels.map((level) => level.symbolId),
      clearPicture: clearScaleSymbol,
      recordings: {
        ids: (scale) => recordingIdsOf(scale.levels),
        map: (scale, change) => ({ ...scale, levels: scale.levels.map(change) }),
      },
    });
  }
}
