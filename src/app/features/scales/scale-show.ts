import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { scaleLevelSpeech, type Scale, type ScaleLevel } from '../../core/scale';
import { recordingIdsOf } from '../../core/recording';
import { RepeatedTap } from '../../core/repeated-tap';
import { RecordingRepository } from '../../core/services/recording-repository';
import { RecordingClips } from '../recording/recording-clips';
import { silentWordsNote } from '../../core/silent-words';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { pickReadableTextColor } from '../boards/color-contrast';
import { ShowBoard } from '../boards/show-board/show-board';

@Component({
  selector: 'app-scale-show',
  imports: [ShowBoard],
  providers: [UkSpeechService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './scale-show.scss',
  template: `
    <app-show-board
      [title]="scale().title"
      [speechEnabled]="scale().sound"
      (speechEnabledChange)="changeSound($event)"
      (exit)="exit.emit()"
    >
      <div class="stage">
        <header class="stage-head">
          <h1>{{ scale().title }}</h1>
          @if (silentNote(); as note) {
            <small class="muted-note" role="status">{{ note }}</small>
          }
        </header>

        @if (selectedLevel(); as active) {
          <div
            class="selected-banner"
            role="status"
            aria-live="polite"
            [style.--active-color]="active.color"
          >
            <span
              class="selected-badge"
              [style.background]="active.color"
              [style.color]="badgeTextColor(active.color)"
            >
              {{ active.number }}
            </span>
            <div class="selected-copy">
              <strong>{{ active.label }}</strong>
              @if (active.strategy) {
                <span class="selected-strategy">{{ active.strategy }}</span>
              }
            </div>
          </div>
        }

        <div
          class="levels"
          [class.is-horizontal]="scale().orientation === 'horizontal'"
          [style.--count]="scale().levels.length"
        >
          @for (level of scale().levels; track level.number) {
            @let active = selectedNumber() === level.number;
            <button
              type="button"
              class="level-btn"
              [class.is-selected]="active"
              [attr.aria-pressed]="active"
              [style.--level-color]="level.color"
              (click)="selectLevel(level, $event)"
            >
              <span
                class="level-num"
                aria-hidden="true"
                [style.background]="level.color"
                [style.color]="badgeTextColor(level.color)"
              >
                {{ level.number }}
              </span>

              @if (level.symbolId && images().get(level.symbolId); as url) {
                <span class="level-pic" aria-hidden="true">
                  <img crossorigin="anonymous" [src]="url" alt="" />
                </span>
              }

              <span class="level-copy">
                <span class="level-label">
                  <span class="sr-only">Рівень {{ level.number }}: </span>{{ level.label }}
                </span>
                @if (level.description) {
                  <span class="level-desc">{{ level.description }}</span>
                }
                @if (level.strategy) {
                  <span class="level-strategy">{{ level.strategy }}</span>
                }
              </span>
            </button>
          }
        </div>
      </div>
    </app-show-board>
  `,
})
export class ScaleShow {
  readonly scale = input.required<Scale>();
  readonly images = input.required<Map<string, string>>();
  readonly exit = output<void>();
  readonly soundChange = output<boolean>();

  private readonly speech = inject(UkSpeechService);
  private readonly recordings = inject(RecordingRepository);
  /** The teacher's recordings used by this scale, preloaded when it opens. */
  private readonly clips = new RecordingClips();
  /** Labels and strategies that nothing can say: no recording, no voice file, no device voice. */
  protected readonly silentNote = computed(() =>
    this.scale().sound
      ? silentWordsNote(
          this.speech.silent(
            this.scale().levels.flatMap((level) =>
              this.clips.has(level.recordingId) ? [] : scaleLevelSpeech(level).slice(1),
            ),
          ),
        )
      : '',
  );
  /**
   * One for the whole scale: the banner of the first choice moves the levels down, so the second tap
   * of a double tap may land on another level.
   */
  private readonly taps = new RepeatedTap();
  protected readonly selectedNumber = signal<number | null>(null);

  protected readonly selectedLevel = computed<ScaleLevel | null>(() => {
    const num = this.selectedNumber();
    if (num === null) return null;
    return this.scale().levels.find((level) => level.number === num) ?? null;
  });

  constructor() {
    effect(() => this.speech.setEnabled(this.scale().sound));
    effect(() => this.clips.load(this.recordings, recordingIdsOf(this.scale().levels)));
    inject(DestroyRef).onDestroy(() => this.clips.dispose());
  }

  protected badgeTextColor(hex: string): string {
    return pickReadableTextColor(hex) ?? '#ffffff';
  }

  protected changeSound(enabled: boolean): void {
    this.speech.setEnabled(enabled);
    this.soundChange.emit(enabled);
  }

  protected selectLevel(level: ScaleLevel, event: Event): void {
    if (this.taps.isRepeat(event, level.number)) return;
    this.selectedNumber.set(level.number);
    this.speech.setEnabled(this.scale().sound);
    // The dictionary keys numbers as words («один»), not digits.
    const segments = scaleLevelSpeech(level);
    // A recording replaces the whole phrase (label and strategy), as the teacher recorded it.
    this.speech.speak({
      text: [String(level.number), ...segments.slice(1)].join('. '),
      segments,
      recording: this.clips.get(level.recordingId),
    });
  }
}
