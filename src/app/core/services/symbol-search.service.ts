import { inject, Injectable } from '@angular/core';
import type { VocabularyEntry } from '../../data/vocabulary-uk';
import { ArasaacClient, type ImageOptions, rethrowAbort } from './arasaac-client';
import { VocabularyService } from './vocabulary.service';

export interface SymbolSearchResult {
  arasaacId: number;
  labelUk: string;
  imageUrl: string;
  matchedBy: 'pinned' | 'uk' | 'mapped' | 'en';
}

export interface SymbolSearchResponse {
  results: SymbolSearchResult[];
  /** At least one external lookup failed. Local and successful hits are still usable. */
  partial: boolean;
}

const resultLimit = 60;
const mappedTermLimit = 3;
const apostrophe = /['’ʼ`‘´]/gu;

function dictionaryKey(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase().replace(apostrophe, "'");
}

function nativeTerms(text: string): string[] {
  const terms = new Set([text]);
  if (text.search(apostrophe) !== -1) {
    for (const variant of ["'", '’', 'ʼ']) terms.add(text.replace(apostrophe, variant));
  }
  return [...terms];
}

function matchedKeyword(keywords: string[], term: string): string {
  const query = term.toLowerCase();
  const words = keywords.map((word) => word.toLowerCase());
  return (
    words.find((word) => word === query) ??
    words.find((word) => word.startsWith(query)) ??
    words.find((word) => word.includes(query)) ??
    words[0] ??
    ''
  );
}

function rank(entry: VocabularyEntry, query: string): number {
  const label = dictionaryKey(entry.uk);
  if (label === query) return 0;
  const aliases = entry.aliases?.map(dictionaryKey) ?? [];
  if (aliases.includes(query)) return 1;
  if (
    query.length >= 3 &&
    (label.startsWith(query) || aliases.some((alias) => alias.startsWith(query)))
  ) {
    return 2;
  }
  return Infinity;
}

@Injectable({ providedIn: 'root' })
export class SymbolSearchService {
  private readonly client = inject(ArasaacClient);
  private readonly dictionary = inject(VocabularyService);

  async search(
    text: string,
    signal?: AbortSignal,
    options?: ImageOptions,
  ): Promise<SymbolSearchResponse> {
    signal?.throwIfAborted();
    const typed = text.trim();
    if (!typed) return { results: [], partial: false };

    // The dictionary is a lazy chunk (cached offline by the service worker). If it cannot load, the
    // ARASAAC lookups below still work, so report a partial result instead of failing the search.
    let partial = false;
    let vocabulary: readonly VocabularyEntry[] = [];
    try {
      vocabulary = await this.dictionary.load();
    } catch {
      partial = true;
    }
    signal?.throwIfAborted();

    const query = dictionaryKey(typed);
    const matches = vocabulary
      .map((entry) => ({ entry, rank: rank(entry, query) }))
      .filter((match) => Number.isFinite(match.rank))
      .sort((a, b) => a.rank - b.rank);
    const terms = new Map<string, { term: string }>();
    const results = new Map<number, SymbolSearchResult>();
    const client = this.client;

    async function lookup(lang: 'uk' | 'en', term: string) {
      signal?.throwIfAborted();
      try {
        return await client.search(lang, term, signal);
      } catch (error) {
        rethrowAbort(error, signal);
        partial = true;
        return [];
      }
    }

    // A translated hit only gets a Ukrainian label when the dictionary pins that exact picture.
    // Otherwise "мити руки" would label a car wash; the teacher names it in the confirm step.
    const pinnedLabel = (id: number) => vocabulary.find((item) => item.arasaacId === id)?.uk ?? '';

    function add(id: number, matchedBy: SymbolSearchResult['matchedBy'], labelUk: string) {
      if (results.size >= resultLimit || results.has(id)) return;
      results.set(id, {
        arasaacId: id,
        labelUk,
        matchedBy,
        imageUrl: client.imageUrl(id, options),
      });
    }

    for (const { entry } of matches) {
      if (entry.arasaacId) add(entry.arasaacId, 'pinned', entry.uk);
      for (const term of entry.en) {
        if (terms.size === mappedTermLimit) break;
        const key = dictionaryKey(term);
        if (key && !terms.has(key)) terms.set(key, { term: term.trim() });
      }
    }

    for (const term of nativeTerms(typed)) {
      if (results.size === resultLimit) break;
      for (const { id, keywords } of await lookup('uk', term)) {
        if (results.size === resultLimit) break;
        add(id, 'uk', matchedKeyword(keywords, term));
      }
    }

    // Fetch at most three mapped terms in parallel, retaining dictionary order.
    if (results.size < resultLimit) {
      const mapped = [...terms.values()];
      const hits = await Promise.all(mapped.map(({ term }) => lookup('en', term)));
      for (const group of hits) {
        for (const { id } of group) add(id, 'mapped', pinnedLabel(id));
      }
    }

    if (results.size < resultLimit && !/\p{Script=Cyrillic}/u.test(typed) && !terms.has(query)) {
      // English terms are ordered best first. Prefer a primary translation
      // over an earlier entry that only lists the query as a synonym.
      for (const { id } of await lookup('en', typed)) {
        if (results.size === resultLimit) break;
        add(id, 'en', pinnedLabel(id));
      }
    }

    signal?.throwIfAborted();
    return { results: [...results.values()], partial };
  }
}
