import { DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import type { SymbolRecord } from '../../core/models';
import { readablePicture } from '../../core/in-memory';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { vocabularyPicture } from '../activities/activity-config';

const CONCURRENCY = 6;
const CACHE_LIMIT = 160; // Room for a prepared game with three 40-picture groups.

async function trim(cache: Cache, selected: ReadonlySet<string>) {
  const keys = Array.from(await cache.keys());
  if (keys.length <= CACHE_LIMIT) return;
  // Preserve old hits in the prepared game when adding newer pictures to a full cache.
  keys.sort((a, b) => Number(selected.has(a.url)) - Number(selected.has(b.url)));
  for (const request of keys.slice(0, -CACHE_LIMIT)) await cache.delete(request);
}

// The service worker may not control a first visit directly to /games.
async function firstVisitCache(win: Window | null, selected: ReadonlySet<string>) {
  try {
    const cache = await win?.caches?.open('vs.games.pictograms.v1');
    if (cache) await trim(cache, selected);
    return cache;
  } catch {
    return undefined;
  }
}

@Injectable()
export class GamePictures {
  private readonly win = inject(DOCUMENT).defaultView;
  private readonly library = inject(SymbolLibraryService);
  private readonly client = inject(ArasaacClient);
  private readonly selected = new Set<string>();
  private cache?: Promise<Cache | undefined>;
  private readonly active = new Map<AbortController, string>();
  private queue: string[] = [];
  // A null entry has finished unsuccessfully. Absent keys are still pending.
  readonly records = signal(new Map<string, SymbolRecord | null>());

  constructor() {
    inject(DestroyRef).onDestroy(() => this.select([]));
  }

  select(rows: string[][]) {
    // Interleave groups so a small second pool needn't wait for the first to finish.
    const wanted = new Set<string>();
    for (let i = 0; rows.some((row) => i < row.length); i++) {
      for (const row of rows) if (i < row.length) wanted.add(row[i]);
    }
    this.selected.clear();
    for (const key of wanted) {
      const url = vocabularyPicture(key)?.imageUrl;
      if (url) this.selected.add(url);
    }
    const pending = new Set<string>();
    for (const [request, key] of this.active) {
      if (!wanted.has(key)) request.abort();
      else if (!request.signal.aborted) pending.add(key);
    }
    const retained = new Map(
      [...this.records()].filter(([key, value]) => wanted.has(key) && value),
    );
    this.records.set(retained);
    this.queue = [...wanted].filter((key) => !retained.has(key) && !pending.has(key));
    this.pump();
  }

  private pump() {
    while (this.active.size < CONCURRENCY && this.queue.length) {
      const key = this.queue.shift()!;
      const request = new AbortController();
      this.active.set(request, key);
      void this.load(key, request.signal)
        .catch(() => null)
        .then((picture) => {
          this.active.delete(request);
          if (!request.signal.aborted) {
            this.records.update((records) => new Map(records).set(key, picture ?? null));
          }
          this.pump();
        });
    }
  }

  private async load(key: string, signal: AbortSignal) {
    const word = vocabularyPicture(key);
    if (!word?.imageUrl) return this.stored(key, signal);
    // Open and trim lazily, once select() has marked all the pictures to keep.
    const cache = await (this.cache ??= firstVisitCache(this.win, this.selected));
    const hit = await cache?.match(word.imageUrl).catch(() => undefined);
    if (hit) return { ...word, imageBlob: await hit.blob() };
    signal.throwIfAborted();
    const controlled = this.win?.navigator.serviceWorker?.controller;
    const imageBlob = await this.client.fetchImageBlob(word.imageUrl, signal);
    if (!controlled && cache) {
      await cache
        .put(word.imageUrl, new Response(imageBlob))
        .then(() => trim(cache, this.selected))
        .catch(() => undefined);
    }
    return { ...word, imageBlob };
  }

  /**
   * A record from the library with its picture in memory. One may hold only the picture's address,
   * or a photo whose file is gone. When it cannot be downloaded either, `imageBlob` is absent.
   */
  private async stored(key: string, signal: AbortSignal): Promise<SymbolRecord | undefined> {
    const record = await this.library.get(key);
    if (!record) return undefined;
    const imageBlob = await readablePicture(record, (id) => this.library.get(id));
    if (imageBlob) return { ...record, imageBlob };
    const download =
      record.imageUrl && this.client.fetchImageBlob(record.imageUrl, signal).catch(() => undefined);
    return { ...record, imageBlob: (await download) || undefined, imageVersion: undefined };
  }
}
