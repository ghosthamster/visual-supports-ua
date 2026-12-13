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
  viewChildren,
} from '@angular/core';
import { NavigationStart, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { LetterCase, Story, StoryFontSize, SymbolRecord } from '../../core/models';
import { recordingIdsOf } from '../../core/recording';
import { RecordingRepository } from '../../core/services/recording-repository';
import { StoryRepository } from '../../core/services/story-repository';
import { VoiceRecorder } from '../recording/voice-recorder';
import { SymbolPicker } from '../symbols/symbol-picker';
import { StoryLoadState } from './story-load-state';
import {
  addStoryPage,
  MAX_STORY_PAGE_TEXT_LENGTH,
  MAX_STORY_PAGES,
  MIN_STORY_PAGES,
  moveStoryPage,
  removeStoryPage,
  setPageRecording,
  setPageSymbol,
  setPageText,
} from './story-pages';
import { StorySession } from './story-session';

interface PickTarget {
  pageIndex: number;
  slotIndex: 0 | 1;
}

@Component({
  selector: 'app-story-editor-page',
  imports: [RouterLink, StoryLoadState, SymbolPicker, VoiceRecorder],
  providers: [StorySession],
  templateUrl: './story-editor-page.html',
  styleUrl: './story-editor-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown)': 'onKey($event)',
    '(window:pagehide)': 'session.flush()',
    '(document:visibilitychange)': 'onVisibilityChange()',
    '(window:beforeunload)': 'guardUnload($event)',
  },
})
export class StoryEditorPage {
  readonly session = inject(StorySession);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private navigationGeneration = 0;
  private readonly trackNavigation = this.router.events
    .pipe(takeUntilDestroyed())
    .subscribe((event) => {
      if (event instanceof NavigationStart) this.navigationGeneration++;
    });
  private readonly repository = inject(StoryRepository);
  private readonly recordings = inject(RecordingRepository);
  private readonly injector = inject(Injector);
  private readonly picker = viewChild.required(SymbolPicker);
  private readonly pageCards = viewChildren<ElementRef<HTMLElement>>('pageCard');
  private readonly recorders = viewChildren(VoiceRecorder);
  /** Clips still being stored after «Зупинити»; saving and leaving wait for them. */
  private pendingStores(): Promise<void>[] {
    return this.recorders().flatMap((recorder) => recorder.pendingStore() ?? []);
  }
  /** A recording is running or being stored: pages must not move under it. */
  protected readonly recordingBusy = computed(() =>
    this.recorders().some((recorder) => recorder.busy()),
  );
  /** Every clip made while this story is open; unsaved ones are deleted when it closes. */
  private readonly made = new Set<string>();
  /** Clips any undo step could bring back; kept by saves and cleaned up when the story closes. */
  private readonly undoable = new Set<string>();

  protected readonly minPages = MIN_STORY_PAGES;
  protected readonly maxPages = MAX_STORY_PAGES;
  protected readonly maxPageTextLength = MAX_STORY_PAGE_TEXT_LENGTH;

  protected readonly fontSizes: readonly { value: StoryFontSize; label: string }[] = [
    { value: 'M', label: 'Середній' },
    { value: 'L', label: 'Великий' },
    { value: 'XL', label: 'Дуже великий' },
  ];

  protected readonly letterCases: readonly { value: LetterCase; label: string }[] = [
    { value: 'asTyped', label: 'Як написано' },
    { value: 'upper', label: 'ВЕЛИКІ' },
    { value: 'lower', label: 'малі' },
  ];

  private lastTyping?: { field: string; at: number };
  private readonly pickTarget = signal<PickTarget>({ pageIndex: 0, slotIndex: 0 });

  protected readonly announcement = signal('');
  protected readonly copying = signal(false);
  protected readonly copyError = signal(false);
  protected readonly history = linkedSignal<Story[]>(() => {
    this.session.revision();
    return [];
  });

  constructor() {
    // An undo step may bring back a page whose clip a save would otherwise have deleted.
    this.session.keepRecordings = () => this.undoable;
    effect(() => {
      // A new story or a reload from the stored one: the previous session's clips are settled.
      this.session.revision();
      untracked(() => this.releaseRecordings());
    });
    inject(DestroyRef).onDestroy(() => this.releaseRecordings());
  }

