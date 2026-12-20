import { DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { APP_DB } from '../../core/services/app-db';
import { ShelterPackService } from '../../core/services/shelter-pack.service';
import { StorageHealthService } from '../../core/services/storage-health.service';
import { saveErrorMessage, storageErrorMessage } from '../../core/storage-errors';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { VoiceDownloadService } from '../../core/services/voice-download.service';
import { shelterSlotId } from '../../core/shelter-pack';
import {
  type ShelterCheck,
  type ShelterItems,
  shelterRecordedTexts,
  shelterStatus,
  type ShelterStatus,
  shelterSymbolIds,
  shelterVoiceTexts,
} from './shelter-readiness';

export type ShelterReadinessPhase = 'idle' | 'working' | 'done';

const PICTURE_CONCURRENCY = 4;

/**
 * Makes the shelter pack work without a network, and says whether it does. «Ready» means:
 *
 * - every picture the pack uses is stored with its image in the database (a plain Dexie check), and
 * - every voice file the pack's texts have is in the service worker's cache. Only these few files
 *   are fetched, through `VoiceDownloadService`, never the whole dictionary.
 *
 * Nothing here throws or blocks the page: a failure only shows up as «Не все збережено», or as a
 * message about what to do (`error`). Phrases that have no voice file are not hidden either: the
 * status then says that the device's voice reads them.
 */
@Injectable({ providedIn: 'root' })
export class ShelterReadiness {
  private readonly db = inject(APP_DB);
  private readonly pack = inject(ShelterPackService);
  private readonly library = inject(SymbolLibraryService);
  private readonly voice = inject(VoiceDownloadService);
  private readonly storage = inject(StorageHealthService);
  private readonly win = inject(DOCUMENT).defaultView;
  private running: Promise<void> | undefined;
  private again: 'check' | 'prepare' | undefined;

  readonly phase = signal<ShelterReadinessPhase>('idle');
  /** The last result; undefined until the first check is done. */
  readonly status = signal<ShelterStatus | undefined>(undefined);
  /**
   * What to do about a storage problem the last pass met (a full disk, a closed database), or ''.
   * While it is set the status is unknown or incomplete, never «ready».
   */
  readonly error = signal('');

  /**
   * Stores whatever is missing (when the device is online) and then reports. A call while one is
   * running is queued once, so a burst of triggers (creation, opening the hub, coming online) ends
   * in a single extra pass.
   */
  prepare(): Promise<void> {
    return this.enqueue(this.online() ? 'prepare' : 'check');
  }

  /** Only looks; never uses the network. */
  check(): Promise<void> {
    return this.enqueue('check');
  }

  private enqueue(mode: 'check' | 'prepare'): Promise<void> {
    if (this.running) {
      this.again = this.again === 'prepare' || mode === 'prepare' ? 'prepare' : 'check';
      return this.running;
    }
    const run = this.run(mode).finally(() => {
      if (this.running === run) this.running = undefined;
    });
    this.running = run;
    return run.then(async () => {
      const next = this.again;
      this.again = undefined;
      if (next) await this.enqueue(next);
    });
  }

  private online(): boolean {
    return this.win?.navigator?.onLine !== false;
  }

  private async run(mode: 'check' | 'prepare'): Promise<void> {
    this.phase.set('working');
    // The old result describes the old state of the pack: never show it while a new one is made.
    this.status.set(undefined);
    this.error.set('');
    try {
      const items = await this.items();
      if (mode === 'prepare') {
        // Ask the browser to keep the data: a teacher's copies must outlive a low-storage purge.
        void this.storage.requestPersistence().catch(() => undefined);
        this.error.set(await this.storePictures(items));
      }
      const check = await this.inspect(items, mode === 'prepare');
      this.status.set(shelterStatus(check));
    } catch (error) {
      // Unknown, not «ready»: a failed check must never leave an earlier «ready» on the screen.
      this.status.set(undefined);
      this.error.set(
        saveErrorMessage(error, 'Не вдалося перевірити, чи все збережено. Спробуйте ще раз.'),
      );
    } finally {
      this.phase.set('done');
    }
  }

  /** The stored items the pack points at. */
  private async items(): Promise<ShelterItems> {
    const pack = await this.pack.read();
    const get = <T>(
      slot: Parameters<typeof shelterSlotId>[1],
      read: (id: string) => Promise<T | undefined>,
    ) => {
      const id = shelterSlotId(pack, slot);
      return id ? read(id) : Promise.resolve(undefined);
    };
    const [board, talk, scale, story0, story1] = await Promise.all([
      get('board', (id) => this.db.boards.get(id)),
      get('talk', (id) => this.db.talkBoards.get(id)),
      get('scale', (id) => this.db.scales.get(id)),
      get('story0', (id) => this.db.stories.get(id)),
      get('story1', (id) => this.db.stories.get(id)),
    ]);
    return {
      ...(board ? { board } : {}),
      ...(talk ? { talk } : {}),
      ...(scale ? { scale } : {}),
      stories: [story0, story1].flatMap((story) => (story ? [story] : [])),
    };
  }

  /** Ids of stored pictures that have no image yet. A picture deleted since is not «missing». */
  private async picturesWithoutImage(items: ShelterItems): Promise<string[]> {
    const ids = shelterSymbolIds(items);
    if (!ids.length) return [];
    const records = await this.db.symbols.bulkGet(ids);
    return records.flatMap((record) => (record && !record.imageBlob ? [record.id] : []));
  }

  /**
   * Stores the images. A picture that cannot be fetched is only counted as missing by the check
   * that follows, but a full disk is a different problem with a different remedy, so it is
   * returned as its message (or '' when there was none).
   */
  private async storePictures(items: ShelterItems): Promise<string> {
    const queue = await this.picturesWithoutImage(items);
    let next = 0;
    let message = '';
    const worker = async () => {
      while (next < queue.length) {
        const { error } = await this.library.storeImage(queue[next++]);
        if (error) message ||= storageErrorMessage(error) ?? '';
      }
    };
    await Promise.all(Array.from({ length: Math.min(PICTURE_CONCURRENCY, queue.length) }, worker));
    return message;
  }

  private async inspect(items: ShelterItems, download: boolean): Promise<ShelterCheck> {
    const missingPictures = (await this.picturesWithoutImage(items)).length;
    const texts = shelterVoiceTexts(items);
    if (!texts.length) return { missingPictures, voice: undefined };
    const controlled = this.voice.controlled();
    if (!controlled) {
      return {
        missingPictures,
        voice: {
          controlled: false,
          manifestRead: false,
          missingFiles: 0,
          texts: texts.length,
          unvoiced: 0,
        },
      };
    }
    const wanted = await this.voice.filesForTexts(texts);
    if (!wanted) {
      return {
        missingPictures,
        voice: {
          controlled: true,
          manifestRead: false,
          missingFiles: 0,
          texts: texts.length,
          unvoiced: 0,
        },
      };
    }
    const state = download
      ? await this.voice.fetchFiles(wanted.files)
      : await this.voice.missingOf(wanted.files);
    // A teacher's recording speaks its text instead of a file, so only the rest is «unvoiced».
    const recorded = shelterRecordedTexts(items);
    return {
      missingPictures,
      voice: {
        controlled: state.checked,
        manifestRead: true,
        missingFiles: state.missing.length,
        texts: texts.length,
        unvoiced: wanted.unvoiced.filter((text) => !recorded.has(text)).length,
      },
    };
  }
}
