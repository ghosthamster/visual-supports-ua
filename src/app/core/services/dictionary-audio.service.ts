import { DOCUMENT, inject, Injectable } from '@angular/core';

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

/**
 * Pre-generated Ukrainian voice files (Google Cloud Text-to-Speech, voice Aoede) for the
 * dictionary words. Both the manifest and the vocabulary (for aliases) are loaded lazily the first
 * time a show mode needs them, never as part of the initial bundle.
 */
@Injectable({ providedIn: 'root' })
export class DictionaryAudioService {
  private readonly doc = inject(DOCUMENT);
  private files: Record<string, string> = {};
  private aliases = new Map<string, string>();
  private loading?: Promise<void>;

  /** Starts loading once; safe to call again. Never rejects. */
  load(): Promise<void> {
    this.loading ??= this.fetchAll();
    return this.loading;
  }

  /** The URL of the voice file for a text, once loaded; undefined when there is none. */
  urlFor(text: string): string | undefined {
    const key = normalizeSpeechText(text);
    if (!key) return undefined;
    const file = this.files[key] ?? this.files[this.aliases.get(key) ?? ''];
    return typeof file === 'string' && /^[A-Za-z0-9]+\.mp3$/.test(file)
      ? AUDIO_FOLDER + file
      : undefined;
  }

  private async fetchAll(): Promise<void> {
    const [files, aliases] = await Promise.all([this.fetchManifest(), this.buildAliases()]);
    this.files = files;
    this.aliases = aliases;
  }

  private async fetchManifest(): Promise<Record<string, string>> {
    try {
      const response = await fetch(new URL(AUDIO_MANIFEST_URL, this.doc.baseURI));
      if (!response.ok) return {};
      const data: unknown = await response.json();
      return typeof data === 'object' && data !== null && !Array.isArray(data)
        ? Object.assign(Object.create(null), data)
        : {};
    } catch {
      return {};
    }
  }

  private async buildAliases(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    try {
      const { VOCABULARY_UK } = await import('../../data/vocabulary-uk');
      for (const entry of VOCABULARY_UK) {
        const label = normalizeSpeechText(entry.uk);
        for (const alias of entry.aliases ?? []) {
          const key = normalizeSpeechText(alias);
          // The first entry wins, and a word's own label is never remapped.
          if (key && key !== label && !map.has(key)) map.set(key, label);
        }
      }
    } catch {
      // Without the vocabulary only exact labels are voiced.
    }
    return map;
  }
}
