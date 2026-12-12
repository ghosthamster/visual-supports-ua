import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ShowBoard } from '../boards/show-board/show-board';
import { ShowSoundService } from '../boards/show-sound.service';
import {
  clampSeconds,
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

  protected readonly presets = PRESET_MINUTES;
  protected readonly colors = TIMER_COLORS;
  protected readonly settings = signal<TimerSettings>(loadTimerSettings());
  protected readonly running = signal(false);
  protected readonly query = signal('');

  protected readonly minutes = computed(() => Math.floor(this.settings().durationSec / 60));
  protected readonly seconds = computed(() => this.settings().durationSec % 60);
  protected readonly durationText = computed(() => spokenDuration(this.settings().durationSec));
  protected readonly options = computed(() => searchThenOptions(this.query()));
  protected readonly searching = computed(() => this.query().trim().length > 0);

  protected readonly canAddMinute = computed(
    () => this.settings().durationSec + 60 <= MAX_SECONDS,
  );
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
    const settings = this.settings();
    saveTimerSettings(settings);
    this.sound.stopAll();
    this.sound.setEnabled(settings.sound);
    // The start tap is the user gesture that lets the end-of-timer chime play later.
    this.sound.unlock();
    this.running.set(true);
  }

  protected stop(): void {
    this.sound.close();
    this.running.set(false);
  }

  private patch(change: Partial<TimerSettings>): void {
    this.settings.update((current) => ({ ...current, ...change }));
    saveTimerSettings(this.settings());
  }
}
