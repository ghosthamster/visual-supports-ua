import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
} from '@angular/core';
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
  imports: [PrintSheet, StoryLoadState],
  providers: [StorySession],
  templateUrl: './story-print-page.html',
  styleUrl: './story-print-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StoryPrintPage {
  readonly session = inject(StorySession);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly perSheetOptions = STORY_PAGES_PER_SHEET;
  protected readonly perSheet = signal<StoryPagesPerSheet>(2);
  protected readonly cutLines = signal(true);
  protected readonly attribution = signal<string | undefined>(undefined);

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

  protected visibleSymbols(symbolIds: readonly string[]): { id: string; src: string; alt: string }[] {
    const images = this.session.images();
    const labels = this.session.labels();
    return symbolIds
      .filter((id) => !!id && !this.session.missing(id) && !!images[id])
      .map((id) => ({ id, src: images[id], alt: labels[id] ?? '' }));
  }

  protected async print(): Promise<void> {
    const images = this.element.nativeElement.querySelectorAll('img');
    await Promise.allSettled([
      document.fonts?.ready,
      ...Array.from(images, (image) => image.decode?.()),
    ]);
    if (!this.destroyRef.destroyed) window.print();
  }
}
