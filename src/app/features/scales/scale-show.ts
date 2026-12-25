import { NgTemplateOutlet } from '@angular/common';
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
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import { scaleLevelSpeech, type Scale, type ScaleLevel } from '../../core/scale';
import { recordingIdsOf } from '../../core/recording';
import { RepeatedTap } from '../../core/repeated-tap';
import { RecordingRepository } from '../../core/services/recording-repository';
import { RecordingClips } from '../recording/recording-clips';
import { silentWordsNote } from '../../core/silent-words';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { pickReadableTextColor } from '../boards/color-contrast';
import { widestWordEms } from '../boards/label-fit';
import { ShowBoard } from '../boards/show-board/show-board';

/**
 * As long as `silentWordsNote` gets: the note comes later, and may not move the levels then. In wide
 * letters, because labels are often written in capitals.
 */
const LONGEST_NOTE = `Без звуку: «${'ЩОЖУЮ '.repeat(10)}»`;

@Component({
  selector: 'app-scale-show',
  imports: [HideBrokenPicture, NgTemplateOutlet, ShowBoard],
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
        </header>

        <div class="body" [class.is-horizontal]="scale().orientation === 'horizontal'">
          <!-- Hidden copies of all it can show: the place is as large as the longest one needs. -->
          <div class="chosen" [style.--active-color]="selectedLevel()?.color">
            @for (level of scale().levels; track level.number) {
              <div class="chosen-content is-size" aria-hidden="true">
                <ng-container
                  [ngTemplateOutlet]="levelText"
                  [ngTemplateOutletContext]="{ level }"
                />
              </div>
            }
            <div class="chosen-content is-size" aria-hidden="true">
              <ng-container
                [ngTemplateOutlet]="hint"
                [ngTemplateOutletContext]="{ note: longestNote }"
              />
            </div>
            <div class="chosen-content selected-banner" role="status">
              @if (selectedLevel(); as level) {
                <ng-container
                  [ngTemplateOutlet]="levelText"
                  [ngTemplateOutletContext]="{ level }"
                />
              } @else {
                <ng-container
                  [ngTemplateOutlet]="hint"
                  [ngTemplateOutletContext]="{ note: silentNote() }"
                />
              }
            </div>
          </div>

          <div class="levels" data-start [style.--count]="scale().levels.length">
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
                    <img appHideBroken crossorigin="anonymous" [src]="url" alt="" />
                  </span>
                }

                <span
                  class="level-copy"
                  [style.--word-ems]="wordEms(level.label)"
                  [style.--desc-ems]="wordEms(level.description ?? '')"
                >
                  <span class="level-label">
                    <span class="sr-only">Рівень {{ level.number }}: </span>{{ level.label }}
                  </span>
                  @if (level.description) {
                    <span class="level-desc">{{ level.description }}</span>
                  }
                </span>
              </button>
            }
          </div>
        </div>
      </div>

      <ng-template #hint let-note="note">
        <div class="selected-copy">
          <span class="hint">Вибери свій рівень</span>
          @if (note) {
            <small class="muted-note">{{ note }}</small>
          }
        </div>
      </ng-template>

      <ng-template #levelText let-level="level">
        <span
          class="selected-badge"
          [style.background]="level.color"
          [style.color]="badgeTextColor(level.color)"
        >
          {{ level.number }}
        </span>
        <div
          class="selected-copy"
          [style.--word-ems]="wordEms([level.label, level.description, level.strategy].join(' '))"
        >
          <strong>{{ level.label }}</strong>
          @if (level.description) {
            <span class="selected-desc">{{ level.description }}</span>
          }
          @if (level.strategy) {
            <span class="selected-strategy">{{ level.strategy }}</span>
          }
        </div>
      </ng-template>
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
  /** One for the whole scale: the second tap of a double tap may land on a neighbour's edge. */
  private readonly taps = new RepeatedTap();
  protected readonly selectedNumber = signal<number | null>(null);

  protected readonly selectedLevel = computed<ScaleLevel | null>(() => {
    const num = this.selectedNumber();
    if (num === null) return null;
    return this.scale().levels.find((level) => level.number === num) ?? null;
  });

  protected readonly longestNote = LONGEST_NOTE;

  constructor() {
    effect(() => this.speech.setEnabled(this.scale().sound));
    effect(() => this.clips.load(this.recordings, recordingIdsOf(this.scale().levels)));
    inject(DestroyRef).onDestroy(() => this.clips.dispose());
  }

  protected badgeTextColor(hex: string): string {
    return pickReadableTextColor(hex) ?? '#ffffff';
  }

  /** The width of the longest word: the text gets smaller before that word is broken. */
  protected wordEms(text: string): number {
    return Math.max(1, widestWordEms(text, 'Nunito'));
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
