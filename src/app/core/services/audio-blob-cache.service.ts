import { Injectable } from '@angular/core';

/** How many voice files are kept in memory (each is a few kilobytes of MP3). */
export const AUDIO_BLOB_CACHE_SIZE = 30;

/** A voice file that has not arrived after this long counts as failed, so the device voice speaks. */
export const AUDIO_FETCH_TIMEOUT_MS = 8000;

/**
 * Loads the pre-generated voice files as Blobs, so they can be played from object URLs.
 *
 * Why not give the file URL to an `Audio` element? Media elements send HTTP Range requests, and
 * the Angular service worker answers from its cache with a plain 200. Safari/iOS refuses to play
 * media when a Range request gets a 200 from a service worker, which would break the offline
 * voices on iPads and iPhones. A plain `fetch()` sends no Range header, so the worker serves it
 * from the cache (or the network the first time) without trouble.
 *
 * Recently used blobs stay in a small LRU, so repeated taps are instant. The cache hands out blobs
 * only: whoever plays one creates and revokes its own object URL.
 */
@Injectable({ providedIn: 'root' })
export class AudioBlobCache {
  /** Insertion order is recency order: the first key is the least recently used. */
  private readonly blobs = new Map<string, Blob>();
  private readonly inflight = new Map<string, Promise<Blob | undefined>>();

  /** The voice file as a Blob, or undefined if it cannot be loaded. Never rejects. */
  get(url: string): Promise<Blob | undefined> {
    const cached = this.blobs.get(url);
    if (cached) {
      this.blobs.delete(url);
      this.blobs.set(url, cached);
      return Promise.resolve(cached);
    }
    let pending = this.inflight.get(url);
    if (!pending) {
      pending = this.load(url).then((blob) => {
        this.inflight.delete(url);
        if (blob) this.remember(url, blob);
        return blob;
      });
      this.inflight.set(url, pending);
    }
    return pending;
  }

  /** Number of blobs held; for tests. */
  get size(): number {
    return this.blobs.size;
  }

  private remember(url: string, blob: Blob): void {
    this.blobs.delete(url);
    this.blobs.set(url, blob);
    while (this.blobs.size > AUDIO_BLOB_CACHE_SIZE) {
      const oldest = this.blobs.keys().next().value;
      if (oldest === undefined) break;
      this.blobs.delete(oldest);
    }
  }

  private async load(url: string): Promise<Blob | undefined> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AUDIO_FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return undefined;
      const blob = await response.blob();
      if (!blob.size) return undefined;
      // A server that labels MP3s as octet-stream would make some browsers refuse to play them.
      return blob.type.startsWith('audio/') ? blob : new Blob([blob], { type: 'audio/mpeg' });
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }
}
