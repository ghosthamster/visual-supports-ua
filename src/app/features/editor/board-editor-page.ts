import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  Injector,
  inject,
  linkedSignal,
  signal,
  viewChild,
  viewChildren,
  ViewEncapsulation,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { focusOwnCopy } from '../../core/own-copy-focus';
import type { Board, BoardItem, SymbolRecord } from '../../core/models';
import {
  CANCELLED_WORD,
  cancelStep,
  hasPlanChange,
  isCancelled,
  isReplacement,
  MAX_SCHEDULE_CARDS,
  MIN_SCHEDULE_CARDS,
  moveStep,
  placeStep,
  removeStep,
  restoreStep,
  stepBlock,
  tidyPlan,
  usualPlan,
} from '../../core/plan-change';
import { boardRecordingIds, MAX_RECORDING_MS, withoutRecording } from '../../core/recording';
import {
  copyDay,
  DAY_NAMES,
  MAX_DAY_CARDS,
  MAX_DAY_NOTE,
  replaceDay,
  resizeWeek,
  weekColumns,
} from '../../core/week';
import { BoardRepository } from '../../core/services/board-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import {
  BoardStyleControls,
  BoardView,
  computeBoardPrintLayout,
  createEmptyBoardItem,
  DEFAULT_FIRST_THEN_COLORS,
  DEFAULT_FIRST_THEN_HEADINGS,
  resolveItemLabel,
  type TokenSymbolOption,
} from '../boards';
import { VoiceIcon } from '../boards/voice-icon';
import { FRAGMENT_QUESTION, VoiceRecorder } from '../recording/voice-recorder';
import { ShareDialog } from '../share/share-dialog';
import { MissingPicturesNote } from '../boards/missing-pictures';
import { SymbolPicker } from '../symbols/symbol-picker';
import { announceText, clearAnnouncement } from '../../core/announce';
import { emptyCardsNote } from '../boards/empty-cards';
import { liveQuerySignal } from '../../core/live-query-signal';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { type CopiesFor, copyMadeText, CopyForDialog } from '../child-profile/copy-for-dialog';
import { ProfileField, withChild } from '../child-profile/profile-field';
import { BoardLoadState } from './board-load-state';
import { BoardSession } from './board-session';

type Target = number | 'reward';
const limits = {
  firstThen: [2, 3],
  schedule: [MIN_SCHEDULE_CARDS, MAX_SCHEDULE_CARDS],
  week: [0, MAX_DAY_CARDS],
  choice: [2, 4],
  token: [0, 0], // Tokens are resized in sets of 3, 5 or 10 by BoardStyleControls.
};

