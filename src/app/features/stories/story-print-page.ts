import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChildren,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import { SettingsService } from '../../core/services/settings.service';
import { PrintSheet } from '../boards';
import { StoryLoadState } from './story-load-state';
import {
  formatStoryText,
  paginateStory,
  STORY_PAGES_PER_SHEET,
  type StoryPagesPerSheet,
} from './story-pages';
import { StorySession } from './story-session';

@Component({
  selector: 'app-story-print-page',
  imports: [PrintSheet, RouterLink, StoryLoadState],
  providers: [StorySession],
  templateUrl: './story-print-page.html',
  styleUrl: './story-print-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:resize)': 'checkOverflow()',
  },
})
export class StoryPrintPage {
  readonly session = inject(StorySession);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly bookletPages = viewChildren<ElementRef<HTMLElement>>('bookletPage');
  private resizeObserver?: ResizeObserver;

  protected readonly perSheetOptions = STORY_PAGES_PER_SHEET;
  protected readonly perSheet = signal<StoryPagesPerSheet>(2);
  protected readonly cutLines = signal(true);
  protected readonly attribution = signal<string | undefined>(undefined);
  protected readonly overflowingPages = signal<number[]>([]);
  protected readonly overflowingSet = computed(() => new Set(this.overflowingPages()));

  protected readonly sheets = computed(() => {
    const story = this.session.story();
    if (!story) return [];
    return paginateStory(story.pages, this.perSheet());
  });

  protected readonly totalPages = computed(() => this.session.story()?.pages.length ?? 0);

  constructor() {
    inject(SettingsService)
      .load()
      .then((settings) => this.attribution.set(settings.attributionText))
      .catch(() => this.attribution.set(ARASAAC_ATTRIBUTION));

    afterRenderEffect(() => {
      this.sheets();
      this.perSheet();
      this.cutLines();
      this.attribution();
      this.session.images();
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

  protected setPerSheet(value: string): void {
    const parsed = Number(value);
    if (parsed === 1 || parsed === 2 || parsed === 4) {
      this.perSheet.set(parsed);
    }
  }

  protected textFor(text: string): string {
    const story = this.session.story();
    return story ? formatStoryText(text, story.style.letterCase) : text;
  }

  protected visibleSymbols(
    symbolIds: readonly string[],
  ): { id: string; src: string; alt: string }[] {
    const images = this.session.images();
    const labels = this.session.labels();
    return symbolIds
      .filter((id) => !!id && !this.session.missing(id) && !!images[id])
      .map((id) => ({ id, src: images[id], alt: labels[id] ?? '' }));
  }

  protected checkOverflow(): void {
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

  protected async print(): Promise<void> {
    const images = this.element.nativeElement.querySelectorAll('img');
    await Promise.allSettled([
      document.fonts?.ready,
      ...Array.from(images, (image) => image.decode?.()),
    ]);
    if (this.destroyRef.destroyed) return;
    const warned = this.overflowingPages().length > 0;
    this.checkOverflow();
    // Overflow found only now (e.g. after fonts loaded): show the warning first instead of
    // printing silently clipped text. A second click prints anyway.
    if (this.overflowingPages().length > 0 && !warned) return;
    window.print();
  }
}
