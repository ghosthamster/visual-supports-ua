import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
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
  type KidSetsOutcome,
  type MergeOutcome,
  type RecordingExportInfo,
  type UnreadableFiles,
} from '../../core/services/backup.service';
import {
  BackupReminder,
  copyDate,
  type LastCopy,
  REMINDER_TABLES,
} from '../../core/services/backup-reminder';
import type { MergeChoice, MergeKindKey } from '../../core/services/backup-merge';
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

/** The same about the children who have tiles of their own. */
function kidSetsNote({ taken, kept, saved }: KidSetsOutcome): string {
  if (!saved) {
    return ' Окремі плитки дітей не вдалося зберегти: після закриття застосунку їх треба буде вибрати знову.';
  }
  return (
    (taken ? ` Відновлено окремі плитки для дітей: ${taken}.` : '') +
    (kept ? ` Залишено ваші окремі плитки для дітей: ${kept}.` : '')
  );
}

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
  worksheets: 'збережених завдань',
  recordings: 'записів голосу',
  kidTiles: 'плиток дитячого екрана',
  kidSets: 'дітей з окремими плитками',
} as const;

/** What the list of differing items calls each kind. */
const KIND_NAME: Readonly<Record<MergeKindKey, string>> = {
  boards: 'дошка',
  stories: 'історія',
  talkBoards: 'дошка спілкування',
  scales: 'шкала',
  passports: 'паспорт',
  keyringSets: 'набір на брелок',
  worksheets: 'завдання',
};

/** At most this many replaced items are named; the number says how many there are. */
const NAMED_REPLACED = 5;

/** What a merge did, so that no version gives way without a word. */
export function mergedNote({ added, replaced, kept, copies }: MergeOutcome): string {
  const names = replaced.slice(0, NAMED_REPLACED).map((title) => `«${title}»`);
  if (replaced.length > names.length) names.push('…');
  return [
    `Дані об’єднано. Додано нових: ${added}.`,
    ...(replaced.length
      ? [`Замінено новішими з копії: ${replaced.length} (${names.join(', ')}).`]
      : []),
    ...(copies ? [`Додано поруч із вашими, з позначкою «(з файлу)»: ${copies}.`] : []),
    ...(kept ? [`Залишено ваших, що відрізнялися: ${kept}.`] : []),
  ].join(' ');
}

