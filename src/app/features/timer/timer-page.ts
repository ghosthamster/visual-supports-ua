import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { backCloses } from '../../core/back-closes';
import { ShowBoard } from '../boards/show-board/show-board';
import { ShowSoundService } from '../boards/show-sound.service';
import { VocabularyService } from '../../core/services/vocabulary.service';
import { KidSession } from '../kid-home/kid-session';
import { CountRun } from './count-run';
import { loadCountRun, saveCountRun, type CountRunState } from './count-session';
import { CountStrip } from './count-strip';
import { DaysUntil } from './days-until';
import { PrintHint } from '../boards/print-hint/print-hint';
import {
  clampSeconds,
  buildThenOptions,
  loadTimerSettings,
  MAX_SECONDS,
  MIN_SECONDS,
  PIECE_COUNTS,
  PRESET_MINUTES,
  pictogramThumbUrl,
  pictogramUrl,
  saveTimerSettings,
  searchThenOptions,
  TIMER_COLORS,
  type ThenOption,
  type PieceCount,
  type TimerColor,
  type TimerMode,
  type TimerSettings,
} from './timer-settings';
import { spokenDuration } from './timer-clock';
import { TimerRun } from './timer-run';
import { clearTimerRun, loadTimerRun, saveTimerRun, type TimerRunState } from './timer-session';

const SECOND_STEP = 5;

function parseDurationParam(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? clampSeconds(parsed) : null;
}

