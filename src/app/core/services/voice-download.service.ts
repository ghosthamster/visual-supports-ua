import { DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { AUDIO_FOLDER, AUDIO_MANIFEST_URL } from './dictionary-audio.service';

export const VOICE_OFFLINE_STORAGE_KEY = 'vs-ua-voice-offline';

/** How many files are fetched at the same time. */
export const VOICE_DOWNLOAD_CONCURRENCY = 4;
/** A file that has not arrived after this long counts as failed (the rest carry on). */
export const VOICE_FILE_TIMEOUT_MS = 30_000;
/** The average size of one voice file (the manifest has no sizes), used for the size label. */
export const AVERAGE_VOICE_FILE_BYTES = 6400;

const FILE_NAME = /^[A-Za-z0-9]+\.mp3$/;

export type VoiceDownloadPhase = 'idle' | 'running' | 'stopped' | 'finished';

/** The approximate download size in whole megabytes for a number of files. */
export function approximateVoiceMegabytes(files: number): number {
  return Math.max(1, Math.round((files * AVERAGE_VOICE_FILE_BYTES) / 1_000_000));
}

/** A small, stable 53-bit string hash (cyrb53); fast, synchronous, no secure context needed. */
export function hashText(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

interface ConnectionLike extends EventTarget {
  saveData?: boolean;
}

/**
 * Downloads every dictionary voice file once, on request, so the whole dictionary plays offline.
 * It only does a plain `fetch` of each file: the Angular service worker's lazy `audio` asset group
 * (ngsw-config.json) answers the request and stores the response. Nothing runs by itself; the
 * manifest (a small list of file names) is read only to know what there is to download.
 */
@Injectable({ providedIn: 'root' })
export class VoiceDownloadService {
  private readonly win = inject(DOCUMENT).defaultView;
  private readonly baseUri = inject(DOCUMENT).baseURI;
  private files: string[] = [];
  private readonly savedFiles = new Set<string>();
  private failedFiles: string[] = [];
  private controller?: AbortController;
  private signature = '';
  private preparing?: Promise<void>;

  /** Number of files in the manifest; 0 until it has been read. */
  readonly total = signal(0);
  /** Files stored so far. */
  readonly saved = signal(0);
  /** Files that failed in the last run (still to retry). */
  readonly failed = signal(0);
  readonly phase = signal<VoiceDownloadPhase>('idle');
  /** True when the manifest could not be read. */
  readonly manifestFailed = signal(false);
  /** True when every file of the current manifest was stored (also remembered across visits). */
  readonly complete = signal(false);
  /** True when a marker exists for an older manifest: there are new or changed voices. */
  readonly outdated = signal(false);
  /** True when a service worker controls this page, so a fetch is cached for offline use. */
  readonly controlled = signal(this.hasController());
  /** True when the browser asks to save data. */
  readonly saveData = signal(this.readSaveData());

  constructor() {
    const win = this.win;
    const container = win?.navigator?.serviceWorker;
    const connection = this.connection();
    const onController = () => this.controlled.set(this.hasController());
    const onConnection = () => this.saveData.set(this.readSaveData());
    container?.addEventListener?.('controllerchange', onController);
    connection?.addEventListener?.('change', onConnection);
    inject(DestroyRef).onDestroy(() => {
      container?.removeEventListener?.('controllerchange', onController);
      connection?.removeEventListener?.('change', onConnection);
    });
  }

  /** Reads the manifest (once; a failure may be retried). Never rejects. */
  prepare(): Promise<void> {
    this.preparing ??= this.loadManifest().then((ok) => {
      if (!ok) this.preparing = undefined;
    });
    return this.preparing;
  }

  /** Downloads every file that is not stored yet. */
  start(): Promise<void> {
    return this.run(() => this.files.filter((file) => !this.savedFiles.has(file)));
  }

  /** Downloads only the files that failed in the last run. */
  retryFailed(): Promise<void> {
    return this.run(() => this.failedFiles.slice());
  }

  /** Stops the run; files that are already stored stay stored. */
  stop(): void {
    this.controller?.abort();
  }

  private async run(pick: () => string[]): Promise<void> {
    if (this.phase() === 'running') return;
    await this.prepare();
    if (!this.files.length) return;
    const queue = pick();
    const controller = new AbortController();
    this.controller = controller;
    this.failedFiles = [];
    this.failed.set(0);
    this.phase.set('running');

    let next = 0;
    const worker = async () => {
      while (!controller.signal.aborted && next < queue.length) {
        const file = queue[next++];
        const outcome = await this.download(file, controller.signal);
        if (outcome === 'aborted') return;
        if (outcome === 'ok') {
          this.savedFiles.add(file);
          this.saved.set(this.savedFiles.size);
        } else {
          this.failedFiles.push(file);
          this.failed.set(this.failedFiles.length);
        }
      }
    };
    const workers = Math.min(VOICE_DOWNLOAD_CONCURRENCY, queue.length);
    await Promise.all(Array.from({ length: workers }, worker));

    // Files that were in flight when the run was stopped are neither stored nor failed.
    if (controller.signal.aborted) {
      this.phase.set('stopped');
      return;
    }
    this.phase.set('finished');
    if (this.savedFiles.size === this.files.length) this.markComplete();
  }

  private async download(
    file: string,
    runSignal: AbortSignal,
  ): Promise<'ok' | 'failed' | 'aborted'> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    runSignal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, VOICE_FILE_TIMEOUT_MS);
    try {
      const response = await fetch(new URL(AUDIO_FOLDER + file, this.baseUri), {
        signal: controller.signal,
      });
      // A dev server may answer a missing file with the app's HTML page and status 200.
      const type = response.headers?.get('content-type') ?? '';
      if (!response.ok || type.includes('text/html')) return 'failed';
      // Read it all: the service worker stores its own copy, this one only proves it arrived.
      await response.arrayBuffer();
      return 'ok';
    } catch {
      return runSignal.aborted ? 'aborted' : 'failed';
    } finally {
      clearTimeout(timer);
      runSignal.removeEventListener('abort', abort);
    }
  }

  private async loadManifest(): Promise<boolean> {
    try {
      const response = await fetch(new URL(AUDIO_MANIFEST_URL, this.baseUri));
      if (!response.ok) throw new Error('manifest');
      const data: unknown = await response.json();
      if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        throw new Error('manifest');
      }
      const files = [
        ...new Set(Object.values(data).filter((v): v is string => typeof v === 'string')),
      ]
        .filter((name) => FILE_NAME.test(name))
        .sort();
      if (!files.length) throw new Error('manifest');
      this.files = files;
      this.signature = JSON.stringify({ count: files.length, hash: hashText(files.join('\n')) });
      this.total.set(files.length);
      this.manifestFailed.set(false);
      this.restoreMarker();
      return true;
    } catch {
      this.manifestFailed.set(true);
      return false;
    }
  }

  private restoreMarker() {
    const stored = this.readMarker();
    const matches = stored === this.signature;
    this.complete.set(matches);
    this.outdated.set(!!stored && !matches);
    // Everything was stored on an earlier visit; a new run still goes through all files, which the
    // service worker answers from its cache.
    if (matches && this.phase() === 'idle') this.saved.set(this.files.length);
  }

  private markComplete() {
    this.complete.set(true);
    this.outdated.set(false);
    try {
      this.win?.localStorage?.setItem(VOICE_OFFLINE_STORAGE_KEY, this.signature);
    } catch {
      // Without storage the section simply offers the download again next time.
    }
  }

  private readMarker(): string | null {
    try {
      return this.win?.localStorage?.getItem(VOICE_OFFLINE_STORAGE_KEY) ?? null;
    } catch {
      return null;
    }
  }

  private hasController(): boolean {
    return !!this.win?.navigator?.serviceWorker?.controller;
  }

  private connection(): ConnectionLike | undefined {
    return (this.win?.navigator as (Navigator & { connection?: ConnectionLike }) | undefined)
      ?.connection;
  }

  private readSaveData(): boolean {
    return this.connection()?.saveData === true;
  }
}
