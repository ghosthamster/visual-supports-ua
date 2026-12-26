import {
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  Injectable,
  type OnDestroy,
  signal,
  type Signal,
} from '@angular/core';
import Dexie, { liveQuery } from 'dexie';
import { pictureInstead, shownAddress } from '../bundled-pictures';
import { stampedAside } from '../content-edit';
import { inMemory } from '../in-memory';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../models';
import { type RecordingRecord, withoutRecording } from '../recording';
import { storageErrorKind } from '../storage-errors';
import { APP_DB } from './app-db';
import { ArasaacClient } from './arasaac-client';
import { retireRecordings, storeDraftRecordings } from './recording-cleanup';
import { newId, requiredLabel, titleWithChild } from './record-utils';
import {
  forEachOwner,
  type OwnerItem,
  ownerTables,
  type PictureLoss,
  SYMBOL_OWNERS,
  SYMBOL_USAGE_KEYS,
  type SymbolUsage,
  type SymbolUsageKey,
} from './symbol-owners';
import type { SymbolSearchResult } from './symbol-search.service';

export type { SymbolUsage } from './symbol-owners';

export class SymbolInUseError extends Error implements SymbolUsage {
  readonly boards: number;
  readonly stories: number;
  readonly talkBoards: number;
  readonly scales: number;
  readonly passports: number;
  readonly keyringSets: number;
  readonly worksheets: number;
  readonly boardIds: readonly string[];
  readonly storyIds: readonly string[];
  readonly talkBoardIds: readonly string[];
  readonly scaleIds: readonly string[];
  readonly passportIds: readonly string[];
  readonly keyringSetIds: readonly string[];
  readonly worksheetIds: readonly string[];

  constructor({
    boardIds,
    storyIds,
    talkBoardIds,
    scaleIds,
    passportIds,
    keyringSetIds,
    worksheetIds,
  }: SymbolUsage) {
    super(
      'Цей символ використовується на дошках, у соціальних історіях, на дошках спілкування, у шкалах, у паспортах дітей, у наборах карток на брелок або в збережених завданнях.',
    );
    this.boardIds = [...boardIds];
    this.storyIds = [...storyIds];
    this.talkBoardIds = [...talkBoardIds];
    this.scaleIds = [...scaleIds];
    this.passportIds = [...passportIds];
    this.keyringSetIds = [...keyringSetIds];
    this.worksheetIds = [...worksheetIds];
    this.boards = boardIds.length;
    this.stories = storyIds.length;
    this.talkBoards = talkBoardIds.length;
    this.scales = scaleIds.length;
    this.passports = passportIds.length;
    this.keyringSets = keyringSetIds.length;
    this.worksheets = worksheetIds.length;
  }
}

/** Separate confirmed snapshots because ids may coincide across tables. */
export interface DeleteSymbolOptions {
  confirmedBoardIds?: readonly string[];
  confirmedStoryIds?: readonly string[];
  confirmedTalkBoardIds?: readonly string[];
  confirmedScaleIds?: readonly string[];
  confirmedPassportIds?: readonly string[];
  confirmedKeyringSetIds?: readonly string[];
  confirmedWorksheetIds?: readonly string[];
}

/** What was replaced can be undone; nothing here is a picture, so it costs next to no memory. */
export interface PictureReplacement {
  /**
   * Puts the old picture back in the items nobody has changed since. `skipped` counts the others,
   * which stay as they are; `gone` is true when the old picture itself was deleted meanwhile.
   */
  undo: () => Promise<{ restored: number; skipped: number; gone: boolean }>;
}

/** Where a picture is, by kind, and what goes away with it. */
export interface PictureUsage {
  usage: SymbolUsage;
  /** The names of the items with the child they are for, the last changed first. */
  titles: Record<SymbolUsageKey, string[]>;
  /** How many cards, pages or levels show the picture. */
  places: Record<SymbolUsageKey, number>;
  loss: Required<PictureLoss>;
}

