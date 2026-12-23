import { DestroyRef, DOCUMENT, inject, Injectable, isDevMode, signal } from '@angular/core';
import { SPEECH_ALIASES } from '../../data/speech-aliases.generated';
import { normalizeSpeechText } from './speech-text';

export { aliasSoundsLikeLabel, normalizeSpeechText } from './speech-text';

/** Where the pre-generated voice files live (relative to <base href>). */
export const AUDIO_MANIFEST_URL = 'audio/manifest.json';
export const AUDIO_FOLDER = 'audio/uk/';

/**
 * Pre-generated Ukrainian voice files (Google Cloud Text-to-Speech, voice Aoede) for the
 * dictionary words. The manifest is loaded lazily the first time a show mode needs it, never as part
 * of the initial bundle. The few spelling-variant aliases that borrow a label's voice are precomputed
 * (`speech-aliases.generated.ts`), so the full dictionary is not loaded for voice. A failed load is
 * not remembered: it is retried when the browser comes back online and when a show mode opens.
 */
@Injectable({ providedIn: 'root' })
export class DictionaryAudioService {
  private readonly doc = inject(DOCUMENT);
  private readonly files = signal<Record<string, string>>({});
  private readonly aliases: ReadonlyMap<string, string> = new Map(SPEECH_ALIASES);
  private loading?: Promise<void>;
  /** A signal: a page that tells which words have no voice waits until this is settled. */
  private readonly state = signal<'idle' | 'loading' | 'ready' | 'failed'>('idle');

  constructor() {
    const win = this.doc.defaultView;
    const retry = () => {
      if (!this.ready) void this.load();
    };
    win?.addEventListener('online', retry);
    inject(DestroyRef).onDestroy(() => win?.removeEventListener('online', retry));
  }

  /** True once the manifest has loaded. */
  get ready(): boolean {
    return this.state() === 'ready';
  }

  /** True while a load is in flight, so a tap may briefly wait for it. */
  get loadingNow(): boolean {
    return this.state() === 'loading';
  }

  /** Starts loading unless it is done or under way; safe to call again. Never rejects. */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    this.state.set('loading');
    this.loading = this.fetchAll().then((ok) => {
      this.state.set(ok ? 'ready' : 'failed');
      // Forget a failure so the next call tries again.
      if (!ok) this.loading = undefined;
    });
    return this.loading;
  }

  /** The file name for a text, once the manifest is loaded. */
  fileFor(text: string): string | undefined {
    const key = normalizeSpeechText(text);
    if (!key) return undefined;
    const files = this.files();
    const file = files[key] ?? files[this.aliases.get(key) ?? ''];
    return typeof file === 'string' && /^[A-Za-z0-9]+\.mp3$/.test(file) ? file : undefined;
  }

  urlFor(text: string): string | undefined {
    const file = this.fileFor(text);
    return file ? AUDIO_FOLDER + file : undefined;
  }

  private async fetchAll(): Promise<boolean> {
    const files = await this.fetchManifest();
    if (!files) return false;
    this.files.set(files);
    return true;
  }

  private async fetchManifest(): Promise<Record<string, string> | undefined> {
    try {
      // The app version's prefetched JS includes the manifest so stored clips can still be
      // resolved offline if the separate, lazy audio cache is dropped.
      if (!isDevMode()) {
        return (await import('../../../../public/audio/manifest.json')).default;
      }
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
}
