import { NgTemplateOutlet } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Board, ScheduleShowMode } from '../../../core/models';
import { CANCELLED_WORD, isCancelled, isReplacement, stepNumbers } from '../../../core/plan-change';
import { RepeatedTap } from '../../../core/repeated-tap';
import { KidReturn } from '../../kid-home/kid-return';
import { printSafeBoardColor } from '../color-contrast';
import { BoardCelebration, useCelebrationState } from '../board-celebration/board-celebration';
import { reducedMotionSignal } from '../board-motion';
import {
  BoardMode,
  formatLabelCase,
  normalizeFontName,
  resolveBoardFontStack,
  resolveItemImage,
  resolveItemLabel,
  SymbolImageMap,
  SymbolLabelMap,
} from '../board-ui.types';
import { widestWordEms } from '../label-fit';
import { computeBoardPrintLayout, ScheduleSliceSpec } from '../print-layout';
import { sameSteps } from '../same-step';
import { computeScheduleFocusState } from '../schedule-show';
import { ShowSoundService } from '../show-sound.service';
import { SymbolCard } from '../symbol-card/symbol-card';
import { VoiceIcon } from '../voice-icon';
import { headingWordEms, scheduleGrid, ScheduleRoom } from './schedule-fit';
import { ScheduleNowNext, ScheduleStep } from './schedule-now-next';
import { ScheduleStepMode } from './schedule-step-mode';

/** In ems of the label: from here on a word is under about 15 px on a 320 px phone. */
const LONG_WORD_EMS = 8;

@Component({
  selector: 'app-schedule-board',
  imports: [
    NgTemplateOutlet,
    SymbolCard,
    BoardCelebration,
    KidReturn,
    ScheduleNowNext,
    ScheduleStepMode,
    VoiceIcon,
  ],
  templateUrl: './schedule-board.html',
  styleUrls: ['./schedule-board.scss', './schedule-listen.scss', './schedule-fit.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.mode-show]': 'mode() === "show"',
    '[attr.data-theme]': 'style().highContrast ? "contrast" : null',
  },
})
export class ScheduleBoard {
  private readonly sound = inject(ShowSoundService, { optional: true });
  /** One for the whole list: it scrolls to the next step, which may then lie under the finger. */
  private readonly taps = new RepeatedTap();

  readonly board = input.required<Board>();
  readonly symbolImages = input<SymbolImageMap>({});
  readonly symbolLabels = input<SymbolLabelMap>({});
  readonly mode = input<BoardMode>('edit');
  /** Optional A4 page slice supplied by BoardPrintPages when paginating long schedules. */
  readonly printSlice = input<ScheduleSliceSpec | null>(null);
  /** Optional column count override for horizontal print grids. */
  readonly printColumns = input<number | null>(null);

  readonly itemPick = output<number>();
  readonly toggleDone = output<number>();
  /** Play the teacher's recording of this step without ticking it; null when the view has moved to
   * another step. */
  readonly hear = output<number | null>();
  readonly resetAll = output<void>();

  protected readonly style = computed(() => this.board().style);
  /** Board canvas colour; dark custom colours are lightened in print so black text stays readable on white paper. */
  protected readonly canvasColor = computed(() => {
    const color = this.style().boardColor || '#edf7f1';
    return this.mode() === 'print' ? printSafeBoardColor(color, '#edf7f1') : color;
  });
  protected readonly fontStack = computed(() => resolveBoardFontStack(this.style().fontFamily));
  protected readonly orientation = computed(() =>
    this.mode() === 'print' && this.printLayout().oneSheet
      ? 'horizontal'
      : (this.style().orientation ?? 'vertical'),
  );
  protected readonly showDoneColumn = computed(() => Boolean(this.style().showDoneColumn));
  protected readonly scheduleShowMode = computed<ScheduleShowMode>(
    () => this.style().showMode ?? 'all',
  );
  /** With every step cancelled there is none to single out: the list shows them all. */
  protected readonly nothingToDo = computed(
    () => !this.focusState().filledCount && this.shownSteps().length > 0,
  );
  protected readonly isNowNextMode = computed(
    () => this.mode() === 'show' && this.scheduleShowMode() === 'nowNext' && !this.nothingToDo(),
  );
  protected readonly isStepMode = computed(
    () => this.mode() === 'show' && this.scheduleShowMode() === 'step' && !this.nothingToDo(),
  );
  protected readonly cancelledWord = CANCELLED_WORD;
  protected readonly printLayout = computed(() => computeBoardPrintLayout(this.board()));
  protected readonly cardSize = computed(() =>
    this.mode() === 'print' ? this.printLayout().effectiveSize : this.style().symbolSize,
  );

