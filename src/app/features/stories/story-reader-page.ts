import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ShowBoard } from '../boards';
import { StoryLoadState } from './story-load-state';
import { formatStoryText } from './story-pages';
import { StorySession } from './story-session';

const SWIPE_THRESHOLD_PX = 50;

@Component({
  selector: 'app-story-reader-page',
  imports: [RouterLink, ShowBoard, StoryLoadState],
  providers: [StorySession],
  templateUrl: './story-reader-page.html',
  styleUrl: './story-reader-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export class StoryReaderPage {
  readonly session = inject(StorySession);
  private readonly injector = inject(Injector);
  private readonly endTitle = viewChild<ElementRef<HTMLElement>>('endTitle');

  protected readonly currentPage = linkedSignal<number>(() => {
    this.session.revision();
    return 0;
  });

  protected readonly finished = linkedSignal<boolean>(() => {
    this.session.revision();
    return false;
  });

  protected readonly totalPages = computed(() => this.session.story()?.pages.length ?? 0);

  protected readonly activePage = computed(() => {
    const story = this.session.story();
    if (!story || this.finished()) return undefined;
    const index = Math.min(this.currentPage(), Math.max(0, story.pages.length - 1));
    return story.pages[index];
  });

  protected readonly visibleSymbols = computed(() => {
    const page = this.activePage();
    if (!page) return [];
    const images = this.session.images();
    const labels = this.session.labels();
    return page.symbolIds
      .filter((id) => !!id && !this.session.missing(id) && !!images[id])
      .map((id) => ({ id, src: images[id], alt: labels[id] ?? '' }));
  });

  protected readonly pageText = computed(() => {
    const story = this.session.story();
    const page = this.activePage();
    if (!story || !page) return '';
    return formatStoryText(page.text, story.style.letterCase);
  });

  protected readonly liveStatus = signal('');

  private swipeStart?: { id: number; x: number; y: number };

  next(): void {
    const total = this.totalPages();
    if (!total || this.finished()) return;
    if (this.currentPage() < total - 1) {
      const nextIndex = this.currentPage() + 1;
      this.currentPage.set(nextIndex);
      this.liveStatus.set(`Сторінка ${nextIndex + 1} з ${total}`);
    } else {
      this.finished.set(true);
      this.liveStatus.set('Історію прочитано!');
      afterNextRender(
        () => this.endTitle()?.nativeElement.focus(),
        { injector: this.injector },
      );
    }
  }

  prev(): void {
    const total = this.totalPages();
    if (!total) return;
    if (this.finished()) {
      this.finished.set(false);
      this.currentPage.set(total - 1);
      this.liveStatus.set(`Сторінка ${total} з ${total}`);
      return;
    }
    if (this.currentPage() > 0) {
      const prevIndex = this.currentPage() - 1;
      this.currentPage.set(prevIndex);
      this.liveStatus.set(`Сторінка ${prevIndex + 1} з ${total}`);
    }
  }

  goTo(index: number): void {
    const total = this.totalPages();
    if (index < 0 || index >= total) return;
    this.finished.set(false);
    this.currentPage.set(index);
    this.liveStatus.set(`Сторінка ${index + 1} з ${total}`);
  }

  restart(): void {
    this.finished.set(false);
    this.currentPage.set(0);
    const total = this.totalPages();
    this.liveStatus.set(total ? `Сторінка 1 з ${total}` : '');
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (!this.session.story() || event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case 'ArrowRight':
      case 'PageDown':
        event.preventDefault();
        this.next();
        break;
      case 'ArrowLeft':
      case 'PageUp':
        event.preventDefault();
        this.prev();
        break;
      case 'Home':
        event.preventDefault();
        this.goTo(0);
        break;
      case 'End':
        if (this.totalPages() > 0) {
          event.preventDefault();
          this.goTo(this.totalPages() - 1);
        }
        break;
    }
  }

  protected onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    this.swipeStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }

  protected onPointerUp(event: PointerEvent): void {
    const start = this.swipeStart;
    if (!start || start.id !== event.pointerId) return;
    this.swipeStart = undefined;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0) this.next();
      else this.prev();
    }
  }

  protected onPointerCancel(): void {
    this.swipeStart = undefined;
  }
}
