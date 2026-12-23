import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  ElementRef,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { backCloses } from '../../core/back-closes';
import {
  MAX_NUMBER_SHAPE_COUNT,
  MAX_NUMBER_SHAPE_SIGN_COUNT,
  NUMBER_SHAPE_SIGNS,
  NUMBER_SHAPE_SIGN_NAMES,
  NUMBER_SHAPE_VALUES,
  type NumberShapeSign,
  type NumberShapeValue,
} from '../../core/number-shapes';
import { NumberShapeSettingsService } from '../../core/services/number-shape-settings.service';
import { NumberShapePieceView, NumberShapeSignView } from './number-shape-graphics';
import { packCutouts } from './number-shape-packing';
import { NumberShapePlay } from './number-shape-play';
import { NumberShapeSheets } from './number-shape-sheets';
import { generateTasks, TASK_KINDS, TASK_TITLES, type TaskOptions } from './number-shape-tasks';

@Component({
  selector: 'app-number-shape-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    NumberShapeSheets,
    NumberShapePlay,
    NumberShapePieceView,
    NumberShapeSignView,
  ],
  templateUrl: './number-shape-page.html',
  styleUrl: './number-shape-page.scss',
})
export class NumberShapePage {
  private readonly document = inject(DOCUMENT);
  private readonly service = inject(NumberShapeSettingsService);
  protected readonly ready = this.service.loaded;
  protected readonly set = this.service.settings;
  protected readonly values = NUMBER_SHAPE_VALUES;
  protected readonly signs = NUMBER_SHAPE_SIGNS;
  protected readonly names = NUMBER_SHAPE_SIGN_NAMES;
  protected readonly max = MAX_NUMBER_SHAPE_COUNT;
  protected readonly maxSigns = MAX_NUMBER_SHAPE_SIGN_COUNT;
  protected readonly kinds = TASK_KINDS;
  protected readonly titles = TASK_TITLES;
  protected readonly counts = Array.from({ length: 15 }, (_, i) => i + 6);
  protected readonly cut = signal(false);
  protected readonly playing = signal(false);
  protected readonly options = signal<TaskOptions>({
    kind: 'mixed',
    max: 10,
    sum: 10,
    count: 8,
    simultaneous: false,
    seed: Date.now(),
  });
  protected readonly labels = signal(false);
  /** Answers offered in the game; 0 shows every one. */
  protected readonly choices = signal(0);
  protected readonly choiceCounts = [2, 3, 4];
  protected readonly answers = signal(false);
  protected readonly actual = signal(false);
  protected readonly unfilled = signal(false);
  protected readonly quantities = linkedSignal(() => this.set());
  protected readonly cutouts = computed(() => packCutouts(this.quantities()));
  protected readonly tasks = computed(() => generateTasks(this.options(), this.set()));
  private readonly start = viewChild<ElementRef<HTMLButtonElement>>('start');

  constructor() {
    backCloses(this.playing, () => this.playing.set(false));
    let wasPlaying = false;
    afterRenderEffect(() => {
      if (wasPlaying && !this.playing()) this.start()?.nativeElement.focus();
      wasPlaying = this.playing();
    });
  }

  protected configure(change: Partial<TaskOptions>) {
    this.options.update((options) => ({ ...options, ...change }));
  }

  protected quantity(piece: NumberShapeValue | NumberShapeSign, input: HTMLInputElement) {
    const limit = typeof piece === 'number' ? this.max : this.maxSigns;
    const count = Math.max(0, Math.min(limit, Math.round(input.valueAsNumber || 0)));
    if (input.value) input.value = String(count);
    const next = structuredClone(this.quantities());
    if (typeof piece === 'number') next.counts[piece - 1] = count;
    else next.signs[piece] = count;
    this.quantities.set(next);
  }

  protected clear() {
    this.quantities.set({
      ...this.set(),
      counts: this.values.map(() => 0),
      signs: { lt: 0, eq: 0, gt: 0 },
    });
  }

  protected print() {
    this.document.defaultView?.print();
  }
}