/** `2026-12-24-1435`: two copies of one day, or of two devices, have different names. */
export function fileStamp(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
  return `${date}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

/** Asks the browser to confirm closing the tab. */
function warnOnUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = true;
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
  private readonly reminder = inject(BackupReminder);
  private readonly lastCopy = signal(this.reminder.lastCopy());
  /** Read at once, not later: a line that comes in above would push the section away from its link. */
  protected readonly lastCopyText = computed(() => {
    const copy = this.lastCopy();
    // Not «ще не зберігали»: a copy made before the app kept the date is not known here.
    if (!copy) return 'Остання копія: дата з’явиться тут, коли ви збережете копію.';
    // The date is of the restore, not of the file.
    if (copy.restored) return `${copyDate(copy)} дані на цьому пристрої відновлено з копії.`;
    const voices = copy.withoutRecordings ? ' (без записів голосу)' : '';
    return `Остання копія: ${copyDate(copy)}${voices}`;
  });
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
  /** What a merge does with the items that differ. */
  protected readonly choice = signal<MergeChoice>('newer');
  protected readonly kindName = KIND_NAME;
  /** How many versions of this device «Залишити новіші» replaces. */
  protected readonly olderHere = computed(
    () => this.pending()?.counts.merge.differing.filter(({ newer }) => newer === 'file').length,
  );
  /** While a file is being restored or merged; the dialog stays open and busy until the end. */
  protected readonly restoring = signal(false);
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
  protected reviewClosed(dialog: HTMLDialogElement, opener: HTMLButtonElement) {
    if (dialog.open) return;
    // A second Escape closes a dialog whatever the page says.
    if (this.restoring()) dialog.showModal();
    else {
      this.pending.set(undefined);
      // The button was disabled while the file was read, so the browser cannot return to it.
      if (document.activeElement === document.body) opener.focus();
    }
  }

  protected cancelReview(event: Event) {
    if (this.restoring()) event.preventDefault();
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
    // An edit made while the file is being written may not be in it.
    const at = Date.now();
    const file = await this.service.exportBackup({
      recordings,
      onUnreadable: (files) => (lost = files),
    });
    const saved = info.count - lost.recordings;
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'vizualni-pidtrymky-' + fileStamp() + '.json';
    try {
      link.click();
    } finally {
      // Keep the link alive even if the teacher leaves Settings before the browser finishes saving.
      setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
    }
    // Without the recordings it is a copy too: the teacher chose so, and a reminder would not help.
    this.rememberCopy({ at, withoutRecordings: recordings === 'omit' });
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

  private rememberCopy(copy: LastCopy): void {
    this.reminder.remember(copy);
    this.lastCopy.set(this.reminder.lastCopy());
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
      this.choice.set('newer');
      this.typedReplace.set('');
      dialog.showModal();
    });
  }

  protected async restore(mode: 'merge' | 'replace', dialog: HTMLDialogElement) {
    const backup = this.pending();
    if (
      !backup ||
      this.busy() ||
      (mode === 'replace' && (!this.replacing() || !confirmed(this.typedReplace(), 'ЗАМІНИТИ')))
    )
      return;
    this.restoring.set(true);
    // On the window, not on this component: the work goes on when the teacher leaves the page.
    window.addEventListener('beforeunload', warnOnUnload);
    let done = '';
    const at = Date.now();
    await this.run(async () => {
      const { kidHome, kidSets, merged } = await this.service.importBackup(
        backup.file,
        mode,
        this.choice(),
      );
      // Now the file holds all this device has, unless a merge added it to items that were here.
      if (mode === 'replace' || REMINDER_TABLES.every((kind) => !backup.local[kind])) {
        this.rememberCopy({ at, restored: true });
      }
      if (this.destroyRef.destroyed) return;
      if (mode === 'replace') this.resetSettings.emit();
      void this.storageHealth.refresh();
      done =
        (merged ? mergedNote(merged) : 'Дані відновлено.') +
        KID_HOME_NOTE[kidHome] +
        (kidSets ? kidSetsNote(kidSets) : '');
    });
    window.removeEventListener('beforeunload', warnOnUnload);
    this.restoring.set(false);
    if (this.destroyRef.destroyed) return;
    const failed = this.error();
    this.error.set('');
    // Once the buttons of the page work again, so that the focus can return to one of them. The
    // message comes last: a screen reader does not hear what appears behind an open dialog.
    afterNextRender(
      () => {
        dialog.close();
        this.status.set(done);
        this.error.set(failed);
      },
      { injector: this.injector },
    );
  }

  protected async clear(dialog: HTMLDialogElement, opener?: HTMLButtonElement) {
    if (!confirmed(this.typed(), 'ВИДАЛИТИ')) return;
    dialog.close();
    await this.run(async () => {
      await this.service.clearAll();
      // Every key the app keeps in the browser (see app-storage.ts), then the in-memory copies.
      // The downloaded voice files stay in the browser's cache: they are public, and removing
      // them would take the offline dictionary away. Only the «downloaded» marker goes.
      clearAppStorage();
      this.theme.setTheme('auto');
      this.voice.reset();
      this.feedbackSound.reset();
      this.voiceDownload.forgetDownload();
      this.kidHome.reset();
      this.kidSession.end();
      this.welcome.reset();
      this.reminder.reset();
      this.lastCopy.set(undefined);
      this.resetSettings.emit();
      void this.storageHealth.refresh();
      this.status.set('Усі локальні дані видалено.');
    });
    // The button was disabled meanwhile, and lost the focus the dialog had returned to it.
    if (this.destroyRef.destroyed) return;
    afterNextRender(
      () => {
        if (document.activeElement === document.body) opener?.focus();
      },
      { injector: this.injector },
    );
  }
}
