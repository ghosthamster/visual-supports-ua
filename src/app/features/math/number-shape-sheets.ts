import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  NUMBER_SHAPE_SIGN_TEXT,
  numberShapeGeometry,
  type NumberShapeSettings,
} from '../../core/number-shapes';
import { NumberShapePieceView, NumberShapeSignView } from './number-shape-graphics';
import type { Cutout } from './number-shape-packing';
import { NumberShapeProblem } from './number-shape-problem';
import { TASK_TITLES, type NumberShapeTask } from './number-shape-tasks';

interface WorksheetRow {
  start: number;
  tasks: NumberShapeTask[];
  height: number;
}

// A4 with 10 mm margins, 20 mm header and 4 mm row gaps. A real-size
// outline gets the full height of the plate plus its own number and caption.
export function worksheetPages(tasks: NumberShapeTask[], realMm: number): WorksheetRow[][] {
  const pages: WorksheetRow[][] = [];
  let remaining = 0;
  for (let start = 0; start < tasks.length; start += 2) {
    const row = tasks.slice(start, start + 2);
    const height = Math.max(
      60,
      ...row.map((task) =>
        task.kind === 'find' ? numberShapeGeometry(task.a).height * realMm + 29 : 0,
      ),
    );
    if (remaining < height) {
      pages.push([]);
      remaining = 255;
    }
    pages[pages.length - 1].push({ start, tasks: row, height });
    remaining -= height + 4;
  }
  return pages;
}

@Component({
  selector: 'app-number-shape-sheets',
  imports: [NumberShapeProblem, NumberShapePieceView, NumberShapeSignView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './number-shape-sheets.html',
  styleUrl: './number-shape-sheets.scss',
  host: { '[style.--scale]': 'scale()' },
})
export class NumberShapeSheets {
  readonly settings = input.required<NumberShapeSettings>();
  readonly tasks = input<NumberShapeTask[]>([]);
  readonly labels = input(false);
  readonly realMm = input(0);
  readonly answers = input(false);
  readonly cutouts = input<Cutout[][]>([]);
  readonly unfilled = input(false);
  protected readonly titles = TASK_TITLES;
  protected readonly signText = NUMBER_SHAPE_SIGN_TEXT;
  protected readonly pages = computed(() => worksheetPages(this.tasks(), this.realMm()));
  protected readonly scale = signal(1);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(([entry]) => {
        this.scale.set(Math.min(1, entry.contentRect.width / ((210 * 96) / 25.4)));
      });
      observer.observe(host.nativeElement);
      destroy.onDestroy(() => observer.disconnect());
    });
  }
}