/**
 * Brings a deleted picture back with its star, into every item nobody has changed since. `skipped`
 * counts the others, which stay as they are. It holds the only copy of the picture, in this tab's
 * memory: forget the function and the copy is gone.
 */
export type UndoPictureDelete = () => Promise<{ restored: number; skipped: number }>;

/** An item before and after a change of its pictures. */
interface OwnerChange {
  key: SymbolUsageKey;
  item: OwnerItem;
  written: OwnerItem;
}

/** The same for a profile's favourite rewards. */
interface RewardChange {
  id: string;
  was: string[];
  is: string[];
}

function sameUsage(actual: SymbolUsage, confirmed: SymbolUsage): boolean {
  return SYMBOL_USAGE_KEYS.every((key) => sameIdSet(actual[key], confirmed[key]));
}

function sameIdSet(actual: readonly string[], expected: readonly string[]): boolean {
  if (actual.length !== expected.length) return false;
  const expectedSet = new Set(expected);
  return actual.every((id) => expectedSet.has(id));
}

interface CachedUrl {
  url: string;
  size: number;
  type: string;
  version?: string;
  refs: number;
  /** Earlier addresses of the same picture. A view that still shows one of them is repaired too. */
  retired: readonly string[];
  /** Set once the stored picture was read again because {@link url} did not load. */
  reread?: Promise<string | undefined>;
  /** True when {@link reread} has ended. */
  settled?: boolean;
}

/**
 * The record of a picture with its image in memory, so that it can be stored again after a delete.
 * An image whose file is gone cannot: with its address left, it is downloaded again.
 */
async function keptInMemory(record: SymbolRecord): Promise<SymbolRecord> {
  if (!record.imageBlob) return record;
  try {
    return { ...record, imageBlob: await inMemory(record.imageBlob) };
  } catch {
    const kept = { ...record };
    delete kept.imageBlob;
    delete kept.imageVersion;
    return kept;
  }
}

/** The address once its picture has loaded, or nothing when it does not load. */
function loadable(url: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(url);
    image.onerror = () => resolve(undefined);
    image.crossOrigin = 'anonymous';
    image.src = url;
  });
}

/** How often a picture that cannot be read is read from the database again. */
const REREAD_ATTEMPTS = 3;

/** Local record id for a search pick; skin/hair variants get their own id. */
export function pictogramId(pick: SymbolSearchResult): string {
  const base = 'arasaac:' + pick.arasaacId;
  const params = new URL(pick.imageUrl).searchParams;
  const skin = params.get('skin');
  const hair = params.get('hair');
  return skin || hair ? [base, skin || 'default', hair || 'default'].join(':') : base;
}

/** Load a little ahead, so a picture is there before it scrolls into view. */
const MARGIN = '400px 0px';

const waiting = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | undefined;

/**
 * False until the component's host element first comes near the screen, then true for good. A long
 * list uses it to read only the pictures that can be seen: each one costs a database read and an
 * object URL. Without IntersectionObserver it is true at once.
 *
 * It stands in this file, which all its users load already, because a file of its own would become one
 * more small file of the build. Call it in an injection context. The host needs a size of its own, also while it is empty.
 */
export function nearScreen(): Signal<boolean> {
  const near = signal(typeof IntersectionObserver === 'undefined');
  if (near()) return near;
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  // One for all the pictures of the app.
  const shared = (observer ??= new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) if (isIntersecting) waiting.get(target)?.();
    },
    { rootMargin: MARGIN },
  ));
  waiting.set(host, () => {
    shared.unobserve(host);
    near.set(true);
  });
  shared.observe(host);
  inject(DestroyRef).onDestroy(() => shared.unobserve(host));
  return near;
}

