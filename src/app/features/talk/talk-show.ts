import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import { recordingIdsOf } from '../../core/recording';
import { RepeatedTap } from '../../core/repeated-tap';
import { RecordingRepository } from '../../core/services/recording-repository';
import { RecordingClips } from '../recording/recording-clips';
import { silentWordsNote } from '../../core/silent-words';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { VoicePrefetch } from '../../core/services/voice-prefetch.service';
import { grid, TalkBoard, TalkCell } from '../../core/talk-board';
import { ShowBoard } from '../boards/show-board/show-board';
import { SymbolCard } from '../boards/symbol-card/symbol-card';
import { getFitzgeraldSpecForGroup } from '../card-sets/card-sets.data';
import { TalkBoardPicker } from './talk-board-picker';

/** One word of the sentence: what the cell said and showed when it was tapped. */
export interface SentenceWord {
  index: number;
  label: string;
  symbolId: string;
  /** The teacher's recording itself: on another board the word is said with it too. */
  recording?: Blob | Promise<Blob | undefined>;
  /** The board it was tapped on. */
  boardId?: string;
}

export class SentenceStrip {
  private readonly entries = signal<SentenceWord[]>([]);
  /** The erased sentence, until the next word. */
  private readonly erased = signal<SentenceWord[] | null>(null);
  readonly canRestore = computed(() => this.erased() !== null);
  /** The words in tapped order, each with its picture and recording. */
  readonly words = this.entries.asReadonly();
  readonly text = computed(() =>
    this.entries()
      .map((word) => word.label)
      .join(' '),
  );
  readonly last = computed(() => this.entries().at(-1));

  tap(word: SentenceWord, collect: boolean) {
    this.erased.set(null);
    this.entries.update((words) => (collect ? [...words, word] : [word]));
  }

  /** The only word goes as a whole sentence does, so it can come back too. */
  removeLast() {
    if (this.entries().length === 1) return this.clear();
    this.entries.update((words) => words.slice(0, -1));
  }

  clear() {
    if (!this.entries().length) return;
    this.erased.set(this.entries());
    this.entries.set([]);
  }

  restore() {
    const words = this.erased();
    if (!words) return;
    this.erased.set(null);
    this.entries.set(words);
  }
}