/** «Таймер»: teacher setup, then the full-screen visual timer or the countdown without a clock. */
@Component({
  selector: 'app-timer-page',
  imports: [CountRun, CountStrip, DaysUntil, PrintHint, ShowBoard, TimerRun],
  providers: [ShowSoundService],
  templateUrl: './timer-page.html',
  styleUrl: './timer-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TimerPage {
  private readonly sound = inject(ShowSoundService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly kidSession = inject(KidSession);

  private readonly window = inject(DOCUMENT).defaultView;

  protected readonly presets = PRESET_MINUTES;
  protected readonly pieceCounts = PIECE_COUNTS;
  protected readonly colors = TIMER_COLORS;
  protected readonly settings = signal<TimerSettings>(loadTimerSettings());
  private readonly fromKidParam = signal(this.route?.snapshot.queryParamMap.get('from') === 'kid');
  protected readonly fromKid = computed(() => this.kidSession.active() && this.fromKidParam());
  private readonly kidDurationSec = signal<number | null>(
    parseDurationParam(this.route?.snapshot.queryParamMap.get('duration')),
  );
  protected readonly runSettings = computed<TimerSettings>(() => {
    const base = this.settings();
    if (!this.fromKid()) return base;
    // A child opens a tile alone, and only an adult can move the countdown on.
    return { ...base, mode: 'clock', durationSec: this.kidDurationSec() ?? base.durationSec };
  });
  /** The sheet «Скільки днів до…». It is no timer to start, so it is not one of the stored modes. */
  protected readonly showDays = signal(false);
  protected readonly days = computed(() => this.showDays() && !this.fromKid());
  protected readonly counting = computed(() => this.runSettings().mode === 'count' && !this.days());
  protected readonly running = signal(false);
  protected readonly query = signal('');
  /** The timer that was on screen before a reload. */
  protected readonly resume = signal<TimerRunState | null>(null);
  protected readonly resumeCount = signal<CountRunState | null>(null);
  /** Who started the timer on screen: the teacher, or a child tile of one length. */
  private owner = '';
  private readonly startButton = viewChild<ElementRef<HTMLButtonElement>>('startButton');

  constructor() {
    backCloses(
      () => this.running() && !this.kidSession.active(),
      () => this.stop(),
    );
    // The setup is drawn anew after a run: go back to the button that started it.
    let wasRunning = false;
    afterRenderEffect(() => {
      if (wasRunning && !this.running()) this.startButton()?.nativeElement.focus();
      wasRunning = this.running();
    });
    // Opening the page from inside the app always starts afresh; only a reload (or a tab the
    // browser had put away) brings the timer back.
    const reloaded = !!this.router && !this.router.lastSuccessfulNavigation();
    if (!reloaded) clearTimerRun();
    // Leaving for another page ends the timer. A reload does not destroy the component.
    inject(DestroyRef).onDestroy(clearTimerRun);
    this.route?.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const fromKidParam = params.get('from') === 'kid';
      this.fromKidParam.set(fromKidParam);
      this.kidDurationSec.set(parseDurationParam(params.get('duration')));
      if (this.running()) return;
      const count = reloaded && !this.fromKid() ? loadCountRun() : null;
      if (count) {
        this.launchCount(count);
        return;
      }
      const saved = reloaded ? loadTimerRun(this.currentOwner()) : null;
      if (saved || this.fromKid()) this.launch(false, saved);
    });
  }

  protected readonly minutes = computed(() => Math.floor(this.settings().durationSec / 60));
  protected readonly seconds = computed(() => this.settings().durationSec % 60);
  protected readonly durationText = computed(() => spokenDuration(this.settings().durationSec));
  protected readonly searching = computed(() => this.query().trim().length > 0);
  private readonly dictionary = inject(VocabularyService);
  protected readonly dictionaryFailed = this.dictionary.loadFailed;
  private readonly searchable = computed(() => {
    const entries = this.dictionary.entries();
    return entries ? buildThenOptions(entries) : null;
  });
  /** Searching needs the lazy dictionary (aliases); the popular list does not. */
  protected readonly loadingOptions = computed(
    () => this.searching() && this.searchable() === null,
  );
  protected readonly options = computed(() => {
    if (!this.searching()) return searchThenOptions('', []);
    const searchable = this.searchable();
    return searchable ? searchThenOptions(this.query(), searchable) : [];
  });

  protected onSearch(value: string): void {
    this.query.set(value);
    if (this.searching()) void this.dictionary.load().catch(() => undefined);
  }

  protected readonly canAddMinute = computed(() => this.settings().durationSec + 60 <= MAX_SECONDS);
  protected readonly canRemoveMinute = computed(
    () => this.settings().durationSec - 60 >= MIN_SECONDS,
  );
  protected readonly canAddSeconds = computed(
    () => this.settings().durationSec + SECOND_STEP <= MAX_SECONDS,
  );
  protected readonly canRemoveSeconds = computed(
    () => this.settings().durationSec - SECOND_STEP >= MIN_SECONDS,
  );

  protected thumb(id: number): string {
    return pictogramThumbUrl(id);
  }

  protected fullImage(id: number): string {
    return pictogramUrl(id);
  }

  protected setMode(mode: TimerMode): void {
    this.showDays.set(false);
    this.patch({ mode });
  }

  protected setPieces(pieces: PieceCount): void {
    this.patch({ pieces });
  }

  protected print(): void {
    this.window?.print();
  }

  protected setPreset(minutes: number): void {
    this.patch({ durationSec: minutes * 60 });
  }

  protected isPreset(minutes: number): boolean {
    return this.settings().durationSec === minutes * 60;
  }

  protected step(deltaSec: number): void {
    this.patch({ durationSec: clampSeconds(this.settings().durationSec + deltaSec) });
  }

  protected setColor(color: TimerColor): void {
    this.patch({ color });
  }

  protected setThen(option: ThenOption): void {
    this.patch({ then: { arasaacId: option.arasaacId, label: option.label } });
  }

  protected clearThen(): void {
    this.patch({ then: null });
  }

  protected isThen(option: ThenOption): boolean {
    return this.settings().then?.arasaacId === option.arasaacId;
  }

  protected setShowDigits(showDigits: boolean): void {
    this.patch({ showDigits });
  }

  protected setSound(sound: boolean): void {
    this.patch({ sound });
  }

  protected start(): void {
    if (this.counting()) this.launchCount();
    else this.launch(true);
  }

  protected remember(state: TimerRunState): void {
    if (this.running()) saveTimerRun(this.owner, state);
  }

  protected rememberCount(state: CountRunState): void {
    if (this.running()) saveCountRun(state);
  }

  private currentOwner(): string {
    return this.fromKid() ? 'kid:' + this.runSettings().durationSec : 'teacher';
  }

  protected stop(): void {
    clearTimerRun();
    this.sound.close();
    this.running.set(false);
    if (this.fromKid()) {
      void this.router?.navigate(['/kid'], { replaceUrl: true });
    }
  }

  private launch(persist: boolean, saved: TimerRunState | null = null): void {
    // Another tab may have chosen the countdown meanwhile.
    if (saved)
      this.settings.update((current) => ({ ...current, ...saved.look, mode: 'clock' as const }));
    const active = this.runSettings();
    this.owner = this.currentOwner();
    this.resume.set(saved);
    if (persist) saveTimerSettings(this.settings());
    this.sound.stopAll();
    this.sound.setEnabled(saved?.sound ?? active.sound);
    // The start tap is the user gesture that lets the end-of-timer chime play later. After a
    // reload there was none: `TimerRun` unlocks the sound on the first touch.
    if (!saved) this.sound.unlock();
    this.running.set(true);
  }

  private launchCount(saved: CountRunState | null = null): void {
    if (saved) {
      const { look, pieces } = saved;
      this.settings.update((current) => ({ ...current, ...look, pieces, mode: 'count' as const }));
    } else {
      saveTimerSettings(this.settings());
    }
    this.resumeCount.set(saved);
    this.sound.stopAll();
    this.sound.setEnabled(saved?.sound ?? this.settings().sound);
    if (!saved) this.sound.unlock();
    this.running.set(true);
  }

  private patch(change: Partial<TimerSettings>): void {
    this.settings.update((current) => ({ ...current, ...change }));
    saveTimerSettings(this.settings());
  }
}