  protected readonly focusState = computed(() => computeScheduleFocusState(this.board().items));

  /**
   * Which step each card is, for the list the child sees: when the teacher edits the schedule in
   * another tab, a step keeps its element, and with it the focus, though its place may change.
   */
  private readonly stepKeys = linkedSignal<
    { id: string; items: Board['items'] },
    { next: number; keys: number[] }
  >({
    source: () => ({ id: this.board().id, items: this.board().items }),
    computation: ({ id, items }, previous) => {
      if (this.mode() !== 'show' || previous?.source.id !== id) {
        return { next: items.length, keys: items.map((_, index) => index) };
      }
      let { next } = previous.value;
      const same = sameSteps(previous.source.items, items);
      const keys = same.map((old) => (old === undefined ? next++ : previous.value.keys[old]));
      return { next, keys };
    },
  });

  protected readonly allSteps = computed<ScheduleStep[]>(() => {
    const images = this.symbolImages();
    const labels = this.symbolLabels();
    const statuses = this.focusState().statuses;
    const { keys } = this.stepKeys();
    const numbers = stepNumbers(this.board().items);
    return this.board().items.map((item, index, items) => {
      const isEmpty = !item.symbolId;
      const label = resolveItemLabel(item, labels);
      return {
        index,
        key: keys[index],
        filledNumber: numbers[index],
        item,
        imageUrl: resolveItemImage(item, images),
        label,
        isEmpty,
        status: statuses[index] ?? 'empty',
        instead: isReplacement(items, index) ? resolveItemLabel(items[index - 1], labels) : '',
      };
    });
  });

  protected readonly steps = computed<ScheduleStep[]>(() => {
    const all = this.allSteps();
    const slice = this.printSlice();
    if (this.mode() !== 'print' || !slice) {
      return all;
    }
    return all.slice(slice.start, slice.end);
  });

  /** Every row of the full list then keeps a place for the listen button. */
  protected readonly hasVoice = computed(
    () => this.mode() === 'show' && this.shownSteps().some((step) => step.item.recordingId),
  );

  /** What the child sees: the steps with a picture. */
  protected readonly shownSteps = computed(() => this.allSteps().filter((step) => !step.isEmpty));
  /** What the child does: those of them that are not cancelled. */
  protected readonly filledSteps = computed(() =>
    this.shownSteps().filter((step) => step.status !== 'cancelled'),
  );

  protected readonly currentStep = computed<ScheduleStep | null>(() => {
    const idx = this.focusState().currentIndex;
    return idx === null ? null : (this.allSteps()[idx] ?? null);
  });

  protected readonly nextStep = computed<ScheduleStep | null>(() => {
    const idx = this.focusState().nextIndex;
    return idx === null ? null : (this.allSteps()[idx] ?? null);
  });

  protected readonly allDone = computed(() => this.mode() === 'show' && this.focusState().allDone);

  protected readonly showCelebration = useCelebrationState(
    computed(() => this.board().id),
    this.mode,
    this.allDone,
    computed(() => this.focusState().doneCount),
  );

