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
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { NumberShapePieceView, NumberShapeSignView } from './number-shape-graphics';
import { NumberShapeProblem } from './number-shape-problem';
import { TASK_TITLES, type NumberShapeTask } from './number-shape-tasks';

@Component({
  selector: 'app-number-shape-play',
  imports: [NumberShapeProblem, NumberShapePieceView, NumberShapeSignView],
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
  readonly exit = output<void>();
  protected readonly voice = inject(UkSpeechService);
  protected readonly titles = TASK_TITLES;
  protected readonly signs = NUMBER_SHAPE_SIGNS;
  protected readonly names = NUMBER_SHAPE_SIGN_NAMES;
  protected readonly numbers = Array.from({ length: 21 }, (_, n) => n);
  protected readonly pieces = computed(() =>
    NUMBER_SHAPE_VALUES.filter((n) => n <= this.max() && this.settings().counts[n - 1]),
  );
  protected readonly step = signal(0);
  protected readonly current = computed(() => this.tasks()[this.step()]);
  protected readonly choice = signal<number | NumberShapeSign | null>(null);
  protected readonly correct = computed(() => this.current()?.answer === this.choice());
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly nextButton = viewChild<ElementRef<HTMLButtonElement>>('nextButton');

  constructor() {
    afterRenderEffect(() => {
      this.step();
      (this.nextButton() ?? this.heading()).nativeElement.focus();
    });
  }

  protected next() {
    this.voice.stop();
    this.choice.set(null);
    this.step.update((i) => i + 1);
  }

  protected read(t: NumberShapeTask) {
    const prompts = {
      number: 'Яке число? Полічи отвори.',
      find: 'Знайди фігуру для числа ' + t.a,
      add: t.a + ' плюс ' + t.b + '. Скільки разом?',
      subtract: t.a + ' мінус ' + t.b + '. Скільки залишилось?',
      compare: 'Порівняй числа ' + t.a + ' і ' + t.b,
      compose: 'Склади число ' + t.target + '. Скільки треба додати до ' + t.a + '?',
    };
    this.voice.speak(prompts[t.kind]);
  }
}