@Injectable({ providedIn: 'root' })
export class SymbolLibraryService implements OnDestroy {
  private readonly db = inject(APP_DB);
  private readonly client = inject(ArasaacClient);
  private readonly document = inject(DOCUMENT);
  private readonly urls = new Map<string, CachedUrl>();
  /** Every picture's word by its id, read from the index alone: the image files stay unread. */
  readonly pictureWords = liveQuery(async () => {
    const words = new Map<string, string>();
    await this.db.symbols
      .orderBy('labelUk')
      .eachKey((label, { primaryKey }) => words.set(primaryKey, String(label)));
    return words;
  });

  constructor() {
    // Error events do not bubble. Capturing them here covers every view that shows a picture.
    this.document.addEventListener('error', this.repairImage, true);
  }

  /** `signal` cancels only the download: once the picture has arrived, it is stored. */
  async save(
    pick: SymbolSearchResult,
    labelUk?: string,
    signal?: AbortSignal,
  ): Promise<SymbolRecord> {
    const sourceId = String(pick.arasaacId);
    const id = pictogramId(pick);
    const cached = await this.get(id);
    const label = requiredLabel(labelUk ?? cached?.labelUk ?? pick.labelUk);
    // A picture whose file is gone (see inMemory) is downloaded again.
    const cachedBlob =
      cached?.imageBlob && cached.imageUrl === pick.imageUrl
        ? await inMemory(cached.imageBlob).catch(() => undefined)
        : undefined;
    const imageBlob = cachedBlob ?? (await this.client.fetchImageBlob(pick.imageUrl, signal));
    const imageVersion = cachedBlob && cached?.imageVersion ? cached.imageVersion : newId();

    // Fetch outside the transaction, then retain edits made during the download.
    const store = (image: Pick<SymbolRecord, 'imageBlob' | 'imageVersion'>) =>
      this.db.transaction('rw', this.db.symbols, async () => {
        const existing = await this.get(id);
        const savedLabel =
          labelUk === undefined ? requiredLabel(existing?.labelUk ?? pick.labelUk) : label;
        const record: SymbolRecord = {
          ...existing,
          id,
          source: 'arasaac',
          sourceId,
          labelUk: savedLabel,
          keywords: [
            ...new Set(
              [savedLabel, pick.labelUk.trim(), ...(existing?.keywords ?? [])].filter(Boolean),
            ),
          ],
          imageUrl: pick.imageUrl,
          ...image,
          attribution: ARASAAC_ATTRIBUTION,
          lastUsedAt: Date.now(),
        };
        await this.db.symbols.put(record);
        return record;
      });
    try {
      return await store({ imageBlob, imageVersion });
    } catch (error) {
      if (storageErrorKind(error) !== 'no-files') throw error;
      // Safari in private browsing cannot store pictures. The address alone still shows it online.
      return store({ imageBlob: undefined, imageVersion: undefined });
    }
  }

  async get(id: string): Promise<SymbolRecord | undefined> {
    return this.db.symbols.get(id);
  }

  /**
   * Makes sure a stored pictogram has its image in the database, so it shows without a network. A
   * starter record keeps only the picture's address until the picture is first needed; this fetches
   * it once (outside the transaction) and stores it unless another tab did so meanwhile.
   * Returns true when the image is stored, false when there is no such record, it has no address or
   * the fetch failed. Never throws; {@link storeImage} also says why it failed.
   */
  async ensureImage(id: string, signal?: AbortSignal): Promise<boolean> {
    return (await this.storeImage(id, signal)).stored;
  }

  /**
   * Like {@link ensureImage}, and on a failure also returns the error, so a caller can tell a full
   * disk (worth a message of its own) from a missing picture or a network failure. Never throws.
   */
  async storeImage(
    id: string,
    signal?: AbortSignal,
  ): Promise<{ stored: boolean; error?: unknown }> {
    try {
      const record = await this.get(id);
      if (!record) return { stored: false };
      if (record.imageBlob) return { stored: true };
      if (!record.imageUrl) return { stored: false };
      const imageBlob = await this.client.fetchImageBlob(record.imageUrl, signal);
      const stored = await this.db.transaction('rw', this.db.symbols, async () => {
        const current = await this.db.symbols.get(id);
        if (!current) return false;
        if (!current.imageBlob) {
          await this.db.symbols.update(id, { imageBlob, imageVersion: newId() });
        }
        return true;
      });
      return { stored };
    } catch (error) {
      return { stored: false, error };
    }
  }