@Component({
  selector: 'app-board-editor-page',
  imports: [
    CopyForDialog,
    ProfileField,
    BoardLoadState,
    BoardStyleControls,
    BoardView,
    MissingPicturesNote,
    SymbolPicker,
    RouterLink,
    NgTemplateOutlet,
    ShareDialog,
    VoiceIcon,
    VoiceRecorder,
  ],
  providers: [BoardSession],
  templateUrl: './board-editor-page.html',
  styleUrls: ['./board-editor-page.scss', './board-empty-cards.scss'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown)': 'onKey($event)',
    '(document:keydown.escape)': 'onEscape($event)',
    '(document:click)': 'onDocumentClick($event)',
    '(window:pagehide)': 'session.flush()',
    '(document:visibilitychange)': 'onVisibilityChange()',
    '(window:beforeunload)': 'guardUnload($event)',
  },
})
export class BoardEditorPage {
  readonly session = inject(BoardSession);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly repository = inject(BoardRepository);
  private readonly library = inject(SymbolLibraryService);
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
  private readonly boardType = computed(() => this.session.board()?.type);
  private readonly injector = inject(Injector);
  private readonly cards = viewChildren<ElementRef<HTMLButtonElement>>('card');
  private readonly addCard = viewChild<ElementRef<HTMLButtonElement>>('addCard');
  /** In the card's dialog, only while that is open: closing it frees the microphone. */
  protected readonly recorder = viewChild(VoiceRecorder);
  private readonly tools = viewChild<ElementRef<HTMLDialogElement>>('tools');
  private readonly undoButton = viewChild<ElementRef<HTMLButtonElement>>('undoButton');
  private readonly moreToggle = viewChild<ElementRef<HTMLButtonElement>>('moreToggle');
  private lastTyping?: { field: string; at: number };
  /** The title field is empty: that is not saved, and the last title comes back on leaving it. */
  protected readonly titleEmpty = signal(false);
  protected readonly moveStatus = signal('');
  protected readonly cardStatus = signal('');
  /** Why a card has lost its recording; shown until the next change. */
  protected readonly voiceNote = signal('');
  /** The card's dialog is open. */
  protected readonly editing = signal(false);
  protected readonly recordingBusy = computed(() => !!this.recorder()?.busy());
  protected readonly maxRecordingSeconds = MAX_RECORDING_MS / 1000;
  protected readonly history = linkedSignal<Board[]>(() => {
    this.session.revision();
    return [];
  });
  protected readonly compact = signal(false);
  /** On a phone the duplicate and share actions sit behind one «Ще дії» button. */
  protected readonly moreActions = signal(false);
  protected readonly tokenOptions = signal<TokenSymbolOption[]>([]);
  protected readonly copying = signal(false);
  protected readonly copyError = signal(false);
  /** Several copies were made: the page stays with the original and says so. */
  protected readonly copiesMade = signal('');
  protected readonly target = signal<Target>(0);
  protected readonly names = DAY_NAMES;
  protected readonly weekLengths = [5, 7] as const;
  protected readonly noteLimit = MAX_DAY_NOTE;
  protected readonly destinations = signal<number[]>([]);
  protected readonly day = this.session.day;
  protected readonly entries = computed(() => {
    const board = this.session.board();
    if (!board) return [];
    return board.type === 'week' ? weekColumns(board)[this.day()].items : board.items;
  });
  /** Show the first-step hint only while every card is empty. */
  protected readonly hasNoSymbols = computed(() => !this.entries().some((entry) => entry.symbolId));
  /** What the child would meet as a blank place, said before the board is shown. */
  protected readonly emptyNote = computed(() => {
    const board = this.session.preview();
    return board ? emptyCardsNote(board) : '';
  });
  /** Only a schedule and a week are plans that can change. */
  protected readonly isPlan = computed(() => ['schedule', 'week'].includes(this.boardType() ?? ''));
  protected readonly planChanged = computed(() => this.isPlan() && hasPlanChange(this.entries()));
  protected readonly isFull = computed(() => {
    const type = this.boardType();
    return !!type && this.entries().length >= limits[type][1];
  });
  /** The open card and what moves with it: a cancelled step and its replacement stay together. */
  protected readonly block = computed(() => stepBlock(this.entries(), +this.target()));
  /** The card that stands in for the open one, when that is cancelled. */
  protected readonly replacement = computed(() => {
    const next = +this.target() + 1;
    return isReplacement(this.entries(), next) ? this.entries()[next] : undefined;
  });
  /** The picker is open for a new step: in the stead of the card, or after it. */
  private readonly placing = signal<'instead' | 'after' | null>(null);
  protected readonly isCancelled = isCancelled;
  protected readonly cancelledWord = CANCELLED_WORD;
  protected readonly item = computed(() => {
    const board = this.session.board();
    const index = this.target();
    return index === 'reward' ? board?.reward : this.entries()[index];
  });
  protected readonly hint = computed(() => {
    const board = this.session.board();
    return board && computeBoardPrintLayout(board).hintUk;
  });
  protected readonly limits = limits;

  constructor() {
    focusOwnCopy();
    afterRenderEffect(() => {
      const field = this.profileField();
      if (!field || !this.openedCopy() || this.session.board()?.id !== this.openedCopy()) return;
      this.openedCopy.set('');
      const { activeElement, body } = document;
      if (!activeElement || activeElement === body) field.focus();
    });
    const media = window.matchMedia?.('(max-width: 64rem)');
    if (media) {
      const resize = () => this.compact.set(media.matches);
      resize();
      media.addEventListener('change', resize);
      this.destroyRef.onDestroy(() => media.removeEventListener('change', resize));
    }
    this.session.recordingBusy = this.recordingBusy;
    // Let go of audio that neither the board nor «Скасувати» can use any more.
    effect(() => {
      if (this.session.status() !== 'saved') return;
      const drafts = this.session.recordingDrafts();
      const history = this.history();
      const board = this.session.board();
      if (!drafts.size || !board) return;
      const retained = new Set([...history, board].flatMap(boardRecordingIds));
      for (const id of drafts.keys()) {
        if (!retained.has(id)) drafts.delete(id);
      }
    });
    effect(() => {
      if (this.boardType() === 'token') {
        void this.loadTokenOptions();
      }
    });
  }

