import { inject, Injectable, type OnDestroy } from '@angular/core';
import { clearKeyringSymbol, keyringSetUsesSymbol } from '../keyring';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../models';
import { clearPassportSymbol, passportUsesSymbol } from '../passport';
import { recordingIdsOf } from '../recording';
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
}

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
  private readonly urls = new Map<string, CachedUrl>();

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
    const cachedBlob = cached?.imageUrl === pick.imageUrl ? cached.imageBlob : undefined;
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

  async rename(id: string, labelUk: string): Promise<void> {
    await this.db.symbols.update(id, { labelUk: requiredLabel(labelUk) });
  }

  async toggleFavourite(id: string): Promise<void> {
    await this.db.symbols
      .where('id')
      .equals(id)
      .modify((record) => {
        record.favourite = !record.favourite;
      });
  }

  async touch(id: string): Promise<void> {
    await this.db.symbols.update(id, { lastUsedAt: Date.now() });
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
        // Cleared cells take their teacher recordings with them, unless another board shares them.
        await deleteUnreferencedRecordings(
          this.db,
          affected.talkBoards.flatMap((board) =>
            recordingIdsOf(board.cells.filter((cell) => cell?.symbolId === id)),
          ),
        );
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
    });
    return url;
  }

  releaseObjectUrl(id: string): void {
    const cached = this.urls.get(id);
    if (cached && --cached.refs === 0) {
      URL.revokeObjectURL(cached.url);
      this.urls.delete(id);
    }
  }

  ngOnDestroy(): void {
    for (const { url } of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
  }
}