  rename(id: string, labelUk: string): Promise<void> {
    return this.rewrite(id, () => ({ labelUk: requiredLabel(labelUk) }));
  }

  toggleFavourite(id: string): Promise<void> {
    return this.rewrite(id, ({ favourite }) => ({ favourite: !favourite }));
  }

  touch(id: string): Promise<void> {
    return this.rewrite(id, () => ({ lastUsedAt: Date.now() }));
  }

  /** Changes a record in place. Never use `symbols.update` for one with a picture: see inMemory. */
  private async rewrite(
    id: string,
    change: (record: SymbolRecord) => Partial<SymbolRecord>,
  ): Promise<void> {
    await this.db.transaction('rw', this.db.symbols, async () => {
      const record = await this.db.symbols.get(id);
      if (!record) return;
      const next = { ...record, ...change(record) };
      if (record.imageBlob) {
        try {
          next.imageBlob = await Dexie.waitFor(inMemory(record.imageBlob));
        } catch {
          if (!record.imageUrl) {
            throw new Error(
              'Не вдалося прочитати це фото на пристрої. Видаліть його й додайте знову.',
            );
          }
          // The picture's file is gone. With only the address left, it is downloaded again.
          delete next.imageBlob;
          delete next.imageVersion;
        }
      }
      await this.db.symbols.put(next);
    });
  }

  async recent(limit = 20): Promise<SymbolRecord[]> {
    return this.db.symbols.orderBy('lastUsedAt').reverse().limit(limit).toArray();
  }

  async favourites(): Promise<SymbolRecord[]> {
    // Booleans are not valid IndexedDB index keys.
    return this.db.symbols.filter((record) => !!record.favourite).toArray();
  }

  async all(): Promise<SymbolRecord[]> {
    return this.db.symbols.toArray();
  }

  /** Without an explicit confirmation only unused symbols may be deleted. */
  delete(id: string): Promise<UndoPictureDelete | undefined> {
    return this.deleteSafely(id);
  }

  /** Called inside the caller's transaction so the preview and the change use identical filters. */
  private async readUsage(id: string) {
    const found = await Promise.all(
      SYMBOL_USAGE_KEYS.map(async (key) => {
        const { table, uses } = SYMBOL_OWNERS[key];
        const items = await table(this.db)
          .filter((item) => uses(item, id))
          .toArray();
        return [key, items] as const;
      }),
    );
    const items = Object.fromEntries(found) as Record<SymbolUsageKey, OwnerItem[]>;
    const usage: SymbolUsage = forEachOwner((key) => items[key].map((item) => item.id));
    return { items, usage };
  }

  async findUsage(id: string): Promise<SymbolUsage> {
    return (await this.describeUsage(id)).usage;
  }

  /** Where a picture is used, and what a delete of it would change. */
  async describeUsage(id: string): Promise<PictureUsage> {
    const { childProfiles } = this.db;
    const [{ items, usage }, profiles] = await this.db.transaction(
      'r',
      [...ownerTables(this.db), childProfiles],
      () => Promise.all([this.readUsage(id), childProfiles.toArray()]),
    );
    const titles = forEachOwner((key) =>
      [...items[key]]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((item) => titleWithChild(SYMBOL_OWNERS[key].title(item), item, profiles)),
    );
    const places = forEachOwner((key) =>
      items[key].reduce((sum, item) => sum + SYMBOL_OWNERS[key].places(item, id), 0),
    );
    const loss = {
      blankCards: 0,
      voices: 0,
      blankPages: 0,
      passportItems: 0,
      tokenBoards: 0,
      worksheetSteps: 0,
    };
    for (const key of SYMBOL_USAGE_KEYS) {
      for (const item of items[key]) {
        const lost = SYMBOL_OWNERS[key].loses?.(item, id) ?? {};
        for (const part of Object.keys(loss) as (keyof PictureLoss)[]) {
          loss[part] += lost[part] ?? 0;
        }
      }
    }
    return { usage, titles, places, loss };
  }

