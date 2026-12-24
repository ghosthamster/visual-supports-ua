import { DestroyRef, DOCUMENT, inject, Injectable, InjectionToken, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';

/**
 * Whether the app itself opens without a network:
 *
 * - `saving`: the service worker is still storing the app's files;
 * - `stored`: every file is stored;
 * - `failed`: some files are not stored and nothing moves (no network, no space): worth a retry;
 * - `unsupported`: this browser or window never stores them (no service worker, a private window).
 */
export type OfflineAppState = 'saving' | 'stored' | 'failed' | 'unsupported';

/** Tests make these shorter. */
export const OFFLINE_APP_TIMES = new InjectionToken('OFFLINE_APP_TIMES', {
  providedIn: 'root',
  factory: () => ({
    pollMs: 1000,
    /** The worker is registered at most 30 s after the start; then it has to install. */
    workerMs: 60_000,
    /** No new file for this long: say so instead of waiting for ever. Big files on a slow network. */
    stalledMs: 60_000,
    fileMs: 20_000,
  }),
});

const FILES_AT_ONCE = 4;

/** The part of Angular's `ngsw.json` that is needed here. */
interface Manifest {
  readonly assetGroups?: readonly {
    readonly name: string;
    readonly installMode: string;
    readonly urls: readonly string[];
  }[];
}

/**
 * Tells whether the service worker has stored the whole app. The worker does not say so itself: it
 * takes control of the page first and stores the files after that, one by one. So this compares
 * its own list of files (which it keeps in Cache Storage, so this works offline too) with what its
 * caches hold. The names of the caches belong to Angular's `ngsw-worker.js`; `npm run test:sw`
 * fails if they change.
 */
@Injectable({ providedIn: 'root' })
export class OfflineAppService {
  private readonly win = inject(DOCUMENT).defaultView;
  // Absent or disabled without a service worker (tests, the dev server, some browsers).
  private readonly updates = inject(SwUpdate, { optional: true });
  private readonly times = inject(OFFLINE_APP_TIMES);
  private readonly stop = new AbortController();
  private running: Promise<void> | undefined;
  private manifest: { hash: string; value: Manifest } | undefined;

  /** Undefined until the first check is done. */
  readonly state = signal<OfflineAppState | undefined>(undefined);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop.abort());
  }

  /**
   * Checks the files and, online, waits until all of them are stored. It helps the worker along:
   * a file the page asks for is stored too. Never rejects; a call while one runs joins it.
   */
  prepare(): Promise<void> {
    // The site may have got a new version while this one was being stored; its files are gone then.
    if (!this.running && this.state() === 'failed') {
      this.updates?.checkForUpdate().catch(() => undefined);
    }
    this.running ??= this.run().then((state) => {
      this.running = undefined;
      if (state) this.state.set(state);
    });
    return this.running;
  }

  private async run(): Promise<OfflineAppState | undefined> {
    const container = this.win?.navigator.serviceWorker;
    if (!this.win || !this.updates?.isEnabled || !container || !this.win.caches)
      return 'unsupported';
    // The time spent waiting, without the time a phone kept the page asleep.
    const longestTurn = this.times.fileMs + this.times.pollMs;
    let turnAt = Date.now();
    let waited = 0;
    let left = Infinity;
    while (!this.stop.signal.aborted) {
      let registered: boolean;
      let missing: string[] | undefined;
      try {
        const registration = await container.getRegistration();
        registered = !!registration;
        missing = registration?.active
          ? await this.missingFiles(new URL(registration.scope).pathname)
          : undefined;
      } catch {
        return 'unsupported';
      }
      if (missing && !missing.length) return 'stored';
      if (this.win.navigator.onLine === false) return 'failed';
      this.state.set('saving');
      const now = Date.now();
      waited += Math.min(now - turnAt, longestTurn);
      turnAt = now;
      const progress = !!missing && missing.length < left;
      if (progress) {
        left = missing!.length;
        waited = 0;
      } else if (!missing && waited >= this.times.workerMs) {
        return registered ? 'failed' : 'unsupported';
      } else if (missing && waited >= this.times.stalledMs) {
        return 'failed';
      }
      // Before the worker controls the page, a request would go past it.
      if (missing && container.controller) {
        await Promise.all(missing.slice(0, FILES_AT_ONCE).map((url) => this.ask(url)));
      }
      if (!progress) await new Promise((resolve) => setTimeout(resolve, this.times.pollMs));
    }
    return undefined;
  }

  /** The files of the newest version that are not stored; undefined before the worker has a list. */
  private async missingFiles(scope: string): Promise<string[] | undefined> {
    const { caches } = this.win!;
    const control = `ngsw:${scope}:db:control`;
    // `has` first: `open` would create an empty cache.
    if (!(await caches.has(control))) return undefined;
    const table = await caches.open(control);
    const latest = await table.match('/latest');
    if (!latest) return undefined;
    const { latest: hash } = (await latest.json()) as { latest: string };
    if (this.manifest?.hash !== hash) {
      const stored = await table.match('/manifests');
      const value = stored && ((await stored.json()) as Record<string, Manifest>)[hash];
      if (!value) return undefined;
      this.manifest = { hash, value };
    }
    const missing: string[] = [];
    for (const group of this.manifest.value.assetGroups ?? []) {
      if (group.installMode !== 'prefetch') continue;
      const name = `ngsw:${scope}:${hash}:assets:${group.name}:cache`;
      const requests = (await caches.has(name)) ? await (await caches.open(name)).keys() : [];
      const stored = new Set(requests.map(({ url }) => new URL(url).pathname));
      missing.push(...group.urls.filter((url) => !stored.has(url)));
    }
    return missing;
  }

  /** Requests one file through the worker, which stores it. */
  private async ask(url: string): Promise<void> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), this.times.fileMs);
    try {
      await (await fetch(url, { signal: abort.signal })).arrayBuffer();
    } catch {
      // Still missing: the next check says so.
    } finally {
      clearTimeout(timer);
    }
  }
}
