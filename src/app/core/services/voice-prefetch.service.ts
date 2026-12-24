import { DestroyRef, DOCUMENT, inject, Injectable } from '@angular/core';
import { AUDIO_FOLDER, DictionaryAudioService } from './dictionary-audio.service';
import { normalizeSpeechText } from './speech-text';
import { readVoiceFile } from './voice-file-download';

/** Fewer than the download in Settings: a tap or a picture must not wait for these. */
export const VOICE_PREFETCH_CONCURRENCY = 2;
/** A file that keeps failing is left to the tap itself. */
export const VOICE_PREFETCH_TRIES = 3;

/**
 * Fetches the voice files of the words on an open board before anyone taps them, so they sound at
 * once and without internet. Like `VoiceDownloadService` it only does a plain `fetch`: the service
 * worker's lazy `audio` group stores the answer. Until a worker controls the page nothing would be
 * stored, so the words wait for it, and for the network. Never throws and never shows an error: a
 * word that is not stored still loads at its first tap, as before. That is also what a device that
 * saves data gets, as with the pictures of `PictureBackfill`.
 */
@Injectable({ providedIn: 'root' })
export class VoicePrefetch {
  private readonly doc = inject(DOCUMENT);
  private readonly win = this.doc.defaultView;
  private readonly dictionary = inject(DictionaryAudioService);
  private readonly destroyed = new AbortController();
  /** Normalized words still to look at. */
  private readonly waiting = new Set<string>();
  /** Files fetched or being fetched in this visit. */
  private readonly asked = new Set<string>();
  private readonly failures = new Map<string, number>();
  private running = false;

  constructor() {
    const worker = this.win?.navigator?.serviceWorker;
    const controlled = () => void this.run();
    const online = () => {
      this.failures.clear();
      void this.run();
    };
    worker?.addEventListener?.('controllerchange', controlled);
    this.win?.addEventListener('online', online);
    inject(DestroyRef).onDestroy(() => {
      this.destroyed.abort();
      worker?.removeEventListener?.('controllerchange', controlled);
      this.win?.removeEventListener('online', online);
    });
  }

  /** Call it as often as you like: a file is fetched once. */
  keep(texts: readonly string[]): void {
    for (const text of texts) {
      const word = normalizeSpeechText(text);
      if (word) this.waiting.add(word);
    }
    void this.run();
  }

  private possible(): boolean {
    const navigator = this.win?.navigator as
      (Navigator & { connection?: { saveData?: boolean } }) | undefined;
    return (
      !this.destroyed.signal.aborted &&
      !!navigator?.serviceWorker?.controller &&
      navigator.onLine !== false &&
      !navigator.connection?.saveData
    );
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const failed: string[] = [];
    // The loop also takes the words that arrive while the last file is on its way.
    while (this.waiting.size && this.possible()) {
      await this.dictionary.load();
      if (!this.dictionary.ready) break;
      await Promise.all(
        Array.from({ length: VOICE_PREFETCH_CONCURRENCY }, () => this.work(failed)),
      );
    }
    this.running = false;
    // For the next call, or for when the network is back.
    for (const word of failed) this.waiting.add(word);
  }

  private async work(failed: string[]): Promise<void> {
    for (const word of this.waiting) {
      if (!this.possible()) return;
      this.waiting.delete(word);
      const file = this.dictionary.fileFor(word);
      if (!file || this.asked.has(file)) continue;
      const failures = this.failures.get(file) ?? 0;
      if (failures >= VOICE_PREFETCH_TRIES) continue;
      this.asked.add(file);
      const size = await readVoiceFile(
        new URL(AUDIO_FOLDER + file, this.doc.baseURI),
        this.destroyed.signal,
        async (response) => (await response.arrayBuffer()).byteLength,
      );
      if (size) continue;
      this.asked.delete(file);
      this.failures.set(file, failures + 1);
      failed.push(word);
    }
  }
}