  private async loadTokenOptions(): Promise<void> {
    const records = await this.library.all().catch(() => []);
    this.tokenOptions.set(records.map((record) => ({ id: record.id, label: record.labelUk })));
  }

  protected onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') void this.session.flush();
    else if (document.visibilityState === 'visible') void this.session.checkForChanges();
  }

  protected settingsChange(next: Board): void {
    const board = this.session.board()!;
    const heading = next.items.findIndex((entry, i) => entry.heading !== board.items[i]?.heading);
    const field =
      next.header !== board.header
        ? 'header'
        : next.items.length === board.items.length && heading >= 0
          ? `heading:${heading}`
          : undefined;
    this.change(next, field);
  }

  private change(next: Board, field?: string, picked?: SymbolRecord, debounce = 500): void {
    this.voiceNote.set('');
    const board = this.session.board()!;
    const now = Date.now();
    if (
      !field ||
      !this.history().length ||
      this.lastTyping?.field !== field ||
      now - this.lastTyping.at >= 1000
    ) {
      this.history.update((entries) => [...entries.slice(-19), board]);
    }
    this.lastTyping = field ? { field, at: now } : undefined;
    this.session.change(next, debounce, picked);
  }

  protected setChild(id?: string): void {
    this.change(withChild(this.session.board()!, id));
  }

  protected setWeekLength(length: 5 | 7): void {
    const board = this.session.board()!;
    if (board.days?.length === length) return;
    if (
      length === 5 &&
      board.days?.slice(5).some((d) => d.count || d.note) &&
      !window.confirm('Видалити картки й нотатки за суботу та неділю?')
    )
      return;
    this.change(resizeWeek(board, length));
  }

  protected setNote(note: string): void {
    const board = this.session.board()!;
    const days = board.days!.map((day, i) => (i === this.day() ? { ...day, note } : day));
    this.change({ ...board, days }, 'note:' + this.day());
  }

  protected toggleDestination(index: number): void {
    this.destinations.update((days) =>
      days.includes(index) ? days.filter((d) => d !== index) : [...days, index],
    );
  }

  protected copyCards(): void {
    this.change(copyDay(this.session.board()!, this.day(), this.destinations()));
    this.cardStatus.set('Картки скопійовано');
  }

  private changeItems(
    items: BoardItem[],
    field?: string,
    picked?: SymbolRecord,
    debounce?: number,
  ): void {
    const board = this.session.board()!;
    if (this.isPlan()) items = tidyPlan(items);
    this.change(
      board.type === 'week' ? replaceDay(board, this.day(), items) : { ...board, items },
      field,
      picked,
      debounce,
    );
  }

  protected rename(value: string): void {
    this.titleEmpty.set(!value.trim());
    if (value.trim()) this.change({ ...this.session.board()!, title: value }, 'title');
  }

  protected undo(): void {
    const previous = this.history().at(-1);
    if (!previous || this.recordingBusy()) return;
    this.voiceNote.set('');
    this.lastTyping = undefined;
    this.history.update((entries) => entries.slice(0, -1));
    const focused = document.activeElement;
    const card = this.cards().findIndex(({ nativeElement }) => nativeElement === focused);
    this.session.change(previous, 500);
    if (!focused || focused === document.body) return;
    // Ctrl+Z on a card or a control that goes away with the change.
    afterNextRender(
      () => {
        const { activeElement, body } = document;
        if (activeElement && activeElement !== body) return;
        const next = this.cards()[Math.min(card, this.cards().length - 1)] ?? this.undoButton();
        next?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected onEscape(event: Event): void {
    const tools = this.tools()?.nativeElement;
    // Before the browser's own Escape: it may close a dialog without asking a second time.
    if (tools?.open && !event.defaultPrevented) {
      void this.closeTools(tools, event);
      return;
    }
    if (
      event.defaultPrevented ||
      (event.target instanceof Element && event.target.closest('dialog[open]'))
    ) {
      return;
    }
    this.closeMore(true);
  }

  private closeMore(restoreFocus: boolean): void {
    if (!this.moreActions()) return;
    this.moreActions.set(false);
    if (restoreFocus) this.moreToggle()?.nativeElement.focus();
  }

  /** A click anywhere outside the toggle and the open menu closes it. */
  protected onDocumentClick(event: MouseEvent): void {
    if (!this.moreActions()) return;
    const target = event.target;
    if (target instanceof Element && target.closest('.more-toggle, #board-more-actions') !== null)
      return;
    const document = this.moreToggle()?.nativeElement.ownerDocument;
    const active = document?.activeElement;
    this.closeMore(
      !!active && (active === document?.body || !!active.closest('#board-more-actions')),
    );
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
    )
      return;
    if (this.history().length && !this.recordingBusy()) {
      event.preventDefault();
      this.undo();
    }
  }

  protected pick(target: Target): void {
    this.placing.set(null);
    this.target.set(target);
    void this.picker().open();
  }

  protected cancelStep(): void {
    this.changeItems(cancelStep(this.entries(), +this.target()));
    this.moveStatus.set('Крок скасовано. Дитина побачить його перекресленим.');
  }

  protected restoreStep(): void {
    const replaced = !!this.replacement();
    this.changeItems(
      restoreStep(this.entries(), +this.target(), limits[this.session.board()!.type][0]),
    );
    this.moveStatus.set(replaced ? 'Крок повернуто, заміну прибрано.' : 'Крок повернуто.');
  }

  /** Nothing changes until a picture is chosen. */
  protected pickStep(place: 'instead' | 'after'): void {
    this.pick(this.target());
    this.placing.set(place);
  }

  protected picked(record: SymbolRecord): void {
    const place = this.placing();
    if (!place) return this.assign(record);
    this.placing.set(null);
    const step = { ...createEmptyBoardItem(), symbolId: record.id };
    const { items, index } = placeStep(this.entries(), +this.target(), step, place === 'instead');
    this.changeItems(items, undefined, record);
    this.target.set(index);
    this.cardStatus.set(
      place === 'instead' ? 'Крок замінено' : `Крок додано на позицію ${index + 1}`,
    );
  }

  /** For a new day. «Скасувати» brings the changes back. */
  protected usualPlan(): void {
    this.changeItems(usualPlan(this.entries(), limits[this.session.board()!.type][0]));
    this.cardStatus.set('Звичайний план повернуто');
    afterNextRender(() => this.cards()[0]?.nativeElement.focus(), { injector: this.injector });
  }

  /**
   * Another picture brings its own word, so the caption and the recording of the old word go. The
   * recording stays when the word is the same (a better picture of the same thing).
   */
  protected assign(record?: SymbolRecord): void {
    const { recordingId } = this.item() ?? {};
    const word = (text: string) => text.trim().toLowerCase();
    const old = resolveItemLabel(this.item() ?? undefined, this.session.labels());
    const keep = !!recordingId && !!record && word(record.labelUk) === word(old);
    const next: BoardItem = {
      ...createEmptyBoardItem(),
      ...this.item(),
      symbolId: record?.id ?? null,
      done: false,
      label: undefined,
    };
    this.write(keep ? next : withoutRecording(next), undefined, record);
    if (recordingId && record && !keep) {
      this.voiceNote.set(
        'Слово на картці змінилося, тому запис голосу прибрано. Щоб повернути все, як було, натисніть «Скасувати».',
      );
    }
    if (record && this.session.board()?.type === 'token') void this.loadTokenOptions();
  }

  /** Typing keeps the recording: it stays in sight right below, and a phrase may differ from it. */
  protected setLabel(label: string | undefined): void {
    this.write(
      { ...createEmptyBoardItem(), ...this.item(), label },
      `label:${this.day()}:${this.target()}`,
    );
  }

  private write(
    updated: BoardItem,
    field?: string,
    picked?: SymbolRecord,
    debounce?: number,
  ): void {
    const board = this.session.board()!;
    const index = this.target();
    if (index === 'reward') this.change({ ...board, reward: updated }, field, picked, debounce);
    else
      this.changeItems(
        this.entries().map((item, i) => (i === index ? updated : item)),
        field,
        picked,
        debounce,
      );
  }

  /** Saved at once: a new clip is only in memory until its card is stored. */
  protected onRecorded(recordingId: string): void {
    const item = this.item();
    if (!item) return;
    this.write({ ...item, recordingId }, undefined, undefined, 0);
    this.moveStatus.set(`До картки ${+this.target() + 1} додано запис голосу.`);
  }

  protected onRecordingRemoved(): void {
    const item = this.item();
    if (!item) return;
    this.write(withoutRecording(item), undefined, undefined, 0);
    this.moveStatus.set(`З картки ${+this.target() + 1} видалено запис голосу.`);
  }

  /** «Готово», Enter or Escape. A clip being stored is waited for; an interrupted one is asked about. */
  protected async closeTools(dialog: HTMLDialogElement, event?: Event): Promise<void> {
    const recorder = this.recorder();
    const storing = recorder?.pendingStore();
    if (!storing && !recorder?.fragment()) {
      // Escape closes the dialog by itself, and drops a recording that is still running.
      if (!event && !this.recordingBusy()) dialog.close();
      return;
    }
    event?.preventDefault();
    await storing;
    if (this.recorder()?.fragment() && !confirm(FRAGMENT_QUESTION)) return;
    dialog.close();
  }

  protected toolsClosed(dialog: HTMLDialogElement): void {
    // A queued close event may belong to a previous session.
    if (!dialog.open) this.editing.set(false);
    this.keepFocus();
  }

  /** The «⋯» button that opened a dialog goes when its card gets a picture: then focus the card. */
  protected keepFocus(): void {
    afterNextRender(
      () => {
        const { activeElement, body } = document;
        // For a moment the focus can still be on a button of the dialog that has just closed.
        const lost =
          !activeElement || activeElement === body || !!activeElement.closest('dialog:not([open])');
        if (!lost) return;
        const target = this.target();
        this.cards()[target === 'reward' ? 0 : target]?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected guardUnload(event: BeforeUnloadEvent): void {
    if (this.recorder()?.pendingStore() || this.recorder()?.fragment()) event.preventDefault();
    this.session.guardUnload(event);
  }

  async canLeave(): Promise<boolean> {
    // A clip stopped just now hands its id over once it is ready: only then is there all to save.
    // It can also be stopped while an earlier change is being saved, so look again after that.
    let waited: Promise<void> | undefined;
    let store = this.recorder()?.pendingStore();
    do {
      waited = store;
      await waited;
      if (!(await this.session.canLeave())) return false;
      store = this.recorder()?.pendingStore();
    } while (store && store !== waited);
    return !this.recorder()?.fragment() || confirm(FRAGMENT_QUESTION);
  }

  protected label(item: BoardItem): string {
    return this.session.missing(item)
      ? 'символ видалено'
      : resolveItemLabel(item, this.session.labels()) || item.heading || 'Додати символ';
  }

  protected openTools(index: Target, dialog: HTMLDialogElement): void {
    this.target.set(index);
    this.moveStatus.set('');
    this.cardStatus.set('');
    this.editing.set(true);
    dialog.showModal();
  }

  protected move(direction: number, opposite: HTMLButtonElement): void {
    const index = this.target();
    if (index === 'reward') return;
    const moved = moveStep(this.entries(), index, direction);
    if (!moved) return;
    const { items, index: next } = moved;
    this.changeItems(items);
    this.target.set(next);
    this.moveStatus.set(`Картку переміщено на позицію ${next + 1} з ${items.length}`);
    if (!moveStep(items, next, direction)) {
      afterNextRender(() => opposite.focus(), { injector: this.injector });
    }
  }

  protected remove(): void {
    const index = this.target();
    const board = this.session.board()!;
    if (index === 'reward' || this.entries().length <= limits[board.type][0]) return;
    this.changeItems(removeStep(this.entries(), index));
    this.cardStatus.set('Картку видалено');
    afterNextRender(
      () => {
        (this.cards()[index - 1] ?? this.addCard())?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected add(): void {
    const board = this.session.board()!;
    const index = this.entries().length;
    if (index >= limits[board.type][1]) return;
    const item =
      board.type === 'firstThen'
        ? createEmptyBoardItem(DEFAULT_FIRST_THEN_HEADINGS[index], DEFAULT_FIRST_THEN_COLORS[index])
        : createEmptyBoardItem();
    this.changeItems([...this.entries(), item]);
    if (board.type === 'week') {
      afterNextRender(() => this.cards()[index]?.nativeElement.focus(), {
        injector: this.injector,
      });
    }
  }

  protected toggle(index: number): void {
    const board = this.session.board()!;
    if (board.type === 'token') {
      const items = board.items.map((item, i) =>
        i === index ? { ...item, done: !item.done } : item,
      );
      this.change({ ...board, items });
    }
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
      const board = this.session.board()!;
      if (!(await this.session.flush())) return;
      const copies = await this.repository.duplicateForEach(board.id, copiesFor ?? [undefined]);
      if (this.destroyRef.destroyed || this.session.board()?.id !== board.id) return;
      if (copies.length > 1) {
        let text = copyMadeText('дошки', board, this.profiles(), copiesFor);
        if (hasPlanChange(board.items)) text += ' У копіях звичайний план, без змін.';
        announceText(this.copiesMade, text);
        return;
      }
      this.openedCopy.set(copies[0].id);
      await this.router.navigate(['/board', copies[0].id, 'edit']);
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
}
