import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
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
import {
  clampSeconds,
  buildThenOptions,
  loadTimerSettings,
  MAX_SECONDS,
  MIN_SECONDS,
  PRESET_MINUTES,
  pictogramThumbUrl,
  pictogramUrl,
  saveTimerSettings,
  searchThenOptions,
  TIMER_COLORS,
  type ThenOption,
  type TimerColor,
  type TimerSettings,
} from './timer-settings';
import { spokenDuration } from './timer-clock';
import { TimerRun } from './timer-run';

const SECOND_STEP = 5;

function parseDurationParam(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? clampSeconds(parsed) : null;
}

/** «Таймер»: teacher setup, then the full-screen visual timer. */
@Component({
  selector: 'app-timer-page',
  imports: [ShowBoard, TimerRun],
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

  protected readonly presets = PRESET_MINUTES;
  protected readonly colors = TIMER_COLORS;
  protected readonly settings = signal<TimerSettings>(loadTimerSettings());
  private readonly fromKidParam = signal(this.route?.snapshot.queryParamMap.get('from') === 'kid');
  protected readonly fromKid = computed(() => this.kidSession.active() && this.fromKidParam());
  private readonly kidDurationSec = signal<number | null>(
    parseDurationParam(this.route?.snapshot.queryParamMap.get('duration')),
  );
  protected readonly runSettings = computed<TimerSettings>(() => {
    const base = this.settings();
    const duration = this.kidDurationSec();
    return this.fromKid() && duration !== null ? { ...base, durationSec: duration } : base;
  });
  protected readonly running = signal(false);
  protected readonly query = signal('');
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
    this.route?.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const fromKidParam = params.get('from') === 'kid';
      this.fromKidParam.set(fromKidParam);
      this.kidDurationSec.set(parseDurationParam(params.get('duration')));
      if (this.fromKid() && !this.running()) {
        this.launch(false);
      }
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
    this.launch(true);
  }

  protected stop(): void {
    this.sound.close();
    this.running.set(false);
    if (this.fromKid()) {
      void this.router?.navigate(['/kid'], { replaceUrl: true });
    }
  }

  private launch(persist: boolean): void {
    const active = this.runSettings();
    if (persist) saveTimerSettings(this.settings());
    this.sound.stopAll();
    this.sound.setEnabled(active.sound);
    // The start tap is the user gesture that lets the end-of-timer chime play later.
    this.sound.unlock();
    this.running.set(true);
  }

  private patch(change: Partial<TimerSettings>): void {
    this.settings.update((current) => ({ ...current, ...change }));
    saveTimerSettings(this.settings());
  }
}
