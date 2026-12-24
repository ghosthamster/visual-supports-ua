import { DOCUMENT, inject, Injectable, type OnDestroy } from '@angular/core';
import Dexie, { liveQuery } from 'dexie';
import { clearKeyringSymbol, keyringSetUsesSymbol } from '../keyring';
import { inMemory } from '../in-memory';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../models';
import { clearPassportSymbol, passportUsesSymbol } from '../passport';
import { boardRecordingIds, recordingIdsOf } from '../recording';
import { clearScaleSymbol, scaleUsesSymbol } from '../scale';
import { clearTalkBoardSymbol, talkBoardUsesSymbol } from '../talk-board';
import { storageErrorKind } from '../storage-errors';
import { APP_DB } from './app-db';
import { ArasaacClient } from './arasaac-client';
import { boardUsesSymbol, clearBoardSymbol } from './board-repository';
import { deleteUnreferencedRecordings } from './recording-cleanup';
import { newId, requiredLabel } from './record-utils';
import { clearStorySymbol, storyUsesSymbol } from './story-repository';
import type { SymbolSearchResult } from './symbol-search.service';

export interface SymbolUsage {
  readonly boardIds: readonly string[];
  readonly storyIds: readonly string[];
  readonly talkBoardIds: readonly string[];
  readonly scaleIds: readonly string[];
  readonly passportIds: readonly string[];
  readonly keyringSetIds: readonly string[];
}

export class SymbolInUseError extends Error implements SymbolUsage {
  readonly boards: number;
  readonly stories: number;
  readonly talkBoards: number;
  readonly scales: number;
  readonly passports: number;
  readonly keyringSets: number;
  readonly boardIds: readonly string[];
  readonly storyIds: readonly string[];
  readonly talkBoardIds: readonly string[];
  readonly scaleIds: readonly string[];
  readonly passportIds: readonly string[];
  readonly keyringSetIds: readonly string[];

