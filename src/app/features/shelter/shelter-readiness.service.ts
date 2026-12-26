import { computed, DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { shownAddress } from '../../core/bundled-pictures';
import { APP_DB } from '../../core/services/app-db';
import {
  bytesMatchMimeType,
  recordingIdsOf,
  validRecordingMeta,
  validRecordingSize,
} from '../../core/recording';
import type { SymbolRecord } from '../../core/models';
import { AUDIO_FOLDER, DictionaryAudioService } from '../../core/services/dictionary-audio.service';
import { OfflineAppService } from '../../core/services/offline-app.service';
import { ShelterPackService } from '../../core/services/shelter-pack.service';
import { StorageHealthService } from '../../core/services/storage-health.service';
import { ArasaacTimeoutError } from '../../core/services/arasaac-client';
import { saveErrorMessage, storageErrorMessage } from '../../core/storage-errors';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { readVoiceFile, VOICE_DOWNLOAD_CONCURRENCY } from '../../core/services/voice-file-download';
import { shelterSlotId } from '../../core/shelter-pack';
import {
  type ShelterCheck,
  type ShelterItems,
  shelterRecordedTexts,
  shelterStatus,
  shelterStatusWithApp,
  type ShelterStatus,
  shelterSymbolIds,
  shelterVoiceTexts,
} from './shelter-readiness';

export type ShelterReadinessPhase = 'idle' | 'working' | 'done';

const PICTURE_CONCURRENCY = 4;

/**
 * Makes the shelter pack work without a network, and says whether it does. «Ready» means:
 *
 * - every picture the pack uses is stored with its image in the database (a plain Dexie check) or
 *   ships with the app, and
 * - each spoken text has a teacher recording or its dictionary clip stored in IndexedDB, and
 * - the service worker has stored the app itself ({@link OfflineAppService}).
 *
 * Nothing here throws or blocks the page: a failure only shows up as «Збережено не все», or as a
 * message about what to do (`error`). Phrases that have no voice file are not hidden either: the
 * status then says that the device's voice reads them.
 */
@Injectable({ providedIn: 'root' })
export class ShelterReadiness {
  private readonly db = inject(APP_DB);
  private readonly pack = inject(ShelterPackService);
  private readonly library = inject(SymbolLibraryService);
  private readonly dictionary = inject(DictionaryAudioService);
  private readonly storage = inject(StorageHealthService);
  private readonly app = inject(OfflineAppService);
  private readonly doc = inject(DOCUMENT);
  private readonly stop = new AbortController();
  private running: Promise<void> | undefined;
  private again: 'check' | 'prepare' | undefined;

  readonly phase = signal<ShelterReadinessPhase>('idle');
  /** The last result; undefined until the first check is done. */
  readonly status = computed(() => shelterStatusWithApp(this.packStatus(), this.app.state()));
  private readonly packStatus = signal<ShelterStatus | undefined>(undefined);
  /**
   * What to do about a storage problem the last pass met (a full disk, a closed database), or ''.
   * While it is set the status is unknown or incomplete, never «ready».
   */
  readonly error = signal('');

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop.abort());
  }

  /**
   * Stores whatever is missing (when the device is online) and then reports. A call while one is
   * running is queued once, so a burst of triggers (creation, opening the hub, coming online) ends
   * in a single extra pass.
   */
  prepare(): Promise<void> {
    return this.enqueue(this.online() ? 'prepare' : 'check');
  }

  /** Checks stored assets without downloading pictures or clips. */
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
    return this.doc.defaultView?.navigator?.onLine !== false;
  }

  private async run(mode: 'check' | 'prepare'): Promise<void> {
    this.phase.set('working');
    // Not awaited: storing the app can take long, and the pack must not wait for it.
    void this.app.prepare();
    // The old result describes the old state of the pack: never show it while a new one is made.
    this.packStatus.set(undefined);
    this.error.set('');
    try {
      const items = await this.items();
      if (mode === 'prepare') {
        // Ask the browser to keep the data: a teacher's copies must outlive a low-storage purge.
        void this.storage.requestPersistence().catch(() => undefined);
        this.error.set(await this.storePictures(items));
      }
      const check = await this.inspect(items, mode === 'prepare');
      this.packStatus.set(shelterStatus(check));
    } catch (error) {
      // Unknown, not «ready»: a failed check must never leave an earlier «ready» on the screen.
      this.packStatus.set(undefined);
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

  /** Stored pictures that have no image yet. A picture deleted since is not «missing». */
  private async picturesWithoutImage(items: ShelterItems): Promise<SymbolRecord[]> {
    const ids = shelterSymbolIds(items);
    if (!ids.length) return [];
    const records = await this.db.symbols.bulkGet(ids);
    return records.flatMap((record) => (record && !record.imageBlob ? [record] : []));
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
        const { error } = await this.library.storeImage(queue[next++].id);
        if (error) message ||= storageErrorMessage(error) ?? '';
        // The other pictures would only wait as long again.
        if (error instanceof ArasaacTimeoutError) next = queue.length;
      }
    };
    await Promise.all(Array.from({ length: Math.min(PICTURE_CONCURRENCY, queue.length) }, worker));
    return message;
  }

  private async inspect(items: ShelterItems, download: boolean): Promise<ShelterCheck> {
    const missingPictures = (await this.picturesWithoutImage(items)).filter(
      // With a full disk nothing is «ready», though the app's own copies would show. Nor with a
      // chosen skin or hair: the usual picture comes only once the network has failed, not while
      // it hangs.
      ({ imageUrl = '' }) => this.error() || shownAddress(imageUrl) === imageUrl,
    ).length;
    const recordingIds = recordingIdsOf([
      ...(items.talk?.cells ?? []),
      ...(items.scale?.levels ?? []),
      ...items.stories.flatMap((story) => story.pages),
    ]);
    const recordings = await this.db.recordings.bulkGet(recordingIds);
    const recorded = shelterRecordedTexts(
      items,
      new Set(
        recordings.flatMap((record) =>
          record?.blob && validRecordingSize(record.blob.size) && validRecordingMeta(record)
            ? [record.id]
            : [],
        ),
      ),
    );
    const texts = shelterVoiceTexts(items).filter((text) => !recorded.has(text));
    if (!texts.length) return { missingPictures, missingVoices: 0, unvoiced: 0 };

    await this.dictionary.load();
    if (!this.dictionary.ready) {
      return { missingPictures, missingVoices: texts.length, unvoiced: 0 };
    }

    const files = new Set<string>();
    let unvoiced = 0;
    for (const text of texts) {
      const file = this.dictionary.fileFor(text);
      if (file) files.add(file);
      else unvoiced++;
    }
    let missing = await this.missingClips([...files]);
    if (download && missing.length) {
      await this.storeClips(missing);
      missing = await this.missingClips(missing);
    }
    return { missingPictures, missingVoices: missing.length, unvoiced };
  }

  private async missingClips(files: string[]): Promise<string[]> {
    const clips = await this.db.voiceClips.bulkGet(files);
    return files.filter((_, index) => !clips[index]?.blob?.size);
  }

  private async storeClips(files: string[]): Promise<void> {
    const signal = this.stop.signal;
    let next = 0;
    const worker = async () => {
      while (!signal.aborted && next < files.length) {
        const file = files[next++];
        const url = new URL(AUDIO_FOLDER + file, this.doc.baseURI);
        const blob = await readVoiceFile(url, signal, async (response) => {
          const data = await response.blob();
          const head = new Uint8Array(await data.slice(0, 3).arrayBuffer());
          return bytesMatchMimeType('audio/mpeg', head) ? data : undefined;
        });
        if (!blob || signal.aborted) continue;
        try {
          await this.db.transaction('rw', this.db.settings, this.db.voiceClips, async () => {
            // A delete-all in another tab can finish while the download is in flight.
            if (await this.pack.read()) await this.db.voiceClips.put({ file, blob });
          });
        } catch (error) {
          this.error.set(
            saveErrorMessage(error, 'Не вдалося зберегти голосові файли. Спробуйте ще раз.'),
          );
          return;
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(VOICE_DOWNLOAD_CONCURRENCY, files.length) }, worker),
    );
  }
}