@Component({
  selector: 'app-talk-show',
  imports: [HideBrokenPicture, ShowBoard, SymbolCard, TalkBoardPicker],
  providers: [UkSpeechService],
  template: `
    <app-show-board
      [title]="board().title"
      [speechEnabled]="board().sound"
      (speechEnabledChange)="changeSound($event)"
      (exit)="exit.emit()"
    >
      @if (canSwitch()) {
        <button
          showToolbar
          type="button"
          class="switch"
          aria-label="Інші дошки"
          aria-haspopup="dialog"
          title="Інші дошки"
          (contextmenu)="$event.preventDefault()"
          (click)="picker.open($event)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M8 3h11a2 2 0 0 1 2 2v9" />
            <rect x="3" y="7" width="14" height="14" rx="2" />
            <path d="M3 14h14M10 7v14" />
          </svg>
        </button>
      }
      <div class="stage" [class.switchable]="canSwitch()">
        <div class="strip" [class.sentence]="board().sentence">
          <output aria-label="Слова" #words [attr.tabindex]="scrolls() ? 0 : null">
            @for (word of strip().words(); track $index; let first = $first) {
              <span class="word" [class.with-picture]="!!images().get(word.symbolId)">
                @if (images().get(word.symbolId); as url) {
                  <img appHideBroken [src]="url" alt="" crossorigin="anonymous" draggable="false" />
                }
                <span class="word-label">{{ first ? '' : ' ' }}{{ word.label }}</span>
              </span>
            }
          </output>
          @if (silentNote(); as note) {
            <small role="status">{{ note }}</small>
          }
          @if (board().sentence) {
            <div class="actions">
              <button
                class="vs-btn"
                [disabled]="!board().sound || !strip().text()"
                (click)="saySentence()"
              >
                Сказати
              </button>
              <button
                class="vs-btn vs-btn--secondary"
                [disabled]="!strip().text()"
                (click)="removeLast($event, erase)"
              >
                Стерти останнє
              </button>
              <!-- One button, so that the focus stays on it. -->
              <button
                #erase
                class="vs-btn vs-btn--secondary"
                [disabled]="!strip().text() && !strip().canRestore()"
                (click)="clearOrRestore($event)"
              >
                {{ strip().canRestore() ? 'Повернути' : 'Стерти' }}
              </button>
            </div>
            <span class="sr-only" role="status">{{
              strip().canRestore() ? 'Речення стерто. Його можна повернути.' : ''
            }}</span>
          }
        </div>
        <div
          #cells
          class="grid"
          [style.--columns]="layout().columns"
          [style.--rows]="layout().rows"
        >
          @for (cell of visible(); track board().id + $index; let i = $index) {
            @if (cell) {
              <app-symbol-card
                mode="show"
                letterCase="asTyped"
                [label]="cell.label"
                [ariaLabel]="cell.label"
                [stepColor]="cell.group ? color(cell.group).color : ''"
                [imageUrl]="images().get(cell.symbolId) ?? null"
                [labelOnly]="!images().get(cell.symbolId)"
                [selected]="selected() === i"
                [class.active]="selected() === i"
                [class.long]="cell.label.length > 16"
                (activate)="tap(i, cell)"
              />
            } @else {
              <div aria-hidden="true"></div>
            }
          }
        </div>
        @if (moreBelow()) {
          <svg class="more" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="m6 9 6 6 6-6" />
          </svg>
        }
        <span class="sr-only" role="status">{{ opened() }}</span>
        <app-talk-board-picker
          #picker
          [boards]="boards()"
          [current]="board().id"
          (picked)="switchTo($event)"
          (closed)="cancelSwitch()"
        />
      </div>
    </app-show-board>
  `,
  styleUrl: './talk-show.scss',
  host: { '(window:resize)': 'showNewestWord()', '(keydown.enter)': 'ignoreHeldKey($event)' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TalkShow {
  readonly board = input.required<TalkBoard>();
  /** By symbol id: the pictures of this board and of every word in the sentence. */
  readonly images = input.required<Map<string, string>>();
  /** The boards to choose from, this one included. */
  readonly boards = input<readonly TalkBoard[]>([]);
  /** Puts another board into `board`; false when it could not. */
  readonly openBoard = input<(id: string, signal: AbortSignal) => Promise<boolean>>();
  readonly exit = output<void>();
  readonly soundChange = output<boolean>();
  private readonly speech = inject(UkSpeechService);
  private readonly recordings = inject(RecordingRepository);
  private readonly voices = inject(VoicePrefetch);
  /** The teacher's recordings used by this board, preloaded when it opens. */
  private readonly clips = new RecordingClips();
  protected readonly layout = computed(() => grid(this.board().size));
  protected readonly visible = computed(() => this.board().cells.slice(0, this.layout().count));
  private readonly unrecorded = computed(() =>
    this.visible().flatMap((cell) =>
      cell && !this.clips.has(cell.recordingId) ? [cell.label] : [],
    ),
  );
  /** The words on this board that nothing can say: no recording, no voice file, no device voice. */
  protected readonly silentNote = computed(() =>
    this.board().sound ? silentWordsNote(this.speech.silent(this.unrecorded())) : '',
  );
  private readonly sentence = new SentenceStrip();
  private readonly singleWord = new SentenceStrip();
  /**
   * A board that builds no sentences looks and works as always, also on the way between two that do:
   * the sentence waits, and is there again on the next board with a strip.
   */
  protected readonly strip = computed(() =>
    this.board().sentence ? this.sentence : this.singleWord,
  );
  protected readonly selected = computed(() => {
    const word = this.strip().last();
    return word?.boardId === this.board().id ? word.index : null;
  });
  private readonly injector = inject(Injector);
  private readonly picker = viewChild.required(TalkBoardPicker);
  /** The board that is being opened: a later choice, or closing the list, takes its place. */
  private opening?: AbortController;
  protected readonly canSwitch = computed(() =>
    this.boards().some(({ id }) => id !== this.board().id),
  );
  /** For a screen reader: which board is there now. */
  protected readonly opened = signal('');
  protected readonly color = getFitzgeraldSpecForGroup;
  private readonly eraseTaps = new RepeatedTap();
  private readonly words = viewChild.required<ElementRef<HTMLElement>>('words');
  /** The sentence is longer than its bar: the keyboard must be able to scroll it. */
  protected readonly scrolls = signal(false);
  private readonly cells = viewChild.required<ElementRef<HTMLElement>>('cells');
  /** The last word is not in view: on a very small screen the grid scrolls, and a sign says so. */
  protected readonly moreBelow = signal(false);

  constructor() {
    effect(() => this.speech.setEnabled(this.board().sound));
    effect(() => this.clips.load(this.recordings, recordingIdsOf(this.board().cells)));
    // After the effect above: before it, no recording is known yet.
    effect(() => {
      if (this.board().sound) this.voices.keep(this.unrecorded());
    });
    afterRenderEffect(() => {
      this.strip().words();
      this.silentNote(); // It takes some of the bar's width.
      this.showNewestWord();
    });
    afterRenderEffect((onCleanup) => {
      this.visible();
      const root = this.cells().nativeElement;
      const last = [...root.querySelectorAll('app-symbol-card')].at(-1);
      if (!last || typeof IntersectionObserver === 'undefined') return;
      const observer = new IntersectionObserver(
        (entries) => this.moreBelow.set(entries.at(-1)!.intersectionRatio < 0.9),
        { root, threshold: 0.9 },
      );
      observer.observe(last);
      onCleanup(() => observer.disconnect());
    });
    inject(DestroyRef).onDestroy(() => this.clips.dispose());
  }

  protected showNewestWord() {
    const bar = this.words().nativeElement;
    bar.scrollLeft = bar.scrollWidth;
    this.scrolls.set(bar.scrollWidth > bar.clientWidth);
  }

  protected changeSound(enabled: boolean) {
    this.speech.setEnabled(enabled);
    this.soundChange.emit(enabled);
  }

  protected tap(index: number, cell: TalkCell) {
    const { id, sentence } = this.board();
    const { label, symbolId } = cell;
    const recording = this.clips.get(cell.recordingId);
    this.strip().tap({ index, label, symbolId, recording, boardId: id }, sentence);
    this.speak(cell.label, cell.recordingId);
  }

  protected async switchTo(id: string) {
    const open = this.openBoard();
    if (!open) return;
    this.cancelSwitch();
    const opening = (this.opening = new AbortController());
    const done = await open(id, opening.signal);
    if (opening.signal.aborted) return;
    this.opening = undefined;
    if (!done) {
      this.picker().fail();
      return;
    }
    this.singleWord.clear();
    // `board` has the new one only after this render.
    afterNextRender(
      () => {
        this.opened.set(`Дошка «${this.board().title}»`);
        this.picker().close();
        // On to the words, past the corner buttons and the sentence.
        const grid = this.cells().nativeElement;
        grid.scrollTop = 0;
        grid.querySelector('button')?.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  protected cancelSwitch() {
    this.opening?.abort();
    this.opening = undefined;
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
      text: this.strip().text(),
      parts: this.strip()
        .words()
        .map((word) => ({
          text: word.label,
          recording: word.recording,
        })),
    });
  }

  protected removeLast(event: Event, erase: HTMLElement) {
    if (this.eraseTaps.isRepeat(event, 'last')) return;
    // After the only word this button is off and would lose the focus: «Повернути» takes it.
    if (this.strip().words().length === 1) erase.focus();
    this.speech.stop();
    this.strip().removeLast();
  }

  /**
   * A held Enter must not say a word again and again, nor erase the sentence word by word. The corner
   * buttons are not meant: holding is a way to leave.
   */
  protected ignoreHeldKey(event: Event) {
    const { repeat, target } = event as KeyboardEvent;
    if (repeat && target instanceof Element && target.closest('.stage, .switch')) {
      event.preventDefault();
    }
  }

  /** «Стерти» turns into «Повернути» until the next word: a slip must not cost the sentence. */
  protected clearOrRestore(event: Event) {
    if (this.eraseTaps.isRepeat(event, 'all')) return;
    if (this.strip().canRestore()) {
      this.strip().restore();
      return;
    }
    this.speech.stop();
    this.strip().clear();
  }
}