  /** Waits for every clip that is still being stored, including ones that start meanwhile. */
  private async drainStores(): Promise<void> {
    const waited = new Set<Promise<void>>();
    for (;;) {
      const fresh = this.pendingStores().filter((store) => !waited.has(store));
      if (!fresh.length) return;
      for (const store of fresh) waited.add(store);
      await Promise.allSettled(fresh);
    }
  }

  async canLeave(): Promise<boolean> {
    await this.drainStores();
    return this.session.canLeave();
  }

  protected guardUnload(event: BeforeUnloadEvent): void {
    if (this.pendingStores().length) event.preventDefault();
    this.session.guardUnload(event);
  }

  /**
   * Leaving the story (or opening another): clips made here that no saved story uses, and those
   * only an undo step could restore, are deleted once the last save is through. Clips that any
   * board, scale or story still refers to are never touched.
   */
  private releaseRecordings(): void {
    const ids = [...this.made, ...this.undoable];
    this.made.clear();
    this.undoable.clear();
    if (!ids.length) return;
    void this.session
      .flush()
      .catch(() => false)
      .then(() => this.recordings.deleteUnreferenced(ids))
      .catch(() => undefined);
  }

  protected onRecorded(pageIndex: number, id: string): void {
    this.made.add(id);
    const story = this.session.story();
    if (!story || pageIndex >= story.pages.length) return;
    this.change(
      { ...story, pages: setPageRecording(story.pages, pageIndex, id) },
      undefined,
      undefined,
      0,
    );
    this.announcement.set(`Запис голосу для сторінки ${pageIndex + 1} збережено.`);
  }

  protected onRecordingRemoved(pageIndex: number): void {
    const story = this.session.story();
    if (!story || pageIndex >= story.pages.length) return;
    this.change(
      { ...story, pages: setPageRecording(story.pages, pageIndex, undefined) },
      undefined,
      undefined,
      0,
    );
    this.announcement.set(`Запис голосу сторінки ${pageIndex + 1} видалено.`);
  }

  protected setAutoRead(autoRead: boolean): void {
    const story = this.session.story();
    if (!story || (story.autoRead === true) === autoRead) return;
    this.change({ ...story, autoRead });
    this.announcement.set(
      autoRead
        ? 'Сторінки читатимуться вголос автоматично.'
        : 'Автоматичне читання вголос вимкнено.',
    );
  }

