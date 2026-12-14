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
import {
  MAX_NUMICON_COUNT,
  MAX_NUMICON_SIGN_COUNT,
  NUMICON_SIGNS,
  NUMICON_SIGN_NAMES,
  NUMICON_VALUES,
  type NumiconSign,
  type NumiconValue,
} from '../../core/numicon';
import { NumiconSettingsService } from '../../core/services/numicon-settings.service';
import { NumiconPieceView, NumiconSignView } from './numicon-graphics';
import { packCutouts } from './numicon-packing';
import { NumiconPlay } from './numicon-play';
import { NumiconSheets } from './numicon-sheets';
import { generateTasks, TASK_KINDS, TASK_TITLES, type TaskOptions } from './numicon-tasks';

@Component({
  selector: 'app-numicon-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, NumiconSheets, NumiconPlay, NumiconPieceView, NumiconSignView],
  templateUrl: './numicon-page.html',
  styleUrl: './numicon-page.scss',
})
export class NumiconPage {
  private readonly document = inject(DOCUMENT);
  private readonly service = inject(NumiconSettingsService);
  protected readonly ready = this.service.loaded;
  protected readonly set = this.service.settings;
  protected readonly values = NUMICON_VALUES;
  protected readonly signs = NUMICON_SIGNS;
  protected readonly names = NUMICON_SIGN_NAMES;
  protected readonly max = MAX_NUMICON_COUNT;
  protected readonly maxSigns = MAX_NUMICON_SIGN_COUNT;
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
  protected readonly answers = signal(false);
  protected readonly actual = signal(false);
  protected readonly unfilled = signal(false);
  protected readonly quantities = linkedSignal(() => this.set());
  protected readonly cutouts = computed(() => packCutouts(this.quantities()));
  protected readonly tasks = computed(() => generateTasks(this.options(), this.set()));
  private readonly start = viewChild<ElementRef<HTMLButtonElement>>('start');

  constructor() {
    let wasPlaying = false;
    afterRenderEffect(() => {
      if (wasPlaying && !this.playing()) this.start()?.nativeElement.focus();
      wasPlaying = this.playing();
    });
  }

  protected configure(change: Partial<TaskOptions>) {
    this.options.update((options) => ({ ...options, ...change }));
  }

  protected quantity(piece: NumiconValue | NumiconSign, input: HTMLInputElement) {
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
