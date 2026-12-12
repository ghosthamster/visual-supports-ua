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
  readonly text = signal('');
  readonly selected = signal<number | null>(null);

  tap(index: number, label: string, collect: boolean) {
    this.selected.set(index);
    this.text.update((previous) => (collect && previous ? previous + ' ' + label : label));
  }

  clear() {
    this.selected.set(null);
    this.text.set('');
  }
}

@Component({
  selector: 'app-talk-show',
  imports: [ShowBoard, SymbolCard],
  template: `
    <app-show-board [title]="board().title" [soundToggle]="false" (exit)="exit.emit()">
      <div class="stage">
        <div class="strip">
          <output aria-label="Слова" #words>{{ strip.text() }}</output>
          @if (board().sentence) {
            <button
              class="vs-btn"
              [disabled]="!board().sound || !strip.text()"
              (click)="speak(strip.text())"
            >
              Сказати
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
  protected readonly layout = computed(() => grid(this.board().size));
  protected readonly visible = computed(() => this.board().cells.slice(0, this.layout().count));
  protected readonly strip = new SentenceStrip();
  protected readonly color = getFitzgeraldSpecForGroup;
  private readonly win = inject(DOCUMENT).defaultView;

  protected tap(index: number, label: string, words: HTMLElement) {
    this.strip.tap(index, label, this.board().sentence);
    this.speak(label);
    this.win?.requestAnimationFrame(() => (words.scrollTop = words.scrollHeight));
  }

  protected speak(text: string) {
    if (!this.board().sound || !text) return;
    const synth = this.win?.speechSynthesis;
    if (!synth || !this.win?.SpeechSynthesisUtterance) return;
    try {
      // Voice lists can populate asynchronously. Never fall back to another language.
      const voice = synth.getVoices().find((v) => /^uk([-_]|$)/i.test(v.lang));
      if (!voice) return;
      const message = new this.win.SpeechSynthesisUtterance(text);
      message.lang = 'uk-UA';
      message.voice = voice;
      synth.cancel?.();
      synth.speak(message);
    } catch {
      // The large text stays visible even if the device cannot speak.
    }
  }

  protected clear() {
    this.strip.clear();
    if (this.board().sound) this.win?.speechSynthesis?.cancel?.();
  }

  ngOnDestroy() {
    this.clear();
  }
}
