import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type ElementRef,
  inject,
  Injector,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MAX_BACKUP_RECORDING_BYTES } from '../../core/recording';
import {
  BackupService,
  RecordingExportError,
  megabytes,
  type KidHomeOutcome,
  type RecordingExportInfo,
  type UnreadableFiles,
} from '../../core/services/backup.service';
import { StorageHealthService } from '../../core/services/storage-health.service';
import { saveErrorMessage } from '../../core/storage-errors';
import { FeedbackSoundService } from '../../core/services/feedback-sound.service';
import { VoiceSettingsService } from '../../core/services/voice-settings.service';
import { clearAppStorage } from '../../core/app-storage';
import { VoiceDownloadService } from '../../core/services/voice-download.service';
import { ThemeService } from '../../core/theme.service';
import { KidHomeStore } from '../kid-home/kid-home-store';
import { KidSession } from '../kid-home/kid-session';
import { WelcomeState } from '../library/welcome-state';

interface PendingBackup {
  file: File;
  counts: Awaited<ReturnType<BackupService['inspectBackup']>>;
  local: Awaited<ReturnType<BackupService['localCounts']>>;
}

/** Typed confirmations ignore case and surrounding spaces. */
export function confirmed(typed: string, word: string): boolean {
  return typed.trim().toLocaleUpperCase('uk') === word;
}

/** How long a backup download link stays valid: a large file can take the browser a while to save. */
export const DOWNLOAD_URL_LIFETIME_MS = 30_000;

/** Firefox asks the person before it answers; the other browsers answer at once. */
export const PROTECT_WAIT_MS = 1000;
const PROTECT_WAITING = 'Дайте відповідь на запит браузера біля адресного рядка.';
const PROTECT_GRANTED = 'Дані захищено.';
const PROTECT_DENIED =
  'Браузер поки не дав такого дозволу. Спробуйте пізніше або додайте застосунок на головний екран.';

const KID_HOME_NOTE: Readonly<Record<KidHomeOutcome, string>> = {
  none: '',
  restored: ' Плитки дитячого екрана теж відновлено.',
  kept: ' Плитки дитячого екрана лишилися ті, що були на цьому пристрої.',
  unsaved:
    ' Плитки дитячого екрана не вдалося зберегти: після закриття застосунку їх треба буде вибрати знову.',
};

/** At most this many lost photos are named; the number says how many there are. */
const NAMED_PHOTOS = 5;

/** What the teacher must add again, because the browser lost the file. */
function unreadableNote({ photos, recordings }: UnreadableFiles): string {
  const names = photos.slice(0, NAMED_PHOTOS).map((label) => `«${label}»`);
  if (photos.length > names.length) names.push('…');
  return (
    (photos.length
      ? ` Фото, які не вдалося прочитати на цьому пристрої: ${photos.length} (${names.join(', ')}).` +
        ' У копії є лише підписи до них. Додайте ці фото знову.'
      : '') +
    (recordings
      ? ` Записи голосу, які не вдалося прочитати: ${recordings}. У копії їх немає. Запишіть їх знову.`
      : '')
  );
}

/** The counts that are not zero: a new device has nothing, a file seldom has everything. */
function countsText(counts: Readonly<Partial<Record<keyof typeof COUNTED, number>>>): string {
  return (Object.keys(COUNTED) as (keyof typeof COUNTED)[])
    .filter((key) => counts[key])
    .map((key) => `${COUNTED[key]} — ${counts[key]}`)
    .join(', ');
}

const COUNTED = {
  boards: 'дошок',
  symbols: 'символів',
  profiles: 'профілів',
  stories: 'соціальних історій',
  talkBoards: 'дошок спілкування',
  scales: 'шкал',
  passports: 'паспортів дітей',
  keyringSets: 'наборів на брелок',
  recordings: 'записів голосу',
  kidTiles: 'плиток дитячого екрана',
} as const;

function localDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

@Component({
  selector: 'app-backup-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './backup-panel.html',
  styleUrls: ['../library/controls.scss', './panel.scss'],
})
export class BackupPanel {
  private readonly service = inject(BackupService);
  private readonly storageHealth = inject(StorageHealthService);
  private readonly theme = inject(ThemeService);
  private readonly voice = inject(VoiceSettingsService);
  private readonly feedbackSound = inject(FeedbackSoundService);
  private readonly voiceDownload = inject(VoiceDownloadService);
  private readonly kidHome = inject(KidHomeStore);
  private readonly kidSession = inject(KidSession);
  private readonly welcome = inject(WelcomeState);
  protected readonly confirmed = confirmed;
  protected readonly countsText = countsText;
  protected readonly megabytes = megabytes;
  protected readonly persisted = this.storageHealth.persisted;
  protected readonly usage = this.storageHealth.usage;
  protected readonly canPersist = this.storageHealth.canPersist;
  /** What became of the last «Захистити дані» request. */
  protected readonly protectNote = signal('');
  private readonly protectStatus = viewChild.required<ElementRef<HTMLElement>>('protectStatus');
  private protecting = false;
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly limitBytes = MAX_BACKUP_RECORDING_BYTES;
  /** Set while the user is asked what to do with recordings that do not fit into the file. */
  protected readonly tooLarge = signal<(RecordingExportInfo & { reason?: string }) | undefined>(
    undefined,
  );
  protected readonly typedReplace = signal('');
  readonly resetSettings = output<void>();
  protected readonly pending = signal<PendingBackup | undefined>(undefined);
  protected readonly replacing = signal(false);
  protected readonly typed = signal('');
  protected readonly busy = signal(false);
  protected readonly status = signal('');
  /** The name of the copy just saved, for the note on where it is and what to do with it. */
  protected readonly savedFile = signal('');
  protected readonly error = signal('');

