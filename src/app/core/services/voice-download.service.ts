import { APP_LOCAL_STORAGE_KEYS } from '../app-storage';
import { computed, DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { SPEECH_ALIASES } from '../../data/speech-aliases.generated';
import { AUDIO_FOLDER, AUDIO_MANIFEST_URL } from './dictionary-audio.service';
import { normalizeSpeechText } from './speech-text';

export const VOICE_OFFLINE_STORAGE_KEY = APP_LOCAL_STORAGE_KEYS.voiceOffline;

/** How many files are fetched at the same time. */
export const VOICE_DOWNLOAD_CONCURRENCY = 4;
/** A file that has not arrived after this long counts as failed (the rest carry on). */
export const VOICE_FILE_TIMEOUT_MS = 30_000;
/** Fallback for dev builds without the generated size file. */
export const AVERAGE_VOICE_FILE_BYTES = 6400;

const FILE_NAME = /^[A-Za-z0-9]+\.mp3$/;

export type VoiceDownloadPhase = 'idle' | 'running' | 'stopped' | 'finished';

/** The approximate download size in whole megabytes for a number of files. */
export function approximateVoiceMegabytes(files: number, bytes?: number): number {
  return Math.max(1, Math.round((bytes ?? files * AVERAGE_VOICE_FILE_BYTES) / 1_000_000));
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
  /** Manifest key (the normalised text) → file, for the voice of one given text. */
  private byKey: ReadonlyMap<string, string> = new Map();
  private readonly aliases: ReadonlyMap<string, string> = new Map(SPEECH_ALIASES);
  private readonly savedFiles = new Set<string>();
  private failedFiles: string[] = [];
  private controller?: AbortController;
  private signature = '';
  private preparing?: Promise<void>;
  /**
   * Counts the resets ({@link forgetDownload}). Work that started before a reset (a download, or a
   * check of the stored marker) compares it after every wait, and when it differs the work is over:
   * it must not touch the state or write the marker, which now belong to the world after the reset.
   */
  private generation = 0;

  /** Number of files in the manifest; 0 until it has been read. */
  readonly total = signal(0);
  private readonly bytes = signal<number | undefined>(undefined);
  readonly megabytes = computed(() =>
    this.total() ? approximateVoiceMegabytes(this.total(), this.bytes()) : 0,
  );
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
    const onController = () => {
      this.controlled.set(this.hasController());
      if (!this.controlled()) this.stop();
      // On first install the initial manifest fetch may have bypassed the worker.
      // Fetch it under worker control too, so playback can resolve words offline.
      if (this.controlled() && this.preparing && this.phase() === 'idle') {
        this.preparing = this.preparing.then(() => {
          this.preparing = undefined;
          return this.prepare();
        });
      }
    };
    const onConnection = () => this.saveData.set(this.readSaveData());
    container?.addEventListener?.('controllerchange', onController);
    connection?.addEventListener?.('change', onConnection);
    inject(DestroyRef).onDestroy(() => {
      this.stop();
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
    return this.run(false);
  }

  /** Downloads only the files that failed in the last run. */
  retryFailed(): Promise<void> {
    return this.run(true);
  }

  /** Stops the run; files that are already stored stay stored. */
  stop(): void {
    this.controller?.abort();
  }

  /**
   * Forgets that the voices were downloaded, after the marker in `localStorage` was cleared. The
   * files stay in the browser's cache, so a new download is answered from there at once.
   */
  forgetDownload(): void {
    this.generation++;
    this.stop();
    this.controller = undefined;
    this.savedFiles.clear();
    this.failedFiles = [];
    this.saved.set(0);
    this.failed.set(0);
    this.complete.set(false);
    this.outdated.set(false);
    this.phase.set('idle');
  }

  /**
   * The voice files for some texts (a teacher's pack, say), without downloading the dictionary.
   * `unvoiced` lists the texts that have no file: the device voice reads them. Returns undefined
   * when the manifest could not be read.
   */
  async filesForTexts(
    texts: Iterable<string>,
  ): Promise<{ files: string[]; unvoiced: string[] } | undefined> {
    await this.prepare();
    if (this.manifestFailed()) return undefined;
    const files = new Set<string>();
    const unvoiced = new Set<string>();
    for (const text of texts) {
      const key = normalizeSpeechText(text);
      if (!key) continue;
      const file = this.byKey.get(key) ?? this.byKey.get(this.aliases.get(key) ?? '');
      if (file) files.add(file);
      else unvoiced.add(text);
    }
    return { files: [...files].sort(), unvoiced: [...unvoiced] };
  }

  /**
   * Which of `files` the service worker has not stored yet (checks the cache's keys only, never the
   * audio). `checked` is false when no worker controls this page: nothing is cached for offline use
   * then, and every file counts as missing.
   *
   * Each app version has its own audio cache, and this page cannot tell which one the worker serves
   * it from. A file counts as stored only when EVERY version's cache holds it, so an older version's
   * copy never makes a file look stored when the version in use lacks it (it would not play
   * offline). The price is a «missing» that lasts until a superseded cache is cleaned up, which is
   * the safe side to err on.
   */
  async missingOf(files: readonly string[]): Promise<{ checked: boolean; missing: string[] }> {
    if (!this.hasController()) return { checked: false, missing: [...files] };
    return { checked: true, missing: await this.missingFrom(files, true) };
  }

  /**
   * Fetches the files that are not stored yet (see {@link missingOf}: in every version's cache), so
   * the worker's lazy `audio` group stores them in the cache of the version that serves this page,
   * and reports what is still missing. It is independent of {@link start}: it neither changes the state
   * of the whole-dictionary download nor writes its marker. Never rejects.
   */
  async fetchFiles(
    files: readonly string[],
    signal?: AbortSignal,
  ): Promise<{ checked: boolean; missing: string[] }> {
    let state = await this.missingOf(files);
    if (!state.checked || !state.missing.length) return state;
    // The cache that holds the files is found by the manifest stored beside them; a manifest read
    // before the worker took over was not stored, so read it once more under its control.
    if (state.missing.length === files.length) {
      await this.refetchManifest();
      state = await this.missingOf(files);
    }
    const queue = [...state.missing];
    const stop = signal ?? new AbortController().signal;
    let next = 0;
    const worker = async () => {
      while (!stop.aborted && next < queue.length) {
        await this.download(queue[next++], stop);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(VOICE_DOWNLOAD_CONCURRENCY, queue.length) }, worker),
    );
    return this.missingOf(files);
  }

  private async refetchManifest(): Promise<void> {
    try {
      const response = await fetch(new URL(AUDIO_MANIFEST_URL, this.baseUri));
      await response.arrayBuffer();
    } catch {
      // Offline: the check that follows reports what is missing.
    }
  }

  private async run(retry: boolean): Promise<void> {
    const generation = this.generation;
    const reset = () => generation !== this.generation;
    await this.prepare();
    // A reset while the manifest was read cancels this start.
    if (reset()) return;
    // Check after the await: two callers can have been waiting for the same manifest.
    if (this.phase() === 'running' || !this.controlled() || !this.files.length) return;
    if (retry && !this.failedFiles.length) return;
    if (this.complete()) {
      // A fresh check must revisit every URL, even in the same tab.
      this.savedFiles.clear();
      this.saved.set(0);
      this.complete.set(false);
      try {
        if (this.readMarker() === this.signature) {
          this.win?.localStorage?.removeItem(VOICE_OFFLINE_STORAGE_KEY);
        }
      } catch {
        // Storage may be unavailable.
      }
    }
    const queue = retry
      ? this.failedFiles
      : this.files.filter((file) => !this.savedFiles.has(file));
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
        if (controller.signal.aborted || outcome === 'aborted') return;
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

    // On a cache write error Angular can fall back to a successful network response.
    // Only report success for files present in the worker's cache.
    if (!controller.signal.aborted && this.savedFiles.size > 0) {
      const missing = await this.missingFromCache(false);
      if (!controller.signal.aborted && !reset()) {
        for (const file of missing) {
          if (this.savedFiles.delete(file)) this.failedFiles.push(file);
        }
        this.failed.set(this.failedFiles.length);
        this.saved.set(this.savedFiles.size);
      }
    }
    // A newer run may already own the controller and the state.
    if (this.controller === controller) this.controller = undefined;
    if (reset()) return;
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
      if (response.status !== 200 || type.includes('text/html') || !response.body) {
        await response.body?.cancel();
        return 'failed';
      }
      // Drain without retaining the data. The worker caches its own response clone.
      const reader = response.body.getReader();
      let hasData = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.byteLength) hasData = true;
      }
      return hasData ? 'ok' : 'failed';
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
      this.byKey = new Map(
        Object.entries(data).filter(
          (entry): entry is [string, string] =>
            typeof entry[1] === 'string' && FILE_NAME.test(entry[1]),
        ),
      );
      this.signature = JSON.stringify({ count: files.length, hash: hashText(files.join('\n')) });
      this.total.set(files.length);
      this.manifestFailed.set(false);
      await this.restoreMarker();
      void this.loadSize(files.length);
      return true;
    } catch {
      this.files = [];
      this.byKey = new Map();
      this.total.set(0);
      this.manifestFailed.set(true);
      return false;
    }
  }

  private async loadSize(count: number) {
    try {
      const response = await fetch(new URL('audio/size.json', this.baseUri));
      const size = await response.json();
      if (size?.count === count && Number.isSafeInteger(size.bytes) && size.bytes > 0) {
        this.bytes.set(size.bytes);
      }
    } catch {
      // Optional metadata: the count-based estimate still works without it.
    }
  }

  private async restoreMarker() {
    const generation = this.generation;
    const stored = this.readMarker();
    const matches =
      stored === this.signature && this.controlled() && !(await this.missingFromCache(true)).length;
    // A reset while the cache was checked: the marker it read is gone, so apply nothing.
    if (generation !== this.generation) return;
    this.complete.set(matches);
    this.outdated.set(!!stored && stored !== this.signature);
    // Everything was stored on an earlier visit; a new run still goes through all files, which the
    // service worker answers from its cache.
    if (matches && this.phase() === 'idle') this.saved.set(this.files.length);
  }

  // Each Angular app version has a separate lazy cache. A new version can copy the
  // manifest before the old tab finishes its downloads. A localStorage marker alone
  // cannot tell which version is serving this tab. Check keys only, never MP3 bodies.
  // A running tab can finish writing its own cache during an update. When restoring
  // across visits require all candidate caches to be complete, including the new one.
  private missingFromCache(restoring: boolean): Promise<string[]> {
    return this.missingFrom(this.files, restoring);
  }

  private async missingFrom(files: readonly string[], restoring: boolean): Promise<string[]> {
    try {
      const storage = this.win?.caches;
      if (!storage) return [...files];
      const manifest = new URL(AUDIO_MANIFEST_URL, this.baseUri);
      const folder = new URL(AUDIO_FOLDER, this.baseUri).href;
      let missing = [...files];
      for (const name of await storage.keys()) {
        const cache = await storage.open(name);
        if (!(await cache.keys(manifest)).length) continue;
        const urls = new Set((await cache.keys()).map((request) => request.url));
        const absent = files.filter((file) => !urls.has(folder + file));
        if (restoring && absent.length) return absent;
        if (absent.length < missing.length) missing = absent;
      }
      return missing;
    } catch {
      return [...files];
    }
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
