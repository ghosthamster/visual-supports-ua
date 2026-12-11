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

@Injectable({ providedIn: 'root' })
export class ArasaacClient {
  async search(lang: 'uk' | 'en', term: string, signal?: AbortSignal): Promise<Pictogram[]> {
    const response = await fetch(`${API}/${lang}/search/${encodeURIComponent(term)}`, { signal });
    if (response.status === 404) return [];
    if (!response.ok) throw new Error(`Помилка пошуку в ARASAAC (${response.status}).`);

    const hits: SearchHit[] = await response.json();
    return hits.map(({ _id, keywords }) => ({
      id: _id,
      keywords: keywords.map(({ keyword }) => keyword),
    }));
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
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`Не вдалося завантажити піктограму (${response.status}).`);
    return response.blob();
  }
}