  private async run(action: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.status.set('');
    this.savedFile.set('');
    this.error.set('');
    try {
      await action();
    } catch (error) {
      this.error.set(
        saveErrorMessage(
          error,
          'Не вдалося виконати дію. Перевірте файл і вільне місце на пристрої.',
        ),
      );
    } finally {
      this.busy.set(false);
    }
  }

  protected download(choice?: HTMLDialogElement) {
    return this.run(async () => {
      const info = await this.service.recordingExportInfo();
      if (!info.fits) {
        // Never drop recordings silently: ask first.
        this.tooLarge.set(info);
        choice?.showModal();
        return;
      }
      try {
        await this.save('include', info);
      } catch (error) {
        if (!(error instanceof RecordingExportError)) throw error;
        this.tooLarge.set({ ...error.info, reason: error.message });
        choice?.showModal();
      }
    });
  }

  // `close` is a queued task: once a dialog was reopened, a late event belongs to its previous
  // session and must not wipe the new one's state.
  protected reviewClosed(dialog: HTMLDialogElement) {
    if (!dialog.open) this.pending.set(undefined);
  }

  protected voiceChoiceClosed(dialog: HTMLDialogElement) {
    if (!dialog.open) this.tooLarge.set(undefined);
  }

  protected downloadWithoutRecordings(choice: HTMLDialogElement) {
    const info = this.tooLarge();
    choice.close();
    if (!info) return;
    return this.run(() => this.save('omit', info));
  }

  constructor() {
    void this.storageHealth.refresh();
  }

  protected async protect(): Promise<void> {
    // Firefox may still be waiting for an answer: the note about it stays.
    if (this.protecting) return;
    this.protecting = true;
    this.protectNote.set('');
    const waiting = setTimeout(() => this.protectNote.set(PROTECT_WAITING), PROTECT_WAIT_MS);
    this.destroyRef.onDestroy(() => clearTimeout(waiting));
    const kept = await this.storageHealth.requestPersistence(true);
    clearTimeout(waiting);
    this.protecting = false;
    if (this.destroyRef.destroyed) return;
    this.protectNote.set(kept ? PROTECT_GRANTED : kept === false ? PROTECT_DENIED : '');
    if (!kept) return;
    // The button is gone now, and the focus with it.
    afterNextRender(
      () => {
        if (document.activeElement === document.body) this.protectStatus().nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  private async save(recordings: 'include' | 'omit', info: RecordingExportInfo) {
    let lost: UnreadableFiles = { photos: [], recordings: 0 };
    const file = await this.service.exportBackup({
      recordings,
      onUnreadable: (files) => (lost = files),
    });
    const saved = info.count - lost.recordings;
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'vizualni-pidtrymky-' + localDate() + '.json';
    try {
      link.click();
    } finally {
      // Keep the link alive even if the teacher leaves Settings before the browser finishes saving.
      setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
    }
    this.status.set(
      (recordings === 'omit'
        ? `Резервну копію збережено без записів голосу (пропущено: ${info.count}). Вони залишилися на цьому пристрої.`
        : saved
          ? `Резервну копію збережено разом із записами голосу (${saved}).`
          : info.count
            ? 'Резервну копію збережено.'
            : 'Резервну копію збережено. Записів голосу немає.') + unreadableNote(lost),
    );
    this.savedFile.set(link.download);
  }

  protected inspect(input: HTMLInputElement, dialog: HTMLDialogElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    return this.run(async () => {
      const counts = await this.service.inspectBackup(file);
      const local = await this.service.localCounts();
      this.pending.set({ file, counts, local });
      this.replacing.set(false);
      this.typedReplace.set('');
      dialog.showModal();
    });
  }

  protected restore(mode: 'merge' | 'replace', dialog: HTMLDialogElement) {
    const backup = this.pending();
    if (
      !backup ||
      (mode === 'replace' && (!this.replacing() || !confirmed(this.typedReplace(), 'ЗАМІНИТИ')))
    )
      return;
    dialog.close();
    return this.run(async () => {
      const kidHome = await this.service.importBackup(backup.file, mode);
      if (mode === 'replace') this.resetSettings.emit();
      void this.storageHealth.refresh();
      this.status.set('Дані відновлено.' + KID_HOME_NOTE[kidHome]);
    });
  }

  protected clear(dialog: HTMLDialogElement) {
    if (!confirmed(this.typed(), 'ВИДАЛИТИ')) return;
    dialog.close();
    return this.run(async () => {
      await this.service.clearAll();
      // Every key the app keeps in the browser (see app-storage.ts), then the in-memory copies.
      // The downloaded voice files stay in the browser's cache: they are public, and removing
      // them would take the offline dictionary away. Only the «downloaded» marker goes.
      clearAppStorage();
      this.theme.setTheme('auto');
      this.voice.reset();
      this.feedbackSound.reset();
      this.voiceDownload.forgetDownload();
      this.kidHome.reloadFromStorage();
      this.kidSession.end();
      this.welcome.reset();
      this.resetSettings.emit();
      void this.storageHealth.refresh();
      this.status.set('Усі локальні дані видалено.');
    });
  }
}
