import { inject, Injectable, type OnDestroy } from '@angular/core';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../models';
import { APP_DB } from './app-db';
import { ArasaacClient } from './arasaac-client';
import type { SymbolSearchResult } from './symbol-search.service';

@Injectable({ providedIn: 'root' })
export class SymbolLibraryService implements OnDestroy {
  private readonly db = inject(APP_DB);
  private readonly client = inject(ArasaacClient);
  private readonly urls = new Map<Blob, string>();

  async save(pick: SymbolSearchResult, labelUk?: string): Promise<SymbolRecord> {
    const sourceId = String(pick.arasaacId);
    const id = 'arasaac:' + sourceId;
    const cached = await this.get(id);
    const imageBlob =
      cached?.imageUrl === pick.imageUrl && cached.imageBlob
        ? cached.imageBlob
        : await this.client.fetchImageBlob(pick.imageUrl);

    // Fetch outside the transaction, then retain edits made during the download.
    return this.db.transaction('rw', this.db.symbols, async () => {
      const existing = await this.get(id);
      const label = labelUk ?? existing?.labelUk ?? pick.labelUk;
      const record: SymbolRecord = {
        ...existing,
        id,
        source: 'arasaac',
        sourceId,
        labelUk: label,
        keywords: [
          ...new Set([label, pick.labelUk, ...(existing?.keywords ?? [])].filter(Boolean)),
        ],
        imageUrl: pick.imageUrl,
        imageBlob,
        attribution: ARASAAC_ATTRIBUTION,
        lastUsedAt: Date.now(),
      };
      await this.db.symbols.put(record);
      return record;
    });
  }

  async get(id: string): Promise<SymbolRecord | undefined> {
    return this.db.symbols.get(id);
  }

  async rename(id: string, labelUk: string): Promise<void> {
    await this.db.symbols.update(id, { labelUk });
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

  async photos(): Promise<SymbolRecord[]> {
    return this.db.symbols.where('source').equals('photo').toArray();
  }

  // IndexedDB returns fresh Blob instances. A board and a picker can be
  // rendering separate copies of one id, each with its own URL lifetime.
  objectUrl(symbol: SymbolRecord): string {
    const blob = symbol.imageBlob;
    if (!blob) return symbol.imageUrl ?? '';
    const cached = this.urls.get(blob);
    if (cached) return cached;
    const url = URL.createObjectURL(blob);
    this.urls.set(blob, url);
    return url;
  }

  /** Release once all views using this particular blob have finished with it. */
  revokeObjectUrl(symbol: SymbolRecord): void {
    const blob = symbol.imageBlob;
    if (!blob) return;
    const url = this.urls.get(blob);
    if (url) {
      URL.revokeObjectURL(url);
      this.urls.delete(blob);
    }
  }

  ngOnDestroy(): void {
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
  }
}
