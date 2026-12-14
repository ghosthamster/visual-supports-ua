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
  NUMICON_SIGNS,
  NUMICON_SIGN_NAMES,
  NUMICON_VALUES,
  type NumiconSettings,
  type NumiconSign,
} from '../../core/numicon';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { NumiconPieceView, NumiconSignView } from './numicon-graphics';
import { NumiconProblem } from './numicon-problem';
import { TASK_TITLES, type NumiconTask } from './numicon-tasks';

@Component({
  selector: 'app-numicon-play',
  imports: [NumiconProblem, NumiconPieceView, NumiconSignView],
  providers: [UkSpeechService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './numicon-play.html',
  styleUrl: './numicon-play.scss',
})
export class NumiconPlay {
  readonly tasks = input.required<NumiconTask[]>();
  readonly settings = input.required<NumiconSettings>();
  readonly max = input.required<number>();
  readonly labels = input(false);
  readonly exit = output<void>();
  protected readonly voice = inject(UkSpeechService);
  protected readonly titles = TASK_TITLES;
  protected readonly signs = NUMICON_SIGNS;
  protected readonly names = NUMICON_SIGN_NAMES;
  protected readonly numbers = Array.from({ length: 21 }, (_, n) => n);
  protected readonly pieces = computed(() =>
    NUMICON_VALUES.filter((n) => n <= this.max() && this.settings().counts[n - 1]),
  );
  protected readonly step = signal(0);
  protected readonly current = computed(() => this.tasks()[this.step()]);
  protected readonly choice = signal<number | NumiconSign | null>(null);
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

  protected read(t: NumiconTask) {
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
