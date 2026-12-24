import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import { stamped, withoutContentEdit } from '../content-edit';
import type { SymbolRecord } from '../models';
import {
  clearPassportSymbol,
  emptyPassportSections,
  MAX_PASSPORT_NAME_LENGTH,
  PASSPORT_SECTION_IDS,
  passportSymbolIds,
  type Passport,
  type PassportItem,
  type PassportSections,
  validPassport,
} from '../passport';
import { APP_DB } from './app-db';
import { newId } from './record-utils';
import { deleteWithUndo, type UndoDelete } from './undo-delete';

export class PassportConflictError extends Error {
  constructor() {
    super('Паспорт уже змінено або видалено. Відкрийте його знову.');
  }
}

export interface CreatePassportOptions {
  name?: string;
  age?: string;
  photoId?: string | null;
  sections?: Partial<PassportSections>;
  /** Starter pictograms of a template; stored unless the library already has them. */
  pictures?: SymbolRecord[];
}

const COPY_SUFFIX = ' (копія)';

function normalizeItem(item: PassportItem): PassportItem {
  return { text: item.text.trim(), symbolId: item.symbolId ? item.symbolId.trim() : null };
}

/** Trims every text and drops items that have neither text nor picture. */
function normalizeSections(sections: Partial<PassportSections>): PassportSections {
  const result = emptyPassportSections();
  for (const id of PASSPORT_SECTION_IDS) {
    result[id] = (sections[id] ?? [])
      .map(normalizeItem)
      .filter((item) => item.text || item.symbolId);
  }
  return result;
}

function copyOf(passport: Passport, now: number): Passport {
  const base = passport.name
    .trimEnd()
    .replace(/(?:\s+\(копія\))+$/, '')
    .slice(0, MAX_PASSPORT_NAME_LENGTH - COPY_SUFFIX.length);
  return {
    ...withoutContentEdit(passport),
    id: newId(),
    name: base ? base + COPY_SUFFIX : '',
    sections: normalizeSections(passport.sections),
    createdAt: now,
    updatedAt: now,
  };
}

@Injectable({ providedIn: 'root' })
export class PassportRepository {
  private readonly db = inject(APP_DB);
  readonly passports = liveQuery(() => this.list());

  async create(options: CreatePassportOptions = {}): Promise<Passport> {
    const now = Date.now();
    const passport: Passport = {
      id: newId(),
      name: (options.name ?? '').trim(),
      age: (options.age ?? '').trim(),
      photoId: options.photoId ?? null,
      sections: normalizeSections(options.sections ?? {}),
      createdAt: now,
      updatedAt: now,
    };
    if (!validPassport(passport)) {
      throw new Error('Перевірте ім’я та тексти паспорта: деякі з них задовгі.');
    }
    const pictures = options.pictures ?? [];
    const { passports, symbols } = this.db;
    await this.db.transaction('rw', passports, symbols, async () => {
      if (pictures.length) {
        // Keep local favourites, renames and cached images of symbols the library already has.
        const unique = [...new Map(pictures.map((picture) => [picture.id, picture])).values()];
        const existing = await symbols.bulkGet(unique.map((picture) => picture.id));
        await symbols.bulkAdd(unique.filter((_, index) => !existing[index]));
      }
      await passports.add(passport);
    });
    return passport;
  }

  get(id: string): Promise<Passport | undefined> {
    return this.db.passports.get(id);
  }

  list(): Promise<Passport[]> {
    return this.db.passports.orderBy('updatedAt').reverse().toArray();
  }

  /** The library records of the photo and of every item picture that still exists. */
  async pictures(passport: Passport): Promise<Map<string, SymbolRecord>> {
    const ids = passportSymbolIds(passport);
    if (!ids.length) return new Map();
    const records = await this.db.symbols.bulkGet(ids);
    return new Map(records.flatMap((record) => (record ? [[record.id, record] as const] : [])));
  }

  /**
   * Persist `passport`. It must carry the `updatedAt` it was loaded with, so a copy that was
   * changed or deleted elsewhere is never overwritten silently. Pictures that no longer exist in
   * the library are dropped inside the same transaction, so a save never creates a dangling
   * reference; callers compare the returned ids to notice that. Empty items are not stored.
   */
  save(passport: Passport): Promise<Passport> {
    const { passports, symbols } = this.db;
    return this.db.transaction('rw', passports, symbols, async () => {
      const current = await passports.get(passport.id);
      if (!current || current.updatedAt !== passport.updatedAt) throw new PassportConflictError();
      const normalized: Passport = {
        ...passport,
        name: passport.name.trim(),
        age: passport.age.trim(),
        sections: normalizeSections(passport.sections),
      };
      const ids = passportSymbolIds(normalized);
      const found = ids.length ? await symbols.bulkGet(ids) : [];
      const missing = new Set(ids.filter((_, index) => !found[index]));
      if (missing.size) {
        normalized.photoId =
          normalized.photoId && missing.has(normalized.photoId) ? null : normalized.photoId;
        for (const id of PASSPORT_SECTION_IDS) {
          normalized.sections[id] = normalized.sections[id]
            .map((item) =>
              item.symbolId && missing.has(item.symbolId) ? { ...item, symbolId: null } : item,
            )
            .filter((item) => item.text || item.symbolId);
        }
      }
      if (!validPassport(normalized)) {
        throw new Error('Перевірте ім’я та тексти паспорта: деякі з них задовгі.');
      }
      const saved = stamped(current, normalized);
      await passports.put(saved);
      return saved;
    });
  }

  async duplicate(id: string): Promise<Passport> {
    const { passports } = this.db;
    return this.db.transaction('rw', passports, async () => {
      const passport = await passports.get(id);
      if (!passport) throw new PassportConflictError();
      const copy = copyOf(passport, Date.now());
      await passports.add(copy);
      return copy;
    });
  }

  /** Deletes the passport; the result, which holds the child's details, brings it back. */
  delete(id: string): Promise<UndoDelete | undefined> {
    return deleteWithUndo(this.db, this.db.passports, id, {
      pictures: passportSymbolIds,
      clearPicture: clearPassportSymbol,
    });
  }
}
