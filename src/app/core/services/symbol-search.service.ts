import { inject, Injectable } from '@angular/core';
import type { VocabularyEntry } from '../../data/vocabulary-uk';
import {
  ArasaacClient,
  ArasaacTimeoutError,
  type ImageOptions,
  rethrowAbort,
} from './arasaac-client';
import { VocabularyService } from './vocabulary.service';

export interface SymbolSearchResult {
  arasaacId: number;
  labelUk: string;
  imageUrl: string;
  matchedBy: 'pinned' | 'uk' | 'mapped' | 'en';
}

export interface SymbolSearchResponse {
  results: SymbolSearchResult[];
  /** The dictionary or an external lookup failed. Successful hits are still usable. */
  partial: boolean;
}

const resultLimit = 60;
const mappedTermLimit = 3;
/** Below this many pins and keyword-confirmed hits, loose ARASAAC matches fill the list. */
const minRelevantResults = 4;
const wordPattern = /[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu;
const stopWords = new Set(['a', 'an', 'the', 'to', 'of', 'for', 'on', 'in', 'at', 'with', 'and']);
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
  if (query.length >= 3) {
    if (label.startsWith(query)) return 2;
    if (aliases.some((alias) => alias.startsWith(query))) return 3;
  }
  return Infinity;
}

/** Among prefix matches the closest word form comes first: fewer words, then shorter. */
function formDistance(entry: VocabularyEntry): number {
  const label = dictionaryKey(entry.uk);
  return label.split(' ').length * 1000 + label.length;
}

function words(text: string): string[] {
  return dictionaryKey(text).match(wordPattern) ?? [];
}

const cyrillic = /^[\p{Script=Cyrillic}']+$/u;

function contentWords(term: string): string[] {
  const all = words(term);
  const wanted = all.filter((word) => !stopWords.has(word));
  return wanted.length ? wanted : all;
}

/** The same word, allowing a prefix, an English plural or a Ukrainian ending ("книга"/"книги"). */
function sameWord(keyword: string, term: string): boolean {
  if (keyword === term) return true;
  // "I" in "I'm", but not the single Ukrainian letter "м" in "м'яч".
  if (/^[a-z]{1,2}$/u.test(term) && keyword.startsWith(term + "'")) return true;
  if (term.length >= 3 && keyword.startsWith(term)) return true;
  if (keyword.length >= 3 && term.startsWith(keyword)) return true;
  if (keyword.length < 3 || term.length < 3) return false;
  if (term.endsWith('y') && keyword === term.slice(0, -1) + 'ies') return true;
  if (keyword.endsWith('y') && term === keyword.slice(0, -1) + 'ies') return true;
  if (keyword.length < 4 || term.length < 4 || !cyrillic.test(keyword + term)) return false;
  let common = 0;
  while (common < keyword.length && keyword[common] === term[common]) common++;
  // Bound both endings: "книжка"/"книжками" share a stem, "пити"/"питання" do not.
  return (
    common >= 3 &&
    Math.min(keyword.length, term.length) - common <= 2 &&
    Math.max(keyword.length, term.length) - common <= 3
  );
}

/**
 * ARASAAC matches loosely (tags, categories): "book" also returns every fairy-tale character. A hit
 * is relevant when one keyword contains every content word of a searched term for the entry.
 */
function isRelevant(keywords: readonly string[], alternatives: string[][]): boolean {
  return keywords.some((keyword) => {
    const present = words(keyword);
    return alternatives.some((needed) =>
      needed.every((word) => present.some((other) => sameWord(other, word))),
    );
  });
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
      .sort(
        (a, b) =>
          a.rank - b.rank || (a.rank >= 2 ? formDistance(a.entry) - formDistance(b.entry) : 0),
      );
    const terms = new Map<string, { term: string; primary: string }>();
    const results = new Map<number, SymbolSearchResult>();
    const client = this.client;

    let stalled = false;
    async function lookup(lang: 'uk' | 'en', term: string) {
      signal?.throwIfAborted();
      // The lookups run one after another: once one has timed out, do not wait for the rest.
      if (stalled) return [];
      try {
        return await client.search(lang, term, signal);
      } catch (error) {
        rethrowAbort(error, signal);
        stalled ||= error instanceof ArasaacTimeoutError;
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
        if (key && !terms.has(key)) terms.set(key, { term: term.trim(), primary: entry.en[0] });
      }
    }

    // Keep loose hits only while there are too few pins and keyword matches.
    const loose: (() => void)[] = [];
    function take(
      group: { id: number; keywords: string[] }[],
      term: string,
      matchedBy: SymbolSearchResult['matchedBy'],
      label: (id: number, keywords: string[]) => string,
      primary = term,
    ) {
      // ARASAAC returns some "school" hits only under "school building". Accept the primary
      // translation of this same entry, never a shorter term from a different dictionary match.
      const alternatives = (term === primary ? [term] : [term, primary])
        .map(contentWords)
        .filter((tokens) => tokens.length > 0);
      for (const { id, keywords } of group) {
        if (results.size === resultLimit) break;
        if (results.has(id)) continue;
        if (isRelevant(keywords, alternatives)) add(id, matchedBy, label(id, keywords));
        else if (results.size < minRelevantResults) {
          loose.push(() => add(id, matchedBy, label(id, keywords)));
        }
      }
    }

    for (const term of nativeTerms(typed)) {
      if (results.size === resultLimit) break;
      take(await lookup('uk', term), term, 'uk', (_id, keywords) => matchedKeyword(keywords, term));
    }

    // Fetch at most three mapped terms in parallel, retaining dictionary order.
    if (results.size < resultLimit) {
      const mapped = [...terms.values()];
      const hits = await Promise.all(mapped.map(({ term }) => lookup('en', term)));
      mapped.forEach(({ term, primary }, index) =>
        take(hits[index], term, 'mapped', pinnedLabel, primary),
      );
    }

    if (results.size < resultLimit && !/\p{Script=Cyrillic}/u.test(typed) && !terms.has(query)) {
      // English terms are ordered best first. Prefer a primary translation
      // over an earlier entry that only lists the query as a synonym.
      take(await lookup('en', typed), typed, 'en', (id) => pinnedLabel(id));
    }

    if (results.size < minRelevantResults) {
      for (const addLoose of loose) {
        if (results.size === resultLimit) break;
        addLoose();
      }
    }

    signal?.throwIfAborted();
    return { results: [...results.values()], partial };
  }
}
