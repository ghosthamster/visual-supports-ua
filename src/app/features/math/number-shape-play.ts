import { NgTemplateOutlet } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  NUMBER_SHAPE_SIGNS,
  NUMBER_SHAPE_SIGN_NAMES,
  NUMBER_SHAPE_VALUES,
  type NumberShapeSettings,
  type NumberShapeSign,
} from '../../core/number-shapes';
import { FeedbackSoundService } from '../../core/services/feedback-sound.service';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { shuffled } from '../activities/generator';
import { ShowBoard } from '../boards/show-board/show-board';
import { FeedbackBurst } from '../games/feedback-burst';
import { OneSound } from '../games/one-sound';
import { NumberShapePieceView, NumberShapeSignView } from './number-shape-graphics';
import { NumberShapeProblem } from './number-shape-problem';
import { nearAnswers, TASK_TITLES, type NumberShapeTask } from './number-shape-tasks';

@Component({
  selector: 'app-number-shape-play',
  imports: [
    FeedbackBurst,
    NgTemplateOutlet,
    NumberShapeProblem,
    NumberShapePieceView,
    NumberShapeSignView,
    ShowBoard,
  ],
  providers: [UkSpeechService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './number-shape-play.html',
  styleUrl: './number-shape-play.scss',
})
export class NumberShapePlay {
  readonly tasks = input.required<NumberShapeTask[]>();
  readonly settings = input.required<NumberShapeSettings>();
  readonly max = input.required<number>();
  readonly labels = input(false);
  /** How many answers to choose from; 0 shows them all. */
  readonly choices = input(0);
  readonly exit = output<void>();
  private readonly voice = inject(UkSpeechService);
  protected readonly cues = inject(FeedbackSoundService);
  private readonly sounds = new OneSound();
  protected readonly titles = TASK_TITLES;
  protected readonly names = NUMBER_SHAPE_SIGN_NAMES;
  protected readonly pieces = computed(() =>
    NUMBER_SHAPE_VALUES.filter((n) => n <= this.max() && this.settings().counts[n - 1]),
  );
  protected readonly step = signal(0);
  protected readonly current = computed(() => this.tasks()[this.step()]);
  private readonly seed = signal(Math.floor(Math.random() * 2 ** 32));
  private readonly roundSeed = computed(() => (this.seed() + this.step()) >>> 0);
  protected readonly signs = computed(() => {
    if (this.choices() !== 2) return NUMBER_SHAPE_SIGNS;
    // Any of the other two signs, so that a pair of signs never tells the answer.
    const answer = this.current()?.answer;
    const others = NUMBER_SHAPE_SIGNS.filter((sign) => sign !== answer);
    const [other] = shuffled(others, this.roundSeed());
    return NUMBER_SHAPE_SIGNS.filter((sign) => sign === answer || sign === other);
  });
  protected readonly offeredPieces = computed(() => this.offered(this.pieces()));
  protected readonly numbers = computed(() => {
    // A plate stands for 1 to 10; sums reach 20 and a difference can be small.
    const few = this.choices() && this.current()?.kind === 'number';
    return this.offered(
      Array.from({ length: 21 }, (_, n) => n).filter((n) => !few || (n > 0 && n <= this.max())),
    );
  });
  /** Nothing can read this task aloud: its text has no voice file and the device has no voice. */
  protected readonly silent = computed(() => {
    const task = this.current();
    return !!task && this.voice.silent([this.prompt(task)]).length > 0;
  });
  protected readonly choice = signal<number | NumberShapeSign | null>(null);
  protected readonly correct = computed(() => this.current()?.answer === this.choice());
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly nextButton = viewChild<ElementRef<HTMLButtonElement>>('nextButton');

  constructor() {
    afterRenderEffect(() => {
      this.step();
      (this.nextButton() ?? this.heading()).nativeElement.focus({ preventScroll: true });
    });
  }

  private offered<T extends number>(values: readonly T[]): T[] {
    return nearAnswers(values, this.current()?.answer as T, this.choices(), this.roundSeed());
  }

  protected next() {
    if (!this.correct()) return;
    this.sounds.stop();
    this.choice.set(null);
    this.step.update((i) => i + 1);
    if (!this.current()) this.sounds.cue('done');
  }

  /** The answer the child tapped. It stays marked, right or not yet, until the next tap. */
  protected choose(value: number | NumberShapeSign) {
    if (!this.current() || this.correct()) return;
    this.choice.set(value);
    this.sounds.hush();
    if (value === this.current()?.answer) this.sounds.cue('right');
    else this.sounds.cue('again');
  }

  protected restart() {
    this.sounds.stop();
    this.seed.update((seed) => (seed + 101) >>> 0);
    this.step.set(0);
  }

  protected setCues(on: boolean) {
    this.cues.setEnabled(on);
    if (on) this.sounds.sample();
  }

  /** Spoken after the button's own name, so the name still starts with its visible text. */
  protected verdict(value: number | NumberShapeSign) {
    if (this.choice() !== value) return '';
    return this.correct() ? ', правильно' : ', спробуй ще раз';
  }

  protected read(t: NumberShapeTask) {
    this.sounds.speak(this.prompt(t));
  }

  private prompt(t: NumberShapeTask): string {
    const prompts = {
      number: 'Яке число? Полічи отвори.',
      find: 'Знайди фігуру для числа ' + t.a,
      add: t.a + ' плюс ' + t.b + '. Скільки разом?',
      subtract: t.a + ' мінус ' + t.b + '. Скільки залишилось?',
      compare: 'Порівняй числа ' + t.a + ' і ' + t.b,
      compose: 'Склади число ' + t.target + '. Скільки треба додати до ' + t.a + '?',
    };
    return prompts[t.kind];
  }
}
