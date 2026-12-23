import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import { SettingsService } from '../../core/services/settings.service';
import { PrintHint } from '../boards/print-hint/print-hint';
import { StoryLoadState } from './story-load-state';
import { STORY_PAGES_PER_SHEET, type StoryPagesPerSheet } from './story-pages';
import { StorySession } from './story-session';
import { StorySheets } from './story-sheets';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';

@Component({
  selector: 'app-story-print-page',
  imports: [PrintHint, RouterLink, StoryLoadState, StorySheets],
  providers: [StorySession],
  templateUrl: './story-print-page.html',
  styleUrl: './story-print-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StoryPrintPage {
  readonly session = inject(StorySession);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sheets = viewChild(StorySheets);

  protected readonly perSheetOptions = STORY_PAGES_PER_SHEET;
  protected readonly perSheet = signal<StoryPagesPerSheet>(2);
  protected readonly cutLines = signal(true);
  protected readonly attribution = signal<string | undefined>(undefined);
  protected readonly overflowingPages = computed(() => this.sheets()?.overflowingPages() ?? []);
  protected readonly totalPages = computed(() => this.session.story()?.pages.length ?? 0);

  constructor() {
    fitPaperToScreen();
    inject(SettingsService)
      .load()
      .then((settings) => this.attribution.set(settings.attributionText))
      .catch(() => this.attribution.set(ARASAAC_ATTRIBUTION));
  }

  protected setPerSheet(value: string): void {
    const parsed = Number(value);
    if (parsed === 1 || parsed === 2 || parsed === 4) {
      this.perSheet.set(parsed);
    }
  }

  protected checkOverflow(): void {
    this.sheets()?.checkOverflow();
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
