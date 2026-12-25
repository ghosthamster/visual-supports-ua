import { focusOwnCopy } from '../../core/own-copy-focus';
import { RowDeleteGuard } from '../../core/removal-focus';
import {
  afterNextRender,
  afterRenderEffect,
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
  viewChild,
  viewChildren,
} from '@angular/core';
import { NavigationStart, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { LetterCase, Story, StoryFontSize, SymbolRecord } from '../../core/models';
import { MAX_RECORDING_MS, recordingIdsOf } from '../../core/recording';
import { StoryRepository } from '../../core/services/story-repository';
import { FRAGMENT_QUESTION, VoiceRecorder } from '../recording/voice-recorder';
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
import { announceText, clearAnnouncement } from '../../core/announce';
import { StorySession } from './story-session';
import { liveQuerySignal } from '../../core/live-query-signal';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { type CopiesFor, copyMadeText, CopyForDialog } from '../child-profile/copy-for-dialog';
import { ProfileField, withChild } from '../child-profile/profile-field';
import { ShareDialog } from '../share/share-dialog';

interface PickTarget {
  pageIndex: number;
  slotIndex: 0 | 1;
}

@Component({
  selector: 'app-story-editor-page',
  imports: [
    CopyForDialog,
    ProfileField,
    RouterLink,
    StoryLoadState,
    ShareDialog,
    SymbolPicker,
    VoiceRecorder,
  ],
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
  private readonly injector = inject(Injector);
  private readonly profilesQuery = liveQuerySignal(inject(ChildProfileRepository).profiles, {
    fallback: [],
  });
  protected readonly profiles = computed(() => this.profilesQuery.value() ?? []);
  private readonly copyFor = viewChild(CopyForDialog);
  private readonly copyButton = viewChild<ElementRef<HTMLButtonElement>>('copyButton');
  private readonly profileField = viewChild(ProfileField);
  /** A copy being opened: its child gets the focus, which the page of the original has lost. */
  private readonly openedCopy = signal('');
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
  protected readonly minPages = MIN_STORY_PAGES;
  protected readonly maxPages = MAX_STORY_PAGES;
  protected readonly maxRecordingSeconds = MAX_RECORDING_MS / 1000;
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

  /** The title field is empty: that is not saved, and the last title comes back on leaving it. */
  protected readonly titleEmpty = signal(false);
  protected readonly announcement = signal('');
  protected readonly copying = signal(false);
  protected readonly copyError = signal(false);
  /** Several copies were made: the page stays with the original and says so. */
  protected readonly copiesMade = signal('');
  protected readonly history = linkedSignal<Story[]>(() => {
    this.session.revision();
    return [];
  });

  constructor() {
    focusOwnCopy('#story-title');
    afterRenderEffect(() => {
      const field = this.profileField();
      if (!field || !this.openedCopy() || this.session.story()?.id !== this.openedCopy()) return;
      this.openedCopy.set('');
      const { activeElement, body } = document;
      if (!activeElement || activeElement === body) field.focus();
    });
    this.session.recordingBusy = this.recordingBusy;
    // Release audio once it has fallen out of the bounded undo history and the save has settled.
    effect(() => {
      if (this.session.status() !== 'saved') return;
      const drafts = this.session.recordingDrafts();
      const history = this.history();
      const story = this.session.story();
      if (!drafts.size || !story) return;
      const retained = new Set([...history, story].flatMap((item) => recordingIdsOf(item.pages)));
      for (const id of drafts.keys()) {
        if (!retained.has(id)) drafts.delete(id);
      }
    });
  }

  /** A clip may finish while the previous story save is in flight. Recheck both before leaving. */
  private async saveWithRecordings(leaving: boolean): Promise<boolean> {
    const waited = new Set<Promise<void>>();
    const fresh = () => this.pendingStores().filter((store) => !waited.has(store));
    for (;;) {
      const stores = fresh();
      if (stores.length) {
        for (const store of stores) waited.add(store);
        await Promise.allSettled(stores);
        continue;
      }
      const saved = await (leaving ? this.session.canLeave() : this.session.flush());
      if (!saved || this.destroyRef.destroyed) return false;
      if (!fresh().length && this.session.status() !== 'saving') return true;
    }
  }

  private hasFragment(): boolean {
    return this.recorders().some((recorder) => !!recorder.fragment());
  }

  async canLeave(): Promise<boolean> {
    if (!(await this.saveWithRecordings(true))) return false;
    // Checked last: a recording that was just stopped can turn out to be interrupted.
    return !this.hasFragment() || confirm(FRAGMENT_QUESTION);
  }

  protected guardUnload(event: BeforeUnloadEvent): void {
    if (this.pendingStores().length || this.hasFragment()) event.preventDefault();
    this.session.guardUnload(event);
  }

  protected onRecorded(pageIndex: number, id: string): void {
    const story = this.session.story();
    if (!story || pageIndex >= story.pages.length) return;
    this.change(
      { ...story, pages: setPageRecording(story.pages, pageIndex, id) },
      undefined,
      undefined,
      0,
    );
    this.announcement.set(`До сторінки ${pageIndex + 1} додано запис голосу.`);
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
    this.announcement.set(`Зі сторінки ${pageIndex + 1} видалено запис голосу.`);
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
    this.titleEmpty.set(!value.trim());
    const story = this.session.story();
    if (!story || !value.trim()) return;
    this.change({ ...story, title: value }, 'title');
  }

  protected setChild(id?: string): void {
    this.change(withChild(this.session.story()!, id));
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

  private readonly rowDeleteGuard = new RowDeleteGuard();

  /** A second delete within 350 ms is ignored: the next page would slide under the pointer. */
  protected removePage(index: number, event?: Event): void {
    if (event && !this.rowDeleteGuard.allow(event)) return;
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

  /** With child profiles the copy may be for another child; without them it is made at once. */
  protected startCopy(): void {
    const copyFor = this.copyFor();
    if (copyFor) copyFor.open();
    else void this.duplicate();
  }

  protected async duplicate(copiesFor?: CopiesFor): Promise<void> {
    this.copying.set(true);
    this.copyError.set(false);
    clearAnnouncement(this.copiesMade);
    try {
      const story = this.session.story();
      const navGen = this.navigationGeneration;
      if (!story || !(await this.saveWithRecordings(false))) return;
      const stillHere = () =>
        !this.destroyRef.destroyed &&
        this.navigationGeneration === navGen &&
        this.session.story()?.id === story.id;
      if (!stillHere()) return;
      const copies = await this.repository.duplicateForEach(story.id, copiesFor ?? [undefined]);
      if (!stillHere()) return;
      if (copies.length > 1) {
        const text = copyMadeText('історії', story, this.profiles(), copiesFor);
        announceText(this.copiesMade, text);
        return;
      }
      this.openedCopy.set(copies[0].id);
      await this.router.navigate(['/stories', copies[0].id, 'edit']);
    } catch {
      this.copyError.set(true);
    } finally {
      this.copying.set(false);
      this.keepCopyFocus();
    }
  }

  /** The button that was pressed was disabled for a moment, and lost the focus with that. */
  private keepCopyFocus(): void {
    if (this.destroyRef.destroyed || this.openedCopy()) return;
    afterNextRender(
      () => {
        if (document.activeElement === document.body) this.copyButton()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  private change(next: Story, field?: string, picked?: SymbolRecord, debounce = 500): void {
    const current = this.session.story()!;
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