  protected readonly horizontalPrintRows = computed<ScheduleStep[][]>(() => {
    const items = this.steps();
    const cols = Math.max(1, this.printColumns() ?? this.printLayout().columns);
    const rows: ScheduleStep[][] = [];
    for (let i = 0; i < items.length; i += cols) {
      rows.push(items.slice(i, i + cols));
    }
    return rows;
  });

  private readonly reducedMotion = reducedMotionSignal();
  private readonly showList = viewChild<ElementRef<HTMLElement>>('showList');
  /** Null until the list is on the screen. */
  protected readonly room = signal<ScheduleRoom | null>(null, {
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  private readonly shownLabels = computed(() => {
    const { labelPosition, letterCase, wordsOnly } = this.style();
    return this.shownSteps().map((step) =>
      labelPosition === 'none' && !wordsOnly ? '' : formatLabelCase(step.label.trim(), letterCase),
    );
  });
  /** Words only: on a phone such a word gets very small beside its number and the done column. */
  protected readonly hasLongWord = computed(() => {
    const font = normalizeFontName(this.style().fontFamily);
    return (
      !!this.style().wordsOnly &&
      this.shownLabels().some((label) => widestWordEms(label, font) > LONG_WORD_EMS)
    );
  });
  private readonly shownHeadings = computed(() =>
    this.shownSteps().map((step) =>
      formatLabelCase(step.item.heading?.trim() ?? '', this.style().letterCase),
    ),
  );
  /** No word is wider than its card. */
  protected readonly fitsWords = computed(() => this.mode() === 'show' && this.room() !== null);
  /** The rows of a horizontal schedule whose steps would be too narrow in one. */
  protected readonly grid = computed(() => {
    const room = this.room();
    if (!room || this.mode() !== 'show') return null;
    const { fontFamily, wordsOnly } = this.style();
    return scheduleGrid(this.shownLabels(), fontFamily, room, this.shownHeadings(), wordsOnly);
  });
  /** The widest word of each step by its index, in ems. In rows all labels have one size. */
  protected readonly wordEms = computed(() => {
    const font = normalizeFontName(this.style().fontFamily);
    const words = this.shownLabels().map((label) => Math.max(1, widestWordEms(label, font)));
    const widest = Math.max(...words);
    return new Map(
      this.shownSteps().map(({ index }, i) => [index, this.grid() ? widest : words[i]]),
    );
  });

  /** The same for the headings; none for a step without one. */
  protected readonly headingEms = computed(() => {
    const font = normalizeFontName(this.style().fontFamily);
    const words = this.shownHeadings().map((heading) => headingWordEms(heading, font));
    const widest = Math.max(0, ...words);
    return new Map(
      this.shownSteps().map(({ index }, i) => [index, (this.grid() ? widest : words[i]) || null]),
    );
  });

  private readonly currentIndex = computed(() => this.focusState().currentIndex);

  constructor() {
    afterRenderEffect((onCleanup) => {
      const list = this.showList()?.nativeElement;
      if (this.mode() !== 'show' || !list) return;
      const measure = () => this.room.set(measureRoom(list));
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(measure);
      observer.observe(list);
      onCleanup(() => observer.disconnect());
    });

    let shown = false;
    afterRenderEffect((onCleanup) => {
      const list = this.showList()?.nativeElement;
      // Not `focusState()` or `grid()`: they are new after every tick, and ticking another step
      // must leave the list where the child scrolled it.
      this.room();
      const step = this.currentIndex() === null ? null : currentStepOf(list);
      if (!list || !step) return;
      keepInView(list, step, shown && !this.reducedMotion());
      shown = true;
      if (typeof ResizeObserver === 'undefined') return;
      // With reduced motion the pictures get their new size a frame after the screen was turned.
      let height = step.offsetHeight;
      const observer = new ResizeObserver(() => {
        if (step.offsetHeight === height) return;
        height = step.offsetHeight;
        keepInView(list, step, false);
      });
      observer.observe(step);
      onCleanup(() => observer.disconnect());
    });
  }

  protected readonly showDonePocket = computed(() => {
    if (!this.showDoneColumn()) {
      return false;
    }
    const slice = this.printSlice();
    if (this.mode() === 'print' && slice) {
      return slice.showPocket;
    }
    return true;
  });

  protected readonly pageBadge = computed(() => {
    const slice = this.printSlice();
    if (this.mode() === 'print' && slice && slice.pageCount > 1) {
      return `арк. ${slice.pageIndex + 1} з ${slice.pageCount}`;
    }
    return '';
  });

  protected readonly filledCount = computed(() => this.focusState().filledCount);

  protected readonly doneCount = computed(() => this.focusState().doneCount);

  protected onPick(index: number): void {
    this.itemPick.emit(index);
  }

  /** In the list a card and its «Готово» field tick the same step. */
  protected onTapDone(index: number, event: Event): void {
    if (this.mode() === 'show' && this.taps.isRepeat(event, index)) return;
    this.onToggleDone(index);
  }

  protected onToggleDone(index: number): void {
    const target = this.board().items[index];
    if (!target?.symbolId || isCancelled(target)) {
      return;
    }
    if (this.mode() === 'show' && !target.done) {
      const remaining = this.filledCount() - this.doneCount();
      if (remaining <= 1) {
        this.sound?.playCelebrationChime();
      } else {
        this.sound?.playStepChime();
      }
    }
    this.toggleDone.emit(index);
  }

  protected resetAllDone(): void {
    this.resetAll.emit();
  }
}

function measureRoom(list: HTMLElement): ScheduleRoom | null {
  const { innerWidth, innerHeight } = window;
  if (!list.offsetWidth) return null;
  const style = getComputedStyle(list);
  const px = (value: string) => parseFloat(value) || 0;
  const rem = px(getComputedStyle(document.documentElement).fontSize) || 16;
  // As in show-board.scss, symbol-card.scss and schedule-board.scss.
  const vmin = Math.min(innerWidth, innerHeight) / 100;
  const clamp = (min: number, value: number, max: number) => Math.min(Math.max(min, value), max);
  const sides = 2 * (clamp(0.45 * rem, 1.2 * vmin, 1.4 * rem) + clamp(3, 0.45 * vmin, 6));
  const cardGap = clamp(0.35 * rem, vmin, 1.1 * rem);
  // A whiteboard is read from the back of the room.
  const large = innerWidth > 1366 && innerHeight > 500;
  return {
    // Not `clientWidth`: a scrollbar must not change the number of columns.
    width: list.offsetWidth - px(style.paddingLeft) - px(style.paddingRight),
    height: list.offsetHeight - px(style.paddingTop) - px(style.paddingBottom),
    gap: px(style.columnGap),
    font: Math.max(1.4 * rem, 0.041 * innerHeight),
    rem,
    smallest: large ? Math.max(rem, 0.026 * innerHeight) : rem,
    sides: Math.max(30, sides),
    ends: Math.max(44, sides + cardGap + 0.45 * rem),
    meta: Math.max(3 * rem, 0.042 * innerHeight),
  };
}

const currentStepOf = (list?: HTMLElement) => list?.querySelector<HTMLElement>('.is-current');

/** Scrolls only the list, and only when a part of the step is outside it. */
function keepInView(list: HTMLElement, step: HTMLElement, smooth: boolean): void {
  const box = list.getBoundingClientRect();
  const { top, bottom, height } = step.getBoundingClientRect();
  if (top >= box.top && bottom <= box.bottom) return;
  // Centred, so that the steps after it show too; one taller than the list starts at its top.
  const offset = Math.max(0, (box.height - height) / 2);
  list.scrollTo?.({
    top: list.scrollTop + top - box.top - offset,
    behavior: smooth ? 'smooth' : 'instant',
  });
}
