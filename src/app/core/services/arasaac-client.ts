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
  try {
    const response = await fetch(url, { signal });
    if (response.status === 404) return undefined;
    // A connection can also fail while reading the response body.
    if (response.ok) return await read(response);
  } catch (error) {
    rethrowAbort(error, signal);
  }
  throw new Error(connectionError);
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
    if (!blob) throw new Error('Не вдалося завантажити піктограму (404).');
    if (!blob.type.startsWith('image/')) throw new Error('Завантажений файл не є зображенням.');
    return blob;
  }
}
