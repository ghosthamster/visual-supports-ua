import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CANCELLED_WORD, insteadText } from '../../../core/plan-change';
import { HideBrokenPicture } from '../../../core/hide-broken-picture';
import { CancelMark } from '../cancel-mark';
import type { ScheduleStep } from './schedule-now-next';

/** Tells what is off, for the views that show only one or two steps: small crossed-out pictures and words. */
@Component({
  selector: 'app-plan-change-note',
  imports: [CancelMark, HideBrokenPicture],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (step of cancelled(); track step.key) {
      @if (wordsOnly() && step.label ? null : step.imageUrl; as url) {
        <span class="picture">
          <img appHideBroken crossorigin="anonymous" [src]="url" alt="" />
          <app-cancel-mark />
        </span>
      }
    }
    <span>{{ text() }}</span>
  `,
  styles: `
    :host {
      flex-shrink: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 0.3rem 0.6rem;
      color: var(--color-text, #1c242b);
      font-size: min(clamp(1rem, 2.4vh, 2.2rem), 7vw);
      font-weight: var(--weight-bold, 700);
      line-height: 1.2;
      text-align: center;
      overflow-wrap: anywhere;
    }
    .picture {
      position: relative;
      flex-shrink: 0;
      box-sizing: border-box;
      width: 2.4em;
      height: 2.4em;
      padding: 0.1em;
      border: 1.5px solid var(--color-border-strong, #756d60);
      border-radius: 0.35em;
      background: var(--color-pictogram-bg, #ffffff);
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
      opacity: 0.5;
    }
  `,
})
export class PlanChangeNote {
  readonly cancelled = input.required<readonly ScheduleStep[]>();
  /** The step that stands in for the cancelled one; '' when nothing does. */
  readonly next = input('');

  /** The board hides its pictures, so the note does too. */
  readonly wordsOnly = input(false);

  protected readonly text = computed(() => {
    const words = this.cancelled().map(({ label }) => label);
    return this.next()
      ? insteadText(words[0], this.next())
      : `${CANCELLED_WORD}: ${words.join(', ')}`;
  });
}