  /**
   * Re-checks the confirmed ids, clears the references and deletes the picture under one write lock.
   * Returns the way back, or nothing when there was no such picture. As in {@link replaceEverywhere},
   * an item's date moves on by the least step.
   */
  async deleteSafely(
    id: string,
    options: DeleteSymbolOptions = {},
  ): Promise<UndoPictureDelete | undefined> {
    const confirmed: SymbolUsage = {
      boardIds: options.confirmedBoardIds ?? [],
      storyIds: options.confirmedStoryIds ?? [],
      talkBoardIds: options.confirmedTalkBoardIds ?? [],
      scaleIds: options.confirmedScaleIds ?? [],
      passportIds: options.confirmedPassportIds ?? [],
      keyringSetIds: options.confirmedKeyringSetIds ?? [],
      worksheetIds: options.confirmedWorksheetIds ?? [],
    };
    const { symbols, childProfiles, recordings } = this.db;
    const tables = [...ownerTables(this.db), symbols, recordings, childProfiles];
    return this.db.transaction('rw', tables, async () => {
      const { items, usage } = await this.readUsage(id);
      if (!sameUsage(usage, confirmed)) throw new SymbolInUseError(usage);
      const picture = await symbols.get(id);
      const kept = picture && (await Dexie.waitFor(keptInMemory(picture)));
      const clips = new Map<string, RecordingRecord>();
      const changes: OwnerChange[] = [];
      for (const key of SYMBOL_USAGE_KEYS) {
        const { table, clear, recordings: voices } = SYMBOL_OWNERS[key];
        for (const item of items[key]) {
          const cleared = clear(item, id, 0);
          if (cleared === item) continue;
          const written = stampedAside(item, cleared, cleared.updatedAt);
          changes.push({ key, item, written });
          await table(this.db).put(written);
          if (!voices) continue;
          // A card that loses its word takes its teacher recording with it, unless another one
          // shares it.
          const still = new Set(voices.ids(written));
          const lost = voices.ids(item).filter((clip) => !still.has(clip));
          await retireRecordings(this.db, lost, clips);
        }
      }
      // Nothing in the UI shows a profile's favourite rewards, so no confirmation is asked.
      const rewards = await this.replaceRewards(id);
      await symbols.delete(id);
      if (!kept) return undefined;

      return () =>
        this.db.transaction('rw', tables, async () => {
          // Already back, from another tab or a backup: that one may be newer.
          if (!(await symbols.get(id))) await symbols.add(kept);
          const count = await this.takeBack(changes, clips);
          await this.takeRewardsBack(rewards);
          return count;
        });
    });
  }

  /** Puts back the items that nobody has changed since; `clips` are recordings deleted with them. */
  private async takeBack(
    changes: readonly OwnerChange[],
    clips?: ReadonlyMap<string, RecordingRecord>,
  ): Promise<{ restored: number; skipped: number }> {
    const count = { restored: 0, skipped: 0 };
    for (const { key, item, written } of changes) {
      const { table, recordings } = SYMBOL_OWNERS[key];
      // The date alone is not enough: an item that was deleted and brought back keeps its
      // date, but not the pictures, child or recordings that were deleted in between.
      if (JSON.stringify(await table(this.db).get(item.id)) !== JSON.stringify(written)) {
        count.skipped++;
        continue;
      }
      let next = stampedAside(written, item, written.updatedAt + 1);
      if (clips && recordings) {
        const lost = await storeDraftRecordings(this.db, recordings.ids(next), clips);
        if (lost.size) {
          next = recordings.map(next, (owner) =>
            owner.recordingId && lost.has(owner.recordingId) ? withoutRecording(owner) : owner,
          );
        }
      }
      await table(this.db).put(next);
      count.restored++;
    }
    return count;
  }