  protected onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') void this.session.flush();
    else if (document.visibilityState === 'visible') void this.session.checkForChanges();
  }

  protected onKey(event: KeyboardEvent): void {
    if (
      !(event.ctrlKey || event.metaKey) ||
      event.key.toLowerCase() !== 'z' ||
      event.shiftKey ||
      event.defaultPrevented ||
      (event.target instanceof Element &&
        event.target.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), app-symbol-picker',
        ))
    ) {
      return;
    }
    if (this.history().length && !this.recordingBusy()) {
      event.preventDefault();
      this.undo();
    }
  }

  protected undo(): void {
    const previous = this.history().at(-1);
    if (!previous || this.recordingBusy()) return;
    this.lastTyping = undefined;
    this.history.update((entries) => entries.slice(0, -1));
    this.session.change(previous, 500);
  }

  protected rename(value: string): void {
    const story = this.session.story();
    if (!story || !value.trim()) return;
    this.change({ ...story, title: value }, 'title');
  }

  protected setFontSize(fontSize: StoryFontSize): void {
    const story = this.session.story();
    if (!story || story.style.fontSize === fontSize) return;
    this.change({ ...story, style: { ...story.style, fontSize } });
  }

  protected setLetterCase(letterCase: LetterCase): void {
    const story = this.session.story();
    if (!story || story.style.letterCase === letterCase) return;
    this.change({ ...story, style: { ...story.style, letterCase } });
  }

  protected updateText(pageIndex: number, text: string): void {
    const story = this.session.story();
    if (!story) return;
    this.change(
      { ...story, pages: setPageText(story.pages, pageIndex, text) },
      `text:${pageIndex}`,
    );
  }

  protected openPicker(pageIndex: number, slotIndex: 0 | 1): void {
    this.pickTarget.set({ pageIndex, slotIndex });
    void this.picker().open();
  }

  protected assignSymbol(record: SymbolRecord): void {
    const story = this.session.story();
    if (!story) return;
    const { pageIndex, slotIndex } = this.pickTarget();
    const pages = setPageSymbol(story.pages, pageIndex, slotIndex, record.id);
    this.change({ ...story, pages }, undefined, record);
    this.announcement.set(`Картинку «${record.labelUk}» додано на сторінку ${pageIndex + 1}.`);
  }

  protected clearSymbol(pageIndex: number, slotIndex: 0 | 1): void {
    const story = this.session.story();
    if (!story) return;
    const pages = setPageSymbol(story.pages, pageIndex, slotIndex, null);
    this.change({ ...story, pages });
    this.announcement.set(`Картинку прибрано зі сторінки ${pageIndex + 1}.`);
  }

  protected addPage(afterIndex?: number): void {
    const story = this.session.story();
    if (!story || story.pages.length >= MAX_STORY_PAGES) return;
    const pages = addStoryPage(story.pages, afterIndex);
    const createdIndex = afterIndex === undefined ? pages.length - 1 : afterIndex + 1;
    this.change({ ...story, pages });
    this.announcement.set(`Додано сторінку ${createdIndex + 1}.`);
    afterNextRender(
      () => {
        const card = this.pageCards()[createdIndex]?.nativeElement;
        card?.querySelector<HTMLTextAreaElement>('textarea')?.focus();
      },
      { injector: this.injector },
    );
  }

  protected movePage(index: number, delta: -1 | 1): void {
    const story = this.session.story();
    if (!story) return;
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= story.pages.length) return;
    const pages = moveStoryPage(story.pages, index, delta);
    this.change({ ...story, pages });
    this.announcement.set(`Сторінку переміщено на позицію ${targetIndex + 1} з ${pages.length}.`);
    afterNextRender(
      () => {
        const card = this.pageCards()[targetIndex]?.nativeElement;
        const selector = delta < 0 ? '.move-up' : '.move-down';
        const fallback = delta < 0 ? '.move-down' : '.move-up';
        const btn = card?.querySelector<HTMLButtonElement>(selector);
        if (btn && !btn.disabled) btn.focus();
        else card?.querySelector<HTMLButtonElement>(fallback)?.focus();
      },
      { injector: this.injector },
    );
  }

  protected removePage(index: number): void {
    const story = this.session.story();
    if (!story || story.pages.length <= MIN_STORY_PAGES) return;
    const pages = removeStoryPage(story.pages, index);
    this.change({ ...story, pages });
    this.announcement.set(`Сторінку ${index + 1} видалено.`);
    const focusIndex = Math.max(0, index - 1);
    afterNextRender(
      () => {
        const card = this.pageCards()[focusIndex]?.nativeElement;
        card?.querySelector<HTMLTextAreaElement>('textarea')?.focus();
      },
      { injector: this.injector },
    );
  }

  protected async duplicate(): Promise<void> {
    this.copying.set(true);
    this.copyError.set(false);
    try {
      await this.drainStores();
      const story = this.session.story()!;
      const navGen = this.navigationGeneration;
      if (!(await this.session.flush())) return;
      const copy = await this.repository.duplicate(story.id);
      if (
        !this.destroyRef.destroyed &&
        this.navigationGeneration === navGen &&
        this.session.story()?.id === story.id
      ) {
        await this.router.navigate(['/stories', copy.id, 'edit']);
      }
    } catch {
      this.copyError.set(true);
    } finally {
      this.copying.set(false);
    }
  }

  private change(next: Story, field?: string, picked?: SymbolRecord, debounce = 500): void {
    const current = this.session.story()!;
    for (const id of recordingIdsOf(current.pages)) this.undoable.add(id);
    const now = Date.now();
    if (
      !field ||
      !this.history().length ||
      this.lastTyping?.field !== field ||
      now - this.lastTyping.at >= 1000
    ) {
      this.history.update((entries) => [...entries.slice(-19), current]);
    }
    this.lastTyping = field ? { field, at: now } : undefined;
    this.session.change(next, debounce, picked);
  }
}
