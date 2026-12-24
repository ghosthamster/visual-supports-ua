import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NumberShapePieceView } from './number-shape-graphics';
import type { NumberShapeTask } from './number-shape-tasks';

/** Shared equation for the worksheet and the child view. */
@Component({
  selector: 'app-number-shape-problem',
  imports: [NumberShapePieceView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.online]': 'online()' },
  template: `
    @let t = task();
    @if (t.kind === 'find') {
      <strong>{{ t.a }}</strong>
      <app-number-shape-piece
        [value]="t.a"
        variant="outline"
        [unit]="realMm() || unit()"
        [units]="units()"
      />
    } @else {
      <app-number-shape-piece
        [value]="t.a"
        [color]="colors()[t.a - 1]"
        [unit]="unit()"
        [units]="units()"
        [label]="labels() && t.kind !== 'number'"
        [name]="t.kind === 'number' ? 'Фігура з отворами, полічи їх' : ''"
      />
      @if (t.kind === 'compare') {
        <span class="box">?</span>
      } @else if (t.b) {
        <span>{{ t.kind === 'subtract' ? '−' : '+' }}</span>
      }
      @if (t.target) {
        <span class="box">?</span> =
        <app-number-shape-piece
          [value]="t.target"
          variant="outline"
          [unit]="unit()"
          [units]="units()"
        />
      } @else {
        @if (t.b) {
          <app-number-shape-piece
            [value]="t.b"
            [color]="colors()[t.b - 1]"
            [unit]="unit()"
            [units]="units()"
            [label]="labels()"
          />
        }
        @if (t.kind !== 'compare') {
          = <span class="box">?</span>
        }
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      justify-content: center;
      align-items: center;
      gap: 0.35em;
      font: 800 8mm/1 var(--font-ui);
      color: #142136;
    }
    strong {
      font-size: 1.35em;
    }
    .box {
      display: grid;
      place-items: center;
      width: 2em;
      height: 2em;
      border: 0.4mm solid #64748b;
      border-radius: 0.3em;
      color: transparent;
    }
    /* On screen the plates grow with the room the page gives: five squares high at most, and two
       plates, two signs and the answer box wide. */
    :host(.online) {
      --cell: min(60px, (100cqh - 1.25rem) / 5, (100cqw - 1.25rem) / 8.6);
      background: white;
      border-radius: var(--radius-lg);
      padding: 0.5rem;
      font-size: calc(0.85 * var(--cell));
      .box {
        color: #475569;
      }
    }
  `,
})
export class NumberShapeProblem {
  readonly task = input.required<NumberShapeTask>();
  readonly colors = input.required<string[]>();
  /** Numbers on the plates, except in «Яке число?», where the number is the answer. */
  readonly labels = input(false);
  readonly realMm = input(0);
  /** Shown to a child: the parent must be a size container (`container-type: size`). */
  readonly online = input(false);
  protected readonly unit = computed(() => (this.online() ? 1 : 8));
  protected readonly units = computed(() => (this.online() ? 'cell' : 'mm'));
}