  private async takeRewardsBack(rewards: readonly RewardChange[]): Promise<void> {
    const { childProfiles } = this.db;
    for (const { id, was, is } of rewards) {
      const profile = await childProfiles.get(id);
      if (profile?.favouriteRewardSymbolIds.join() === is.join()) {
        await childProfiles.update(id, { favouriteRewardSymbolIds: was });
      }
    }
  }

  /**
   * Shows the picture `to` wherever `from` is shown now, in one transaction: all or nothing. Like
   * {@link deleteSafely} it first checks that `confirmed` still holds. Both pictures stay in the
   * library, with their names and stars. Only the items are written, never a picture's record.
   *
   * An item's date moves on by the least step: an editor open in another tab notices the change,
   * and the lists keep their order.
   */
  async replaceEverywhere(
    from: string,
    to: string,
    confirmed: SymbolUsage,
  ): Promise<PictureReplacement> {
    const { symbols, childProfiles } = this.db;
    const tables = [...ownerTables(this.db), symbols, childProfiles];
    if (from === to) throw new Error('Це та сама картинка. Оберіть іншу.');
    return this.db.transaction('rw', tables, async () => {
      const [old, next] = [await symbols.get(from), await symbols.get(to)];
      if (!old || !next) throw new Error('Цю картинку вже видалено. Оберіть її знову.');
      const { items, usage } = await this.readUsage(from);
      if (!sameUsage(usage, confirmed)) throw new SymbolInUseError(usage);

      const word = old.labelUk.trim();
      const swap = { from, to, word: word === next.labelUk.trim() ? undefined : word };
      const changes: OwnerChange[] = [];
      for (const key of SYMBOL_USAGE_KEYS) {
        for (const item of items[key]) {
          const { table, swap: change } = SYMBOL_OWNERS[key];
          const written = stampedAside(item, change(item, swap), item.updatedAt + 1);
          changes.push({ key, item, written });
          await table(this.db).put(written);
        }
      }
      const rewards = await this.replaceRewards(from, to);

      const undo = () =>
        this.db.transaction('rw', tables, async () => {
          if (!(await symbols.get(from))) return { restored: 0, skipped: 0, gone: true };
          const count = await this.takeBack(changes);
          await this.takeRewardsBack(rewards);
          return { ...count, gone: false };
        });
      return { undo };
    });
  }

  /** A profile's favourite rewards follow the picture, or lose it; nothing in the UI shows them. */
  private async replaceRewards(from: string, to?: string): Promise<RewardChange[]> {
    const { childProfiles } = this.db;
    const profiles = await childProfiles
      .filter((profile) => profile.favouriteRewardSymbolIds.includes(from))
      .toArray();
    const changes = profiles.map(({ id, favouriteRewardSymbolIds: was }) => ({
      id,
      was,
      is: [...new Set(was.flatMap((symbolId) => (symbolId === from ? (to ?? []) : symbolId)))],
    }));
    for (const { id, is } of changes) {
      await childProfiles.update(id, { favouriteRewardSymbolIds: is });
    }
    return changes;
  }

  async photos(): Promise<SymbolRecord[]> {
    return this.db.symbols.where('source').equals('photo').toArray();
  }

