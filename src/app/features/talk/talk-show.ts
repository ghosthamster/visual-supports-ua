import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  inject,
  input,
  OnDestroy,
  output,
  signal,
} from '@angular/core';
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
                (activate)="tap(i, cell.label, words)"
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
export class TalkShow implements OnDestroy {
  readonly board = input.required<TalkBoard>();
  readonly images = input.required<Map<string, string>>();
  readonly exit = output<void>();
  readonly soundChange = output<boolean>();
  protected readonly unavailable = signal(false);
  protected readonly layout = computed(() => grid(this.board().size));
  protected readonly visible = computed(() => this.board().cells.slice(0, this.layout().count));
  protected readonly strip = new SentenceStrip();
  protected readonly color = getFitzgeraldSpecForGroup;
  private readonly win = inject(DOCUMENT).defaultView;

  private readonly synth = this.win?.speechSynthesis;
  private voices: SpeechSynthesisVoice[] = [];
  private pending?: string;
  private timeout?: ReturnType<typeof setTimeout>;
  private utterance?: SpeechSynthesisUtterance;

  private readonly refreshVoices = () => {
    try {
      this.voices = this.synth?.getVoices() ?? [];
    } catch {
      this.voices = [];
    }
    this.unavailable.set(!this.voice || !this.win?.SpeechSynthesisUtterance);
    if (this.voices.length && this.pending) this.playPending();
  };

  constructor() {
    this.synth?.addEventListener?.('voiceschanged', this.refreshVoices);
    this.refreshVoices();
  }

  private get voice() {
    return this.voices.find((v) => /^uk([-_]|$)/i.test(v.lang));
  }

  protected changeSound(enabled: boolean) {
    if (!enabled) this.stop();
    this.soundChange.emit(enabled);
  }

  protected tap(index: number, label: string, words: HTMLElement) {
    this.strip.tap(index, label, this.board().sentence);
    this.speak(label);
    this.win?.requestAnimationFrame(() => (words.scrollTop = words.scrollHeight));
  }

  protected speak(text: string) {
    if (!this.board().sound || !text) return;
    this.stop();
    if (!this.synth || !this.win?.SpeechSynthesisUtterance) return;
    if (!this.voices.length) this.refreshVoices();
    this.pending = text;
    if (this.voices.length) {
      this.playPending();
    } else {
      // Some engines fill the list without dispatching voiceschanged.
      this.timeout = setTimeout(() => {
        this.refreshVoices();
        this.pending = undefined;
      }, 800);
    }
  }

  private playPending() {
    clearTimeout(this.timeout);
    const text = this.pending;
    this.pending = undefined;
    const voice = this.voice;
    if (!text || !voice || !this.board().sound || !this.synth || !this.win) return;
    try {
      const message = new this.win.SpeechSynthesisUtterance(text);
      message.lang = 'uk-UA';
      message.voice = voice;
      // Keep a strong reference until the engine finishes or we cancel it.
      this.utterance = message;
      message.onend = () => {
        if (this.utterance === message) this.utterance = undefined;
      };
      message.onerror = () => {
        if (this.utterance !== message) return;
        this.utterance = undefined;
        this.unavailable.set(true);
      };
      this.unavailable.set(false);
      this.synth.speak(message);
    } catch {
      this.utterance = undefined;
      this.unavailable.set(true);
    }
  }

  private stop() {
    clearTimeout(this.timeout);
    this.pending = undefined;
    if (this.utterance) {
      this.utterance = undefined;
      this.synth?.cancel?.();
    }
  }

  protected removeLast() {
    this.stop();
    this.strip.removeLast();
  }

  protected clear() {
    this.stop();
    this.strip.clear();
  }

  ngOnDestroy() {
    this.synth?.removeEventListener?.('voiceschanged', this.refreshVoices);
    this.stop();
  }
}
