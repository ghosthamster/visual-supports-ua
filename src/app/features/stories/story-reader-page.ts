import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { recordingIdsOf } from '../../core/recording';
import { DictionaryAudioService } from '../../core/services/dictionary-audio.service';
import { RecordingRepository } from '../../core/services/recording-repository';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { ShowBoard } from '../boards';
import { RecordingClips } from '../recording/recording-clips';
import { StoryLoadState } from './story-load-state';
import { formatStoryText } from './story-pages';
import { StorySession } from './story-session';

const SWIPE_THRESHOLD_PX = 50;

@Component({
  selector: 'app-story-reader-page',
  imports: [RouterLink, ShowBoard, StoryLoadState],
  providers: [StorySession, UkSpeechService],
  templateUrl: './story-reader-page.html',
  styleUrl: './story-reader-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown)': 'onKeydown($event)',
    '(window:pagehide)': 'stopReading()',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
})
export class StoryReaderPage {
  readonly session = inject(StorySession);
  private readonly injector = inject(Injector);
  private readonly speech = inject(UkSpeechService);
  private readonly dictionary = inject(DictionaryAudioService);
  private readonly recordings = inject(RecordingRepository);
  /** The teacher's page recordings, preloaded when the story opens. */
  private readonly clips = new RecordingClips();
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

  /** Identifies the page on screen (empty on the end screen), so only a real page turn reads. */
  private readonly pageKey = computed(() => {
    const story = this.session.story();
    if (!story || this.finished() || !story.pages.length) return '';
    return `${story.id}:${Math.min(this.currentPage(), story.pages.length - 1)}`;
  });

  protected readonly soundEnabled = signal(true);
  protected readonly liveStatus = signal('');
  protected readonly canRead = computed(() => {
    const page = this.activePage();
    return !!page && (!!page.text.trim() || !!page.recordingId);
  });
  protected readonly silent = computed(() => {
    const page = this.activePage();
    if (!page) return false;
    // A successful clip on the previous page says nothing about this page's device voice.
    if (!this.speech.usingDevice()) {
      if (page.recordingId && !this.clips.missing(page.recordingId)) return false;
      if (this.dictionary.urlFor(page.text)) return false;
    }
    return !page.text.trim() || this.speech.unavailable() || !this.speech.ukVoices().length;
  });

  constructor() {
    effect(() => {
      const story = this.session.story();
      this.clips.load(this.recordings, story ? recordingIdsOf(story.pages) : []);
    });
    // Whatever page is shown, the speech of the previous one stops; with the setting on, the new
    // page is read as soon as it is turned to.
    effect(() => {
      const key = this.pageKey();
      const autoRead = untracked(() => this.session.story()?.autoRead === true);
      this.speech.stop();
      if (key && autoRead) untracked(() => this.read());
    });
    inject(DestroyRef).onDestroy(() => {
      this.speech.stop();
      this.clips.dispose();
    });
  }

  /** Reads the page that is shown: the teacher's recording first, then the voice files, then the device. */
  read(): void {
    const page = this.activePage();
    if (!page || !this.soundEnabled() || document.hidden) return;
    const text = page.text.trim();
    if (!text && !page.recordingId) return;
    this.speech.speak({ text, recording: this.clips.get(page.recordingId) });
  }

  protected changeSound(enabled: boolean): void {
    this.soundEnabled.set(enabled);
    this.speech.setEnabled(enabled);
  }

  protected onVisibilityChange(): void {
    if (document.hidden) this.stopReading();
  }

  protected stopReading(): void {
    this.speech.stop();
  }

  protected leave(): void {
    this.speech.stop();
    this.session.goBack();
  }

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
      afterNextRender(() => this.endTitle()?.nativeElement.focus(), { injector: this.injector });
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
    // A swipe starting on a button can also synthesize a click, reading or advancing twice.
    if (event.target instanceof Element && event.target.closest('button, a')) return;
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