  constructor({
    boardIds,
    storyIds,
    talkBoardIds,
    scaleIds,
    passportIds,
    keyringSetIds,
  }: SymbolUsage) {
    super(
      'Цей символ використовується на дошках, у соціальних історіях, на дошках спілкування, у шкалах, у паспортах дитини або в наборах карток на брелок.',
    );
    this.boardIds = [...boardIds];
    this.storyIds = [...storyIds];
    this.talkBoardIds = [...talkBoardIds];
    this.scaleIds = [...scaleIds];
    this.passportIds = [...passportIds];
    this.keyringSetIds = [...keyringSetIds];
    this.boards = boardIds.length;
    this.stories = storyIds.length;
    this.talkBoards = talkBoardIds.length;
    this.scales = scaleIds.length;
    this.passports = passportIds.length;
    this.keyringSets = keyringSetIds.length;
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
  delete(id: string): Promise<void> {
    return this.deleteSafely(id);
  }

  /** Called inside the caller's transaction so the preview and deletion use identical filters. */
  private async readUsage(id: string) {
    const [boards, stories, talkBoards, scales, passports, keyringSets] = await Promise.all([
      this.db.boards.filter((board) => boardUsesSymbol(board, id)).toArray(),
      this.db.stories.filter((story) => storyUsesSymbol(story, id)).toArray(),
      this.db.talkBoards.filter((board) => talkBoardUsesSymbol(board, id)).toArray(),
      this.db.scales.filter((scale) => scaleUsesSymbol(scale, id)).toArray(),
      this.db.passports.filter((passport) => passportUsesSymbol(passport, id)).toArray(),
      this.db.keyringSets.filter((set) => keyringSetUsesSymbol(set, id)).toArray(),
    ]);
    const usage: SymbolUsage = {
      boardIds: boards.map((board) => board.id),
      storyIds: stories.map((story) => story.id),
      talkBoardIds: talkBoards.map((board) => board.id),
      scaleIds: scales.map((scale) => scale.id),
      passportIds: passports.map((passport) => passport.id),
      keyringSetIds: keyringSets.map((set) => set.id),
    };
    return { boards, stories, talkBoards, scales, passports, keyringSets, usage };
  }

  async findUsage(id: string): Promise<SymbolUsage> {
    const { boards, stories, talkBoards, scales, passports, keyringSets } = this.db;
    return this.db.transaction(
      'r',
      [boards, stories, talkBoards, scales, passports, keyringSets],
      async () => (await this.readUsage(id)).usage,
    );
  }

  /** Re-check the confirmed ids, clear references and delete the symbol under one write lock. */
  async deleteSafely(id: string, options: DeleteSymbolOptions = {}): Promise<void> {
    const {
      boards,
      stories,
      talkBoards,
      scales,
      passports,
      keyringSets,
      symbols,
      recordings,
      childProfiles,
    } = this.db;
    await this.db.transaction(
      'rw',
      [
        boards,
        stories,
        talkBoards,
        scales,
        passports,
        keyringSets,
        symbols,
        recordings,
        childProfiles,
      ],
      async () => {
        const affected = await this.readUsage(id);
        const { boardIds, storyIds, talkBoardIds, scaleIds, passportIds, keyringSetIds } =
          affected.usage;
        if (
          !sameIdSet(boardIds, options.confirmedBoardIds ?? []) ||
          !sameIdSet(storyIds, options.confirmedStoryIds ?? []) ||
          !sameIdSet(talkBoardIds, options.confirmedTalkBoardIds ?? []) ||
          !sameIdSet(scaleIds, options.confirmedScaleIds ?? []) ||
          !sameIdSet(passportIds, options.confirmedPassportIds ?? []) ||
          !sameIdSet(keyringSetIds, options.confirmedKeyringSetIds ?? [])
        ) {
          throw new SymbolInUseError(affected.usage);
        }
        const now = Date.now();
        for (const board of affected.boards) {
          await boards.put(clearBoardSymbol(board, id, now));
        }
        for (const story of affected.stories) {
          await stories.put(clearStorySymbol(story, id, now));
        }
        for (const board of affected.talkBoards) {
          await talkBoards.put(clearTalkBoardSymbol(board, id, now));
        }
        // Cleared cells and cards that lose their word take their teacher recordings with them,
        // unless another board shares them.
        await deleteUnreferencedRecordings(this.db, [
          ...affected.boards.flatMap(boardRecordingIds),
          ...affected.talkBoards.flatMap((board) =>
            recordingIdsOf(board.cells.filter((cell) => cell?.symbolId === id)),
          ),
        ]);
        for (const scale of affected.scales) {
          await scales.put(clearScaleSymbol(scale, id, now));
        }
        for (const passport of affected.passports) {
          await passports.put(clearPassportSymbol(passport, id, now));
        }
        for (const set of affected.keyringSets) {
          await keyringSets.put(clearKeyringSymbol(set, id, now));
        }
        // Nothing in the UI shows a profile's favourite rewards, so no confirmation is asked.
        await childProfiles
          .filter((profile) => profile.favouriteRewardSymbolIds.includes(id))
          .modify((profile) => {
            profile.favouriteRewardSymbolIds = profile.favouriteRewardSymbolIds.filter(
              (favourite) => favourite !== id,
            );
          });
        await symbols.delete(id);
      },
    );
  }

  async photos(): Promise<SymbolRecord[]> {
    return this.db.symbols.where('source').equals('photo').toArray();
  }

  /** Pair each acquisition of a cached image with releaseObjectUrl(symbol.id). */
  acquireObjectUrl(symbol: SymbolRecord): string {
    const { id, imageBlob: blob, imageVersion } = symbol;
    if (!blob) return symbol.imageUrl ?? '';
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
   * The view's own error handler hears of the error only when that did not help.
   */
  private readonly repairImage = (event: Event): void => {
    const image = event.target as HTMLImageElement | null;
    const failed = image?.src;
    // The event sent below, for the view, is not trusted.
    if (!event.isTrusted || image?.tagName !== 'IMG' || !failed?.startsWith('blob:')) return;
    const fresh = this.replacementFor(failed);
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
