import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { recordingIdsOf } from '../../core/recording';
import { RecordingRepository } from '../../core/services/recording-repository';
import { RecordingClips } from '../recording/recording-clips';
import { silentWordsNote } from '../../core/silent-words';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { grid, TalkBoard, TalkCell } from '../../core/talk-board';
import { ShowBoard } from '../boards/show-board/show-board';
import { SymbolCard } from '../boards/symbol-card/symbol-card';
import { getFitzgeraldSpecForGroup } from '../card-sets/card-sets.data';

/** One word of the sentence: what the cell said and showed when it was tapped. */
export interface SentenceWord {
  index: number;
  label: string;
  symbolId: string;
  recordingId?: string;
}

export class SentenceStrip {
  private readonly entries = signal<SentenceWord[]>([]);
  /** The words in tapped order, each with its picture and recording. */
  readonly words = this.entries.asReadonly();
  readonly text = computed(() =>
    this.entries()
      .map((word) => word.label)
      .join(' '),
  );
  readonly selected = computed(() => this.entries().at(-1)?.index ?? null);

  tap(index: number, cell: Pick<TalkCell, 'label' | 'symbolId' | 'recordingId'>, collect: boolean) {
    const word: SentenceWord = {
      index,
      label: cell.label,
      symbolId: cell.symbolId,
      recordingId: cell.recordingId,
    };
    this.entries.update((words) => (collect ? [...words, word] : [word]));
  }

  removeLast() {
    this.entries.update((words) => words.slice(0, -1));
  }

  clear() {
    this.entries.set([]);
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
          <output aria-label="Слова" #words>
            @for (word of strip.words(); track $index; let first = $first) {
              <span class="word" [class.with-picture]="!!images().get(word.symbolId)">
                @if (images().get(word.symbolId); as url) {
                  <img [src]="url" alt="" crossorigin="anonymous" draggable="false" />
                }
                <span class="word-label">{{ first ? '' : ' ' }}{{ word.label }}</span>
              </span>
            }
          </output>
          @if (silentNote(); as note) {
            <small role="status">{{ note }}</small>
          }
          @if (board().sentence) {
            <button
              class="vs-btn"
              [disabled]="!board().sound || !strip.text()"
              (click)="saySentence()"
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
                [labelOnly]="!images().get(cell.symbolId)"
                [selected]="strip.selected() === i"
                [class.active]="strip.selected() === i"
                [class.long]="cell.label.length > 16"
                (activate)="tap(i, cell, words)"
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
  /** The teacher's recordings used by this board, preloaded when it opens. */
  private readonly clips = new RecordingClips();
  protected readonly layout = computed(() => grid(this.board().size));
  protected readonly visible = computed(() => this.board().cells.slice(0, this.layout().count));
  /** The words on this board that nothing can say: no recording, no voice file, no device voice. */
  protected readonly silentNote = computed(() =>
    this.board().sound
      ? silentWordsNote(
          this.speech.silent(
            this.visible().flatMap((cell) =>
              cell && !this.clips.has(cell.recordingId) ? [cell.label] : [],
            ),
          ),
        )
      : '',
  );
  protected readonly strip = new SentenceStrip();
  protected readonly color = getFitzgeraldSpecForGroup;
  private readonly win = inject(DOCUMENT).defaultView;

  constructor() {
    effect(() => this.speech.setEnabled(this.board().sound));
    effect(() => this.clips.load(this.recordings, recordingIdsOf(this.board().cells)));
    inject(DestroyRef).onDestroy(() => this.clips.dispose());
  }

  protected changeSound(enabled: boolean) {
    this.speech.setEnabled(enabled);
    this.soundChange.emit(enabled);
  }

  protected tap(index: number, cell: TalkCell, words: HTMLElement) {
    this.strip.tap(index, cell, this.board().sentence);
    this.speak(cell.label, cell.recordingId);
    this.win?.requestAnimationFrame(() => (words.scrollTop = words.scrollHeight));
  }

  protected speak(text: string, recordingId?: string) {
    this.speech.setEnabled(this.board().sound);
    this.speech.speak({ text, recording: this.clips.get(recordingId) });
  }

  /**
   * «Сказати»: every word keeps its own voice, as when it was tapped: the teacher's recording, then
   * the pre-generated voice, then the device voice.
   */
  protected saySentence() {
    this.speech.setEnabled(this.board().sound);
    this.speech.speak({
      text: this.strip.text(),
      parts: this.strip.words().map((word) => ({
        text: word.label,
        recording: this.clips.get(word.recordingId),
      })),
    });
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
