import { effect, inject, Injectable, InjectionToken, Injector, signal } from '@angular/core';
import { KidSession } from '../../features/kid-home/kid-session';
import { APP_DB } from './app-db';

/** `navigator.storage`, or undefined where the browser has none (an old or locked-down browser). */
export const STORAGE_MANAGER = new InjectionToken<StorageManager | undefined>('STORAGE_MANAGER', {
  providedIn: 'root',
  factory: () => globalThis.navigator?.storage,
});

/**
 * The browser may delete a site's data when the device runs low on space, and Safari does it after
 * seven days without a visit unless the app is installed. The database is the only copy of the
 * teachers' boards, photos and recordings, so the app asks the browser to keep it
 * (`navigator.storage.persist()`) as soon as there is something worth keeping, and shows the
 * answer and the space used in the settings. Firefox puts the question to the person, so the app never
 * asks by itself during a child session, but as soon as an adult has ended it. Nothing here ever
 * throws.
 */
@Injectable({ providedIn: 'root' })
export class StorageHealthService {
  private readonly db = inject(APP_DB);
  private readonly manager = inject(STORAGE_MANAGER);
  private readonly kidSession = inject(KidSession);
  private readonly injector = inject(Injector);
  private asked = false;
  private watching = false;
  private pendingRequest: Promise<boolean | undefined> | undefined;

  /** True when the browser promised not to clear the data; undefined while unknown or unsupported. */
  readonly persisted = signal<boolean | undefined>(undefined);
  /** Bytes the app uses in this browser, and the most it may use; undefined when unknown. */
  readonly usage = signal<{ used: number; quota: number } | undefined>(undefined);
  /** False where the browser cannot be asked to keep the data. */
  readonly canPersist = typeof this.manager?.persist === 'function';

  /**
   * Called once at start-up (not awaited). Asks the browser to keep the data when the teacher
   * already has some, and asks again after the first thing is saved on a fresh device.
   */
  start(): void {
    this.watchSaves();
    this.askWhenPossible();
    let child = this.kidSession.active();
    effect(
      () => {
        const ended = child && !this.kidSession.active();
        child = this.kidSession.active();
        // An installed app can open in a child session every time: its end is the moment to ask.
        if (ended && !this.asked) this.askWhenPossible();
      },
      { injector: this.injector },
    );
  }

  private askWhenPossible(): void {
    void this.hasContent().then(
      async (any) => {
        if (any && this.canPersist && !this.kidSession.active()) await this.requestPersistence();
        else await this.refresh();
      },
      () => undefined,
    );
  }

  /**
   * Asks the browser to keep the data, once per visit unless `again` is set. In Firefox the answer
   * comes only when the person gives it, or never.
   */
  async requestPersistence(again = false): Promise<boolean | undefined> {
    if (!this.canPersist) return this.persisted();
    if (this.pendingRequest) return this.pendingRequest;
    if (this.asked && !again) return this.persisted();
    this.asked = true;
    const request = (async () => {
      try {
        const already = await this.manager?.persisted?.();
        const granted = already || (await this.manager!.persist());
        this.persisted.set(granted);
      } catch {
        // Some browsers refuse (an insecure context, a private window): the data stays as it was.
      }
      await this.readUsage();
      return this.persisted();
    })();
    this.pendingRequest = request;
    try {
      return await request;
    } finally {
      if (this.pendingRequest === request) this.pendingRequest = undefined;
    }
  }

  /** Reads whether the data is kept and how much space it uses. */
  async refresh(): Promise<void> {
    try {
      const persisted = await this.manager?.persisted?.();
      if (persisted !== undefined) this.persisted.set(persisted);
    } catch {
      // Unknown stays unknown.
    }
    await this.readUsage();
  }

  private async readUsage(): Promise<void> {
    try {
      const { usage, quota } = (await this.manager?.estimate?.()) ?? {};
      this.usage.set(
        typeof usage === 'number' && typeof quota === 'number' && quota > 0
          ? { used: usage, quota }
          : undefined,
      );
    } catch {
      this.usage.set(undefined);
    }
  }

  /** The first record a teacher saves on this device is the moment to ask. */
  private watchSaves(): void {
    if (this.watching || !this.canPersist) return;
    this.watching = true;
    const { boards, stories, talkBoards, scales, passports, keyringSets, childProfiles } = this.db;
    const { symbols, recordings, worksheets } = this.db;
    const ask = () => {
      if (this.asked || this.kidSession.active()) return;
      // After the write has been queued: the hook itself must not do anything slow.
      queueMicrotask(() => void this.requestPersistence());
    };
    try {
      for (const table of [
        boards,
        stories,
        talkBoards,
        scales,
        passports,
        keyringSets,
        worksheets,
        childProfiles,
        recordings,
      ]) {
        table.hook('creating', () => ask());
      }
      // Pictograms are cached here too; only the teacher's own photos count as saved content.
      symbols.hook('creating', (_key, symbol) => {
        if (symbol.source === 'photo') ask();
      });
    } catch {
      // A database that cannot take hooks (it is already closed) is simply not watched.
    }
  }

  private async hasContent(): Promise<boolean> {
    const { boards, stories, talkBoards, scales, passports, keyringSets } = this.db;
    const { childProfiles, recordings, symbols, worksheets } = this.db;
    const counts = await Promise.all([
      boards.count(),
      stories.count(),
      talkBoards.count(),
      scales.count(),
      passports.count(),
      keyringSets.count(),
      worksheets.count(),
      childProfiles.count(),
      recordings.count(),
      symbols.where('source').equals('photo').count(),
    ]);
    return counts.some((count) => count > 0);
  }
}