  /** Pair each acquisition of a cached image with releaseObjectUrl(symbol.id). */
  acquireObjectUrl(symbol: SymbolRecord): string {
    const { id, imageBlob: blob, imageVersion } = symbol;
    if (!blob) return shownAddress(symbol.imageUrl ?? '');
    const cached = this.urls.get(id);
    // IndexedDB creates a fresh Blob on each read, even for the same image.
    if (
      cached &&
      cached.size === blob.size &&
      cached.type === blob.type &&
      cached.version === imageVersion
    ) {
      cached.refs++;
      return cached.url;
    }

    const url = URL.createObjectURL(blob);
    if (cached) URL.revokeObjectURL(cached.url);
    // Releases are by id, so outstanding views still count after a replacement.
    this.urls.set(id, {
      url,
      size: blob.size,
      type: blob.type,
      version: imageVersion,
      refs: (cached?.refs ?? 0) + 1,
      retired: cached ? [...cached.retired, cached.url] : [],
    });
    return url;
  }

  /**
   * In Safari a picture read from the database is a file on disk, and writing its record again
   * (a new label, a star, the time of last use, also from another tab) replaces that file. An
   * image that was about to load the old one then shows as broken. The picture is read again and
   * shown from memory; only such pictures take memory.
   *
   * A pictogram that did not come from the network gives way to the app's own copy, if it has one.
   *
   * The view's own error handler hears of the error only when that did not help.
   */
  private readonly repairImage = (event: Event): void => {
    const image = event.target as HTMLImageElement | null;
    const failed = image?.src;
    // The event sent below, for the view, is not trusted.
    if (!event.isTrusted || image?.tagName !== 'IMG' || !failed) return;
    const own = pictureInstead(failed);
    const fresh = own
      ? loadable(own)
      : failed.startsWith('blob:')
        ? this.replacementFor(failed)
        : undefined;
    if (!fresh) return;
    event.stopImmediatePropagation();
    void fresh.then((url) => {
      if (image.src !== failed) return;
      if (url) image.src = url;
      else image.dispatchEvent(new Event('error'));
    });
  };

  /** Another address for a picture that did not load; nothing if there is none to try. */
  replacementFor(failed: string): Promise<string | undefined> | undefined {
    for (const [id, cached] of this.urls) {
      if (cached.retired.includes(failed)) return cached.reread ?? Promise.resolve(cached.url);
      // Read again only once: what still does not load is not a picture. Until the new address is
      // known, the views that show the same picture wait for it together.
      if (cached.url === failed) {
        return cached.reread && cached.settled
          ? undefined
          : (cached.reread ??= this.reread(id, cached));
      }
    }
    return undefined;
  }

  private async reread(id: string, cached: CachedUrl): Promise<string | undefined> {
    const copy = await this.readImage(id);
    cached.settled = true;
    // The last view let go, or another image took its place, during the read.
    const current = this.urls.get(id);
    if (current !== cached) return current?.url;
    if (!copy) return undefined;
    URL.revokeObjectURL(cached.url);
    cached.retired = [...cached.retired, cached.url];
    return (cached.url = URL.createObjectURL(copy));
  }

  private async readImage(id: string): Promise<Blob | undefined> {
    try {
      for (let attempt = 0; attempt < REREAD_ATTEMPTS; attempt++) {
        const blob = (await this.get(id))?.imageBlob;
        if (!blob) return undefined;
        const copy = await inMemory(blob).catch(() => undefined);
        // Without a copy, the record was written again during the read, or the file is gone.
        if (copy) return copy;
      }
      // Earlier versions of the app could lose the file for good. A pictogram can be had again.
      const { imageUrl } = (await this.get(id)) ?? {};
      if (!imageUrl) return undefined;
      const imageBlob = await this.client.fetchImageBlob(imageUrl);
      await this.db.symbols.update(id, { imageBlob, imageVersion: newId() }).catch(() => undefined);
      return imageBlob;
    } catch {
      return undefined;
    }
  }

  releaseObjectUrl(id: string): void {
    const cached = this.urls.get(id);
    if (cached && --cached.refs === 0) {
      URL.revokeObjectURL(cached.url);
      this.urls.delete(id);
    }
  }

  ngOnDestroy(): void {
    this.document.removeEventListener('error', this.repairImage, true);
    for (const { url } of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
  }
}
