import { inject, Injectable, InjectionToken } from '@angular/core';
import { VOCABULARY_UK, type VocabularyEntry } from '../../data/vocabulary-uk';
import { ArasaacClient, type ImageOptions } from './arasaac-client';

export interface SymbolSearchResult {
  arasaacId: number;
  labelUk: string;
  imageUrl: string;
  matchedBy: 'pinned' | 'uk' | 'mapped' | 'en';
}

export const SEARCH_VOCABULARY = new InjectionToken<readonly VocabularyEntry[]>(
  'SEARCH_VOCABULARY',
  {
    factory: () => VOCABULARY_UK,
  },
);

function normalize(text: string): string {
  return text.trim().toLowerCase().replace(/[’ʼ]/g, "'");
}

function rank(entry: VocabularyEntry, query: string): number {
  const label = normalize(entry.uk);
  if (label === query) return 0;
  const aliases = entry.aliases?.map(normalize) ?? [];
  if (aliases.includes(query)) return 1;
  if (label.startsWith(query) || aliases.some((alias) => alias.startsWith(query))) return 2;
  return Infinity;
}

@Injectable({ providedIn: 'root' })
export class SymbolSearchService {
  private readonly client = inject(ArasaacClient);
  private readonly vocabulary = inject(SEARCH_VOCABULARY);

  async search(
    text: string,
    signal?: AbortSignal,
    options?: ImageOptions,
  ): Promise<SymbolSearchResult[]> {
    signal?.throwIfAborted();
    const query = normalize(text);
    if (!query) return [];

    const matches = this.vocabulary
      .map((entry) => ({ entry, rank: rank(entry, query) }))
      .filter((match) => Number.isFinite(match.rank))
      .sort((a, b) => a.rank - b.rank);
    const terms = new Map<string, string>();
    const results = new Map<number, SymbolSearchResult>();

    const client = this.client;
    const labels = new Map<number, string>();
    for (const entry of this.vocabulary) {
      if (entry.arasaacId && !labels.has(entry.arasaacId)) labels.set(entry.arasaacId, entry.uk);
    }

    // Keep the first match's position and provenance. A later dictionary
    // match can still supply a label for an earlier native keyword hit.
    function add(id: number, matchedBy: SymbolSearchResult['matchedBy'], labelUk: string) {
      if (matchedBy !== 'uk' && labelUk && !labels.has(id)) labels.set(id, labelUk);
      if (!results.has(id)) {
        results.set(id, {
          arasaacId: id,
          labelUk,
          matchedBy,
          imageUrl: client.imageUrl(id, options),
        });
      }
    }

    for (const { entry } of matches) {
      if (entry.arasaacId) add(entry.arasaacId, 'pinned', entry.uk);
      for (const term of entry.en) {
        const key = normalize(term);
        if (!terms.has(key)) terms.set(key, entry.uk);
      }
    }

    for (const { id, keywords } of await client.search('uk', query, signal)) {
      add(id, 'uk', keywords[0] ?? '');
    }

    // A short prefix can match many words. Bound concurrent requests and
    // consume them in dictionary order, regardless of network timing.
    const mapped = [...terms];
    for (let i = 0; i < mapped.length; i += 4) {
      signal?.throwIfAborted();
      const batch = mapped.slice(i, i + 4);
      const hits = await Promise.all(batch.map(([term]) => client.search('en', term, signal)));
      hits.forEach((group, index) => {
        for (const { id } of group) add(id, 'mapped', batch[index][1]);
      });
    }

    if (!terms.has(query)) {
      signal?.throwIfAborted();
      const entry = this.vocabulary.find((item) =>
        item.en.some((term) => normalize(term) === query),
      );
      for (const { id } of await client.search('en', query, signal)) {
        add(id, 'en', entry?.uk ?? '');
      }
    }

    signal?.throwIfAborted();
    for (const result of results.values()) {
      if (result.matchedBy !== 'pinned')
        result.labelUk = labels.get(result.arasaacId) ?? result.labelUk;
    }
    return [...results.values()];
  }
}
