import { Injectable } from '@angular/core';
import type { AppSettings } from '../models';

export interface Pictogram {
  id: number;
  keywords: string[];
}

export interface ImageOptions extends Pick<AppSettings, 'skin' | 'hair'> {
  resolution?: 300 | 500 | 2500;
}

interface SearchHit {
  _id: number;
  keywords: { keyword: string }[];
}

const API = 'https://api.arasaac.org/v1/pictograms';

const cacheLimit = 100;
const connectionError = 'Немає з’єднання з ARASAAC.';

/** How long one request, its body included, may take before the app stops waiting. */
export const ARASAAC_TIMEOUT_MS = 9_000;

/**
 * ARASAAC did not answer in time. A caller with more requests to make should drop them (see
 * `lookup` in the symbol search and the templates' shared `network` controller): each would only
 * wait as long again.
 */
export class ArasaacTimeoutError extends Error {
  constructor() {
    super('ARASAAC не відповідає. Перевірте інтернет і спробуйте ще раз.');
  }
}

/** ARASAAC has no picture at this address: asking again does not help. */
export class PictureGoneError extends Error {
  constructor() {
    super('Не вдалося завантажити піктограму (404).');
  }
}

/**
 * ARASAAC answered, but not with what was asked for. Its API says 500 for a picture it does not
 * have, so this may be about one picture and not about the connection.
 */
export class ArasaacAnswerError extends Error {}

export function rethrowAbort(error: unknown, signal?: AbortSignal): void {
  if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') {
    throw error;
  }
  signal?.throwIfAborted();
}

async function request<T>(
  url: string,
  signal: AbortSignal | undefined,
  read: (response: Response) => Promise<T>,
): Promise<T | undefined> {
  // One signal for «cancelled» and «too long»: Safari 16 lacks `AbortSignal.any` and `.timeout`.
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel);
  let timedOut = false;
  let answered = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, ARASAAC_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (response.status === 404) return undefined;
    // A connection can also fail while reading the response body.
    if (response.ok) return await read(response);
    answered = true;
  } catch (error) {
    if (timedOut && !signal?.aborted) throw new ArasaacTimeoutError();
    rethrowAbort(error, signal);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
  throw answered ? new ArasaacAnswerError(connectionError) : new Error(connectionError);
}

@Injectable({ providedIn: 'root' })
export class ArasaacClient {
  private readonly cache = new Map<string, Pictogram[]>();

  async search(lang: 'uk' | 'en', term: string, signal?: AbortSignal): Promise<Pictogram[]> {
    signal?.throwIfAborted();
    const url = `${API}/${lang}/search/${encodeURIComponent(term)}`;
    const cached = this.cache.get(url);
    if (cached) {
      this.cache.delete(url);
      this.cache.set(url, cached);
      return cached;
    }

    const hits = (await request<SearchHit[]>(url, signal, (response) => response.json())) ?? [];
    signal?.throwIfAborted();
    const results = hits.map(({ _id, keywords }) => ({
      id: _id,
      keywords: keywords.map(({ keyword }) => keyword),
    }));
    this.cache.set(url, results);
    if (this.cache.size > cacheLimit) this.cache.delete(this.cache.keys().next().value!);
    return results;
  }

  imageUrl(id: number, { skin, hair, resolution }: ImageOptions = {}): string {
    if (!skin && !hair) {
      return `https://static.arasaac.org/pictograms/${id}/${id}_${resolution ?? 500}.png`;
    }
    const params = new URLSearchParams();
    if (skin) params.set('skin', skin);
    if (hair) params.set('hair', hair);
    if (resolution) params.set('resolution', String(resolution));
    params.set('download', 'false');
    return `${API}/${id}?${params}`;
  }

  async fetchImageBlob(url: string, signal?: AbortSignal): Promise<Blob> {
    const blob = await request(url, signal, (response) => response.blob());
    if (!blob) throw new PictureGoneError();
    if (!blob.type.startsWith('image/')) {
      throw new ArasaacAnswerError('Завантажений файл не є зображенням.');
    }
    return blob;
  }
}
