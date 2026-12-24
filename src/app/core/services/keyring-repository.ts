import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import { stamped, withoutContentEdit } from '../content-edit';
import {
  clearKeyringSymbol,
  KEYRING_SET_DEFAULTS,
  type KeyringCard,
  type KeyringSet,
  MAX_KEYRING_TITLE_LENGTH,
  validKeyringSet,
} from '../keyring';
import type { SymbolRecord } from '../models';
import { APP_DB } from './app-db';
import { copyTitle, newId } from './record-utils';
import { deleteWithUndo, type UndoDelete } from './undo-delete';

export interface CreateKeyringSetOptions {
  title?: string;
  /** Cards without an `id` get one. */
  cards?: readonly (Omit<KeyringCard, 'id'> & { id?: string })[];
  /** Pictures the cards use; added to the library unless a symbol with that id already exists. */
  pictures?: readonly SymbolRecord[];
  defaults?: Partial<
    Pick<KeyringSet, 'size' | 'labelPosition' | 'letterCase' | 'fontFamily' | 'holeCorner'>
  >;
}

const invalidMessage = 'Перевірте назву набору та підписи карток.';

function normalizeCard(card: KeyringCard): KeyringCard {
  return {
    id: card.id,
    symbolId: card.symbolId ? card.symbolId.trim() : null,
    label: card.label.trim(),
  };
}

@Injectable({ providedIn: 'root' })
export class KeyringRepository {
  private readonly db = inject(APP_DB);
  readonly sets = liveQuery(() => this.db.keyringSets.orderBy('updatedAt').reverse().toArray());

  async create(options: CreateKeyringSetOptions = {}): Promise<KeyringSet> {
    const now = Date.now();
    const set: KeyringSet = {
      ...KEYRING_SET_DEFAULTS,
      ...options.defaults,
      id: newId(),
      title: (options.title ?? 'Новий набір').trim(),
      cards: (options.cards ?? []).map((card) =>
        normalizeCard({ ...card, id: card.id ?? newId() }),
      ),
      createdAt: now,
      updatedAt: now,
    };
    if (!validKeyringSet(set)) throw new Error(invalidMessage);
    const pictures = [...new Map((options.pictures ?? []).map((p) => [p.id, p])).values()];
    const { symbols, keyringSets } = this.db;
    await this.db.transaction('rw', keyringSets, symbols, async () => {
      if (pictures.length) {
        // Keep local favourites, renames and cached images for existing starter symbols.
        const existing = await symbols.bulkGet(pictures.map((p) => p.id));
        await symbols.bulkAdd(pictures.filter((_, i) => !existing[i]));
      }
      await keyringSets.add(set);
    });
    return set;
  }

  get(id: string): Promise<KeyringSet | undefined> {
    return this.db.keyringSets.get(id);
  }

  list(): Promise<KeyringSet[]> {
    return this.db.keyringSets.orderBy('updatedAt').reverse().toArray();
  }

  async pictures(set: KeyringSet): Promise<Map<string, SymbolRecord>> {
    const ids = new Set(set.cards.flatMap((card) => (card.symbolId ? [card.symbolId] : [])));
    if (!ids.size) return new Map();
    const records = await this.db.symbols.bulkGet([...ids]);
    return new Map(records.flatMap((record) => (record ? [[record.id, record] as const] : [])));
  }

  /**
   * Persists `set`. A card whose picture no longer exists in the library (e.g. a photo deleted
   * in another tab) keeps its label and loses the picture inside the same transaction, so a save
   * never recreates a dangling reference. Callers compare `cards[].symbolId` to detect that.
   */
  save(set: KeyringSet): Promise<KeyringSet> {
    const { keyringSets, symbols } = this.db;
    return this.db.transaction('rw', keyringSets, symbols, async () => {
      const current = await this.get(set.id);
      if (!current || current.updatedAt !== set.updatedAt) {
        throw new Error('Набір вже змінено або видалено. Відкрийте його знову.');
      }
      const ids = [
        ...new Set(set.cards.flatMap((card) => (card.symbolId ? [card.symbolId.trim()] : []))),
      ];
      const found = ids.length ? await symbols.bulkGet(ids) : [];
      const missing = new Set(ids.filter((_, i) => !found[i]));
      const normalized: KeyringSet = {
        ...set,
        title: set.title.trim(),
        cards: set.cards
          .map(normalizeCard)
          .map((card) =>
            card.symbolId && missing.has(card.symbolId) ? { ...card, symbolId: null } : card,
          ),
      };
      if (!validKeyringSet(normalized)) throw new Error(invalidMessage);
      const saved = stamped(current, normalized);
      await keyringSets.put(saved);
      return saved;
    });
  }

  /** A copy with the same content. */
  duplicate(id: string): Promise<KeyringSet> {
    const { keyringSets } = this.db;
    return this.db.transaction('rw', keyringSets, async () => {
      const set = await keyringSets.get(id);
      if (!set) throw new Error('Набір вже видалено.');
      const now = Date.now();
      const copy: KeyringSet = {
        ...withoutContentEdit(set),
        id: newId(),
        title: copyTitle(set.title, MAX_KEYRING_TITLE_LENGTH),
        createdAt: now,
        updatedAt: now,
      };
      await keyringSets.add(copy);
      return copy;
    });
  }

  /** Deletes the set; the result brings it back. */
  delete(id: string): Promise<UndoDelete | undefined> {
    return deleteWithUndo(this.db, this.db.keyringSets, id, {
      pictures: (set) => set.cards.map((card) => card.symbolId),
      clearPicture: clearKeyringSymbol,
    });
  }
}
