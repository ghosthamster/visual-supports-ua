import { DestroyRef, DOCUMENT, inject, Injectable } from '@angular/core';
import { APP_LOCAL_STORAGE_KEYS } from '../app-storage';
import { storageErrorKind } from '../storage-errors';
import { APP_DB } from './app-db';
import { ArasaacAnswerError, ArasaacTimeoutError, PictureGoneError } from './arasaac-client';
import { SymbolLibraryService } from './symbol-library.service';

const PICTURES_GONE_KEY = APP_LOCAL_STORAGE_KEYS.picturesGone;
const DAY_MS = 24 * 60 * 60 * 1000;
/** An address that answered «no such picture» is asked again only after this long. */
const GONE_FOR_MS = 30 * DAY_MS;
/** The same after another useless answer, which may be a passing trouble at ARASAAC. */
const REFUSED_FOR_MS = DAY_MS;
const CONCURRENCY = 2;
/** So many failures in a row mean the network, not the pictures. */
const MAX_FAILURES_IN_A_ROW = 3;
/** So many useless answers in a row mean that ARASAAC is out of order: do not ask for them all. */
const MAX_REFUSALS_IN_A_ROW = 10;
/** Lets a creation or a restore that stores many records finish first. */
export const BACKFILL_SETTLE_MS = 500;

/**
 * Stores the images of pictograms that have only their web address. Sets made from the ready
 * ones, a copy made offline and a restored backup all start that way, and without the image they
 * are blank offline.
 *
 * It works in the background and never throws. It looks for such records when it starts, when a
 * new one is stored, whoever stored it, and when the device comes online. What fails waits for
 * the next of these moments; there is no retry timer.
 */
@Injectable({ providedIn: 'root' })
export class PictureBackfill {
  private readonly db = inject(APP_DB);
  private readonly library = inject(SymbolLibraryService);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private started = false;
  /** This browser cannot store more images (full, or a private window): stop for this visit. */
  private stopped = false;
  private running: Promise<void> | undefined;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  start(): void {
    if (this.started) return;
    this.started = true;
    const schedule = () => this.schedule();
    try {
      this.db.symbols.hook('creating', (_key, symbol) => {
        if (symbol.imageUrl && !symbol.imageBlob) schedule();
      });
    } catch {
      // A database that cannot take hooks is only looked through now and when online.
    }
    const win = this.document.defaultView;
    win?.addEventListener('online', schedule);
    this.destroyRef.onDestroy(() => {
      win?.removeEventListener('online', schedule);
      clearTimeout(this.timer);
      this.stopped = true;
    });
    void this.run();
  }

  /** One pass over the records without an image. A call during a pass adds one more after it. */
  run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        await this.pass().catch(() => undefined);
      } while (this.again && !this.stopped);
      this.running = undefined;
    })();
    return this.running;
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), BACKFILL_SETTLE_MS);
  }

  private async pass(): Promise<void> {
    const navigator = this.document.defaultView?.navigator as
      (Navigator & { connection?: { saveData?: boolean } }) | undefined;
    // The teacher asked the device to save mobile data: pictures then load only when shown.
    if (this.stopped || navigator?.onLine === false || navigator?.connection?.saveData) return;
    const gone = readGone();
    const queue: { id: string; url: string }[] = [];
    // Waits for a creation or restore that is still being written.
    await this.db.symbols
      .where('source')
      .equals('arasaac')
      .each((record) => {
        if (!record.imageBlob && record.imageUrl && !gone.has(record.imageUrl)) {
          queue.push({ id: record.id, url: record.imageUrl });
        }
      });

    let failures = 0;
    let refusals = 0;
    const skip = (url: string, ms: number) => writeGone(gone.set(url, Date.now() + ms));
    const worker = async () => {
      while (queue.length && !this.stopped) {
        const { id, url } = queue.shift()!;
        const { stored, error } = await this.library.storeImage(id);
        if (stored) failures = refusals = 0;
        if (!error) continue;
        if (storageErrorKind(error)) this.stopped = true;
        else if (error instanceof PictureGoneError) skip(url, GONE_FOR_MS);
        else if (error instanceof ArasaacAnswerError) {
          skip(url, REFUSED_FOR_MS);
          if (++refusals >= MAX_REFUSALS_IN_A_ROW) queue.length = 0;
        } else if (error instanceof ArasaacTimeoutError || ++failures >= MAX_FAILURES_IN_A_ROW) {
          queue.length = 0;
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  }
}

/** Addresses not to ask for, each with the time until which that holds. */
function readGone(): Map<string, number> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(PICTURES_GONE_KEY) ?? '{}');
    const now = Date.now();
    return new Map(
      Object.entries(stored ?? {}).filter(
        (entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > now,
      ),
    );
  } catch {
    return new Map();
  }
}

function writeGone(gone: ReadonlyMap<string, number>): void {
  try {
    localStorage.setItem(PICTURES_GONE_KEY, JSON.stringify(Object.fromEntries(gone)));
  } catch {
    // Without storage the address is simply asked again on the next visit.
  }
}
