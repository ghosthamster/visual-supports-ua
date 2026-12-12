import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { recordingIdsOf } from '../../core/recording';
import { RecordingRepository } from '../../core/services/recording-repository';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { grid, TalkBoard } from '../../core/talk-board';
import { ShowBoard } from '../boards/show-board/show-board';
import { SymbolCard } from '../boards/symbol-card/symbol-card';
import { getFitzgeraldSpecForGroup } from '../card-sets/card-sets.data';

export class SentenceStrip {
  private readonly words = signal<{ index: number; label: string }[]>([]);
  readonly text = computed(() =>
    this.words()
      .map((word) => word.label)
      .join(' '),
  );
  readonly selected = computed(() => this.words().at(-1)?.index ?? null);

  tap(index: number, label: string, collect: boolean) {
    const word = { index, label };
    this.words.update((words) => (collect ? [...words, word] : [word]));
  }

  removeLast() {
    this.words.update((words) => words.slice(0, -1));
  }

  clear() {
    this.words.set([]);
  }
}

@Component({
  selector: 'app-talk-show',
  imports: [ShowBoard, SymbolCard],
  providers: [UkSpeechService],
  template: `
    <app-show-board
      [title]="board().title"
      [speechEnabled]="board().sound"
      (speechEnabledChange)="changeSound($event)"
      (exit)="exit.emit()"
    >
      <div class="stage">
        <div class="strip">
          <output aria-label="Слова" #words>{{ strip.text() }}</output>
          @if (board().sound && unavailable()) {
            <small role="status">без звуку</small>
          }
          @if (board().sentence) {
            <button
              class="vs-btn"
              [disabled]="!board().sound || !strip.text()"
              (click)="speak(strip.text())"
            >
              Сказати
            </button>
            <button
              class="vs-btn vs-btn--secondary"
              [disabled]="!strip.text()"
              (click)="removeLast()"
            >
              Стерти останнє
            </button>
            <button class="vs-btn vs-btn--secondary" [disabled]="!strip.text()" (click)="clear()">
              Стерти
            </button>
          }
        </div>
        <div class="grid" [style.--columns]="layout().columns" [style.--rows]="layout().rows">
          @for (cell of visible(); track $index; let i = $index) {
            @if (cell) {
              <app-symbol-card
                mode="show"
                letterCase="asTyped"
                [label]="cell.label"
                [ariaLabel]="cell.label"
                [stepColor]="cell.group ? color(cell.group).color : ''"
                [imageUrl]="images().get(cell.symbolId) ?? null"
                [selected]="strip.selected() === i"
                [class.active]="strip.selected() === i"
                [class.long]="cell.label.length > 16"
                (activate)="tap(i, cell.label, words, cell.recordingId)"
              />
            } @else {
              <div aria-hidden="true"></div>
            }
          }
        </div>
      </div>
    </app-show-board>
  `,
  styleUrl: './talk-show.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TalkShow {
  readonly board = input.required<TalkBoard>();
  readonly images = input.required<Map<string, string>>();
  readonly exit = output<void>();
  readonly soundChange = output<boolean>();
  private readonly speech = inject(UkSpeechService);
  private readonly recordings = inject(RecordingRepository);
  /** The teacher's recordings used by this board, loaded when it opens. */
  private readonly clips = signal(new Map<string, Blob>());
  protected readonly unavailable = this.speech.unavailable;
  protected readonly layout = computed(() => grid(this.board().size));
  protected readonly visible = computed(() => this.board().cells.slice(0, this.layout().count));
  protected readonly strip = new SentenceStrip();
  protected readonly color = getFitzgeraldSpecForGroup;
  private readonly win = inject(DOCUMENT).defaultView;

  constructor() {
    effect(() => this.speech.setEnabled(this.board().sound));
    effect((onCleanup) => {
      const ids = recordingIdsOf(this.board().cells);
      let stale = false;
      onCleanup(() => (stale = true));
      this.recordings.blobs(ids).then(
        (clips) => {
          if (!stale) this.clips.set(clips);
        },
        () => undefined,
      );
    });
  }

  protected changeSound(enabled: boolean) {
    this.speech.setEnabled(enabled);
    this.soundChange.emit(enabled);
  }

  protected tap(index: number, label: string, words: HTMLElement, recordingId?: string) {
    this.strip.tap(index, label, this.board().sentence);
    this.speak(label, recordingId);
    this.win?.requestAnimationFrame(() => (words.scrollTop = words.scrollHeight));
  }

  protected speak(text: string, recordingId?: string) {
    this.speech.setEnabled(this.board().sound);
    this.speech.speak({ text, recording: recordingId ? this.clips().get(recordingId) : undefined });
  }

  protected removeLast() {
    this.speech.stop();
    this.strip.removeLast();
  }

  protected clear() {
    this.speech.stop();
    this.strip.clear();
  }
}
