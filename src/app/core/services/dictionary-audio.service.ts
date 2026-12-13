import { DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';

/** Where the pre-generated voice files live (relative to <base href>). */
export const AUDIO_MANIFEST_URL = 'audio/manifest.json';
export const AUDIO_FOLDER = 'audio/uk/';

/** The key used by the manifest: NFC, trimmed, single-spaced, lower case, one apostrophe form. */
export function normalizeSpeechText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[’ʼ‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('uk-UA');
}

// Limit exceptions to specific alias/label pairs so they cannot voice an unrelated entry.
const ALIAS_ALLOWLIST = new Map([['іти до школи', 'йти до школи']]);

/** Only spelling variants can borrow a label's audio. Search aliases may mean different things. */
export function aliasSoundsLikeLabel(alias: string, label: string): boolean {
  const key = normalizeSpeechText(alias);
  const target = normalizeSpeechText(label);
  const spelling = (word: string) => word.replace(/[\s\p{Dash_Punctuation}]+/gu, ' ');
  return ALIAS_ALLOWLIST.get(key) === target || spelling(key) === spelling(target);
}

/**
 * Pre-generated Ukrainian voice files (Google Cloud Text-to-Speech, voice Aoede) for the
 * dictionary words. Both the manifest and the vocabulary (for aliases) are loaded lazily the first
 * time a show mode needs them, never as part of the initial bundle. A failed load is not
 * remembered: it is retried when the browser comes back online and when a show mode opens.
 */
@Injectable({ providedIn: 'root' })
export class DictionaryAudioService {
  private readonly doc = inject(DOCUMENT);
  private readonly files = signal<Record<string, string>>({});
  private aliases = new Map<string, string>();
  private loading?: Promise<void>;
  private loaded = false;

  constructor() {
    const win = this.doc.defaultView;
    const retry = () => {
      if (!this.loaded) void this.load();
    };
    win?.addEventListener('online', retry);
    inject(DestroyRef).onDestroy(() => win?.removeEventListener('online', retry));
  }

  /** True once the manifest (and the alias list) has loaded. */
  get ready(): boolean {
    return this.loaded;
  }

  /** True while a load is in flight, so a tap may briefly wait for it. */
  get loadingNow(): boolean {
    return !this.loaded && !!this.loading;
  }

  /** Starts loading unless it is done or under way; safe to call again. Never rejects. */
  load(): Promise<void> {
    if (this.loaded) return Promise.resolve();
    this.loading ??= this.fetchAll().then((ok) => {
      this.loaded = ok;
      // Forget a failure so the next call tries again.
      if (!ok) this.loading = undefined;
    });
    return this.loading;
  }

  /** The URL of the voice file for a text, once loaded; undefined when there is none. */
  urlFor(text: string): string | undefined {
    const key = normalizeSpeechText(text);
    if (!key) return undefined;
    const files = this.files();
    const file = files[key] ?? files[this.aliases.get(key) ?? ''];
    return typeof file === 'string' && /^[A-Za-z0-9]+\.mp3$/.test(file)
      ? AUDIO_FOLDER + file
      : undefined;
  }

  private async fetchAll(): Promise<boolean> {
    const [files, aliases] = await Promise.all([this.fetchManifest(), this.buildAliases()]);
    if (!files || !aliases) return false;
    this.aliases = aliases;
    this.files.set(files);
    return true;
  }

  private async fetchManifest(): Promise<Record<string, string> | undefined> {
    try {
      const response = await fetch(new URL(AUDIO_MANIFEST_URL, this.doc.baseURI));
      if (!response.ok) return undefined;
      const data: unknown = await response.json();
      return typeof data === 'object' && data !== null && !Array.isArray(data)
        ? Object.assign(Object.create(null), data)
        : undefined;
    } catch {
      return undefined;
    }
  }

  private async buildAliases(): Promise<Map<string, string> | undefined> {
    const map = new Map<string, string>();
    try {
      const { VOCABULARY_UK } = await import('../../data/vocabulary-uk');
      for (const entry of VOCABULARY_UK) {
        const label = normalizeSpeechText(entry.uk);
        for (const alias of entry.aliases ?? []) {
          const key = normalizeSpeechText(alias);
          // The first entry wins, and a word's own label is never remapped.
          if (key && key !== label && !map.has(key) && aliasSoundsLikeLabel(key, label)) {
            map.set(key, label);
          }
        }
      }
    } catch {
      // The vocabulary chunk could not load (offline): try again later.
      return undefined;
    }
    return map;
  }
}
