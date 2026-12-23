import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
  viewChildren,
} from '@angular/core';
import type { Story } from '../../core/models';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { formatStoryText, paginateStory, type StoryPagesPerSheet } from './story-pages';

/**
 * A story as a stack of A4 booklet sheets. It also measures its cells: `overflowingPages` lists the
 * story pages whose text would be cut off on paper, for the page around it to warn about.
 */
@Component({
  selector: 'app-story-sheets',
  imports: [PrintSheet],
  templateUrl: './story-sheets.html',
  styleUrl: './story-sheets.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:resize)': 'checkOverflow()' },
})
export class StorySheets {
  readonly story = input.required<Story>();
  /** Picture addresses by symbol id. A picture without one (deleted, for example) is left out. */
  readonly images = input.required<Readonly<Record<string, string>>>();
  readonly labels = input<Readonly<Record<string, string>>>({});
  readonly perSheet = input.required<StoryPagesPerSheet>();
  readonly cutLines = input(true);
  readonly attribution = input.required<string>();

  private readonly destroyRef = inject(DestroyRef);
  private readonly bookletPages = viewChildren<ElementRef<HTMLElement>>('bookletPage');
  private resizeObserver?: ResizeObserver;

  readonly overflowingPages = signal<number[]>([]);
  protected readonly overflowingSet = computed(() => new Set(this.overflowingPages()));
  protected readonly sheets = computed(() => paginateStory(this.story().pages, this.perSheet()));
  protected readonly totalPages = computed(() => this.story().pages.length);

  constructor() {
    afterRenderEffect(() => {
      this.sheets();
      this.perSheet();
      this.cutLines();
      this.attribution();
      this.images();
      const pages = this.bookletPages();
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver?.disconnect();
        this.resizeObserver = new ResizeObserver(() => this.checkOverflow());
        for (const ref of pages) {
          this.resizeObserver.observe(ref.nativeElement);
          // Cells are fixed-size; a late web font reflows only the text inside them.
          const text = ref.nativeElement.querySelector<HTMLElement>('.booklet-text');
          if (text) this.resizeObserver.observe(text);
        }
      }
      this.checkOverflow();
    });

    this.destroyRef.onDestroy(() => this.resizeObserver?.disconnect());

    void document.fonts?.ready.then(() => {
      if (!this.destroyRef.destroyed) this.checkOverflow();
    });
    // `fonts.ready` can resolve before a lazily requested font starts loading.
    const fontsLoaded = () => this.checkOverflow();
    document.fonts?.addEventListener?.('loadingdone', fontsLoaded);
    this.destroyRef.onDestroy(() =>
      document.fonts?.removeEventListener?.('loadingdone', fontsLoaded),
    );
  }

  protected textFor(text: string): string {
    return formatStoryText(text, this.story().style.letterCase);
  }

  protected visibleSymbols(
    symbolIds: readonly string[],
  ): { id: string; src: string; alt: string }[] {
    const images = this.images();
    const labels = this.labels();
    return symbolIds
      .filter((id) => !!id && !!images[id])
      .map((id) => ({ id, src: images[id], alt: labels[id] ?? '' }));
  }

  checkOverflow(): void {
    const overflow: number[] = [];
    for (const ref of this.bookletPages()) {
      const cell = ref.nativeElement;
      const pageNumber = Number(cell.dataset['page']);
      if (!Number.isFinite(pageNumber) || !cell.clientHeight || !cell.clientWidth) continue;
      const text = cell.querySelector<HTMLElement>('.booklet-text');
      const style = getComputedStyle(cell);
      const padBottom = parseFloat(style.paddingBottom) || 0;
      const borderBottom = parseFloat(style.borderBottomWidth) || 0;
      const cellOverflows =
        cell.scrollHeight > cell.clientHeight + 1 || cell.scrollWidth > cell.clientWidth + 1;
      let textPushesPastContent = false;
      if (text) {
        const cellRect = cell.getBoundingClientRect();
        const textRect = text.getBoundingClientRect();
        if (cellRect.height > 0 && textRect.height > 0 && cell.offsetHeight > 0) {
          const scale = cellRect.height / cell.offsetHeight;
          const contentBottom = cellRect.bottom - (borderBottom + padBottom) * scale;
          textPushesPastContent = (textRect.bottom - contentBottom) / scale > 2;
        } else {
          textPushesPastContent =
            text.offsetTop + text.offsetHeight > cell.clientHeight - padBottom + 2;
        }
      }
      const textOverflows =
        !!text &&
        (text.scrollHeight > text.clientHeight + 1 ||
          text.scrollWidth > text.clientWidth + 1 ||
          textPushesPastContent);
      if (cellOverflows || textOverflows) {
        overflow.push(pageNumber);
      }
    }
    const previous = this.overflowingPages();
    if (
      overflow.length !== previous.length ||
      overflow.some((value, index) => value !== previous[index])
    ) {
      this.overflowingPages.set(overflow);
    }
  }
}
