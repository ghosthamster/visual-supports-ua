import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import { ShowSoundService } from '../boards/show-sound.service';
import {
  returnPiece,
  startCount,
  takePiece,
  type CountRunState,
  type CountState,
} from './count-session';
import { HoldButton } from './hold-button';
import { pictogramUrl, type TimerSettings } from './timer-settings';
import { ScreenWakeLock } from './wake-lock.service';

/**
 * «Відлік без хвилин»: the adult takes the pieces away one by one, whenever they decide, and then
 * what comes next is shown. A taken piece leaves its empty place, so nothing moves until the end.
 */
@Component({
  selector: 'app-count-run',
  imports: [HideBrokenPicture, HoldButton],
  templateUrl: './count-run.html',
  styleUrl: './count-run.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.data-color]': 'settings().color',
    '(document:pointerup)': 'unlockSound()',
    '(document:keydown)': 'unlockSound()',
  },
})
export class CountRun implements OnInit {
  readonly settings = input.required<TimerSettings>();
  /** The countdown to go on with after a reload; without it a new one starts. */
  readonly resume = input<CountRunState | null>(null);
  readonly runChange = output<CountRunState>();

  private readonly wakeLock = inject(ScreenWakeLock);
  protected readonly sound = inject(ShowSoundService);
  private readonly state = signal<CountState>(startCount(5));
  private readonly doneWords = viewChild<ElementRef<HTMLElement>>('doneWords');
  /** After a reload most browsers allow sound only once somebody touches the page. */
  private soundLocked = false;

  protected readonly announcement = signal('');
  protected readonly left = computed(() => this.state().left);
  protected readonly done = computed(() => this.left() === 0);
  protected readonly canReturn = computed(() => this.state().canReturn);
  /** The numbers on the pieces, the first to go first. */
  protected readonly pieces = computed(() => {
    const { pieces } = this.state();
    return Array.from({ length: pieces }, (_, i) => pieces - i);
  });
  protected readonly piecesLabel = computed(
    () => `Лишилося квадратиків: ${this.left()} з ${this.state().pieces}`,
  );
  protected readonly thenUrl = computed(() => {
    const then = this.settings().then;
    return then ? pictogramUrl(then.arasaacId) : '';
  });

  /** The letters of the longest word under the picture, which must stay whole. */
  protected readonly longestWord = computed(() =>
    Math.max(1, ...(this.settings().then?.label ?? '').split(/\s+/).map((word) => word.length)),
  );

  constructor() {
    effect(() => {
      const { color, then } = this.settings();
      this.runChange.emit({
        ...this.state(),
        sound: this.sound.enabled(),
        look: { color, then },
      });
    });
    effect(() => {
      if (this.done()) void this.wakeLock.release();
      else void this.wakeLock.acquire();
    });
    // At the end the focus goes to the words, never to a button.
    let wasDone: boolean | undefined;
    afterRenderEffect(() => {
      const done = this.done();
      if (done && wasDone === false) {
        this.doneWords()?.nativeElement.focus({ preventScroll: true });
      }
      wasDone = done;
    });
    inject(DestroyRef).onDestroy(() => {
      this.sound.stopAll();
      void this.wakeLock.release();
    });
  }

  ngOnInit(): void {
    const saved = this.resume();
    this.state.set(saved ?? startCount(this.settings().pieces));
    this.soundLocked = saved !== null;
  }

  protected take(): void {
    this.state.update(takePiece);
    if (!this.done()) {
      this.announcement.set(`Лишилося: ${this.left()}.`);
      return;
    }
    const then = this.settings().then;
    this.announcement.set(then ? `Готово! Тепер: ${then.label}.` : 'Готово!');
    this.sound.playTimerChime();
  }

  protected putBack(): void {
    this.sound.stopAll();
    this.state.update(returnPiece);
    this.announcement.set(`Повернуто. Лишилося: ${this.left()}.`);
  }

  protected toggleSound(): void {
    this.sound.toggle();
    if (this.sound.enabled()) {
      this.sound.unlock();
      this.sound.playStepChime();
    }
  }

  protected unlockSound(): void {
    if (!this.soundLocked) return;
    this.soundLocked = false;
    if (this.sound.enabled()) this.sound.unlock();
  }
}
