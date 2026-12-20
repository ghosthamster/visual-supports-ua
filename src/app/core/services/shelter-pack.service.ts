import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import type { AppSettings } from '../models';
import {
  normalizeShelterPack,
  shelterSlotId,
  type ShelterPack,
  type ShelterSlot,
  withShelterSlot,
} from '../shelter-pack';
import { APP_DB } from './app-db';
import { DEFAULT_SETTINGS } from './settings.service';

/**
 * Reads and writes `AppSettings.shelterPack`: the ids of the teacher's shelter supports. Every
 * write is one read-modify-write transaction on the settings row, so two tabs, or a pack write and
 * a save of the general settings, never lose each other's change. Building the pack (making the
 * boards, stories …) is `ShelterPackBuilder`, in the lazy shelter section.
 */
@Injectable({ providedIn: 'root' })
export class ShelterPackService {
  private readonly db = inject(APP_DB);
  /**
   * The stored pack, live: it changes when another tab, a backup restore or this page writes it.
   * An empty object stands for «no pack», so that «not read yet» stays the only undefined.
   */
  readonly pack = liveQuery(async (): Promise<ShelterPack> => (await this.read()) ?? {});

  async read(): Promise<ShelterPack | undefined> {
    return normalizeShelterPack((await this.db.settings.get('app'))?.shelterPack);
  }

  /** Applies `change` to the stored pack in one transaction and returns what was stored. */
  update(
    change: (pack: ShelterPack | undefined) => ShelterPack | undefined,
  ): Promise<ShelterPack | undefined> {
    return this.db.transaction('rw', this.db.settings, async () => {
      const stored = await this.db.settings.get('app');
      const next = normalizeShelterPack(change(normalizeShelterPack(stored?.shelterPack)));
      // No general settings saved yet: store the defaults with it, so a backup stays valid.
      const settings: AppSettings = { ...(stored ?? DEFAULT_SETTINGS) };
      if (next) settings.shelterPack = next;
      else delete settings.shelterPack;
      await this.db.settings.put(settings);
      return next;
    });
  }

  /** Points a slot at `id`, or empties it when `id` is undefined. */
  setSlot(slot: ShelterSlot, id: string | undefined): Promise<ShelterPack | undefined> {
    return this.update((pack) => withShelterSlot(pack, slot, id));
  }

  /**
   * Makes a slot's item and points the slot at it in ONE transaction, so a crash, a full disk or a
   * closed tab can never leave a copy nobody points at (a retry would make a second one). The slot
   * is read inside the same transaction: when it is no longer empty (another tab chose or made an
   * item meanwhile) nothing is made, so that choice wins. `create` must only write to the
   * database, because a transaction ends when it waits for anything else.
   *
   * A slot that points at a deleted item counts as empty only with `replaceMissing`.
   * Returns the new id, or undefined when the slot was not filled.
   */
  fillSlot(
    slot: ShelterSlot,
    create: () => Promise<{ id: string }>,
    options: { replaceMissing?: boolean } = {},
  ): Promise<string | undefined> {
    // Every table: the item's own repository may touch the pictures, child profiles and more.
    return this.db.transaction('rw', this.db.tables, async () => {
      const current = shelterSlotId(await this.read(), slot);
      if (current && !(options.replaceMissing && !(await this.exists(slot, current)))) {
        return undefined;
      }
      const { id } = await create();
      await this.setSlot(slot, id);
      return id;
    });
  }

  /** True when the board, talk board, scale or story a slot would point at is stored. */
  async exists(slot: ShelterSlot, id: string): Promise<boolean> {
    return (await this.table(slot).get(id)) !== undefined;
  }

  /**
   * «Вибрати наявну…»: points a slot at an item the teacher already has. The item and the slot are
   * checked in the same transaction, so an item deleted a moment ago is never chosen.
   * Returns false when the item no longer exists.
   */
  async choose(slot: ShelterSlot, id: string): Promise<boolean> {
    const { settings } = this.db;
    return this.db.transaction('rw', [settings, this.table(slot)], async () => {
      if (!(await this.exists(slot, id))) return false;
      await this.setSlot(slot, id);
      return true;
    });
  }

  private table(slot: ShelterSlot) {
    switch (slot) {
      case 'board':
        return this.db.boards;
      case 'talk':
        return this.db.talkBoards;
      case 'scale':
        return this.db.scales;
      case 'story0':
      case 'story1':
        return this.db.stories;
    }
  }
}
