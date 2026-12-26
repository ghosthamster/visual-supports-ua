import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injector,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NavigationStart, Router, RouterLink } from '@angular/router';
import { catchError, filter, interval, map, of, switchMap, take } from 'rxjs';
import { LIVE_QUERY_TIMEOUT_MS, liveQuerySignal } from '../../core/live-query-signal';
import { KEEP_FILTERS_DELAY_MS, ListFilterMemory } from '../../core/list-filters';
import type { Board, BoardType } from '../../core/models';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { type BackupReason, BackupReminder } from '../../core/services/backup-reminder';
import { BoardRepository } from '../../core/services/board-repository';
import { BoardShareService } from '../../core/services/board-share.service';
import { shareErrorMessage } from '../../core/share/board-share';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { ShelterPackService } from '../../core/services/shelter-pack.service';
import { hasShelterPack, type ShelterPack } from '../../core/shelter-pack';
import { ReadyStoriesLink } from '../stories/ready-stories-link';
import { ReadyTopicsLink } from '../talk/ready-topics-link';
import { ReadyBoardsLink } from './ready-boards-link';
import { BackupNote } from './backup-note';
import { BoardCard } from './board-card';
import { type FoundBoard, findBoards, searchableBoards } from './board-search';
import {
  BOARD_TYPE_BADGE,
  FEATURED_TEMPLATES,
  PREVIEW_PICTOGRAM_IDS,
  TEMPLATE_COUNT,
  templatePreview,
  type BoardTemplate,
} from './board-templates';
import { boardsChosenBefore } from './print-several';
import { templates } from './templates';
import { TemplateIllustration } from './template-illustration';
import { TemplateTile } from './template-tile';
import { WelcomeHero } from './welcome-hero';
import { shouldShowWelcome, WelcomeState } from './welcome-state';
import { RevealAlert } from '../../core/reveal-alert';
import { swallowClicksBriefly } from '../../core/removal-focus';
import { returnToPlace } from '../../core/return-to-place';
import { savedFirst } from '../../core/saved-first';
import { saveErrorMessage } from '../../core/storage-errors';
import { UndoOffer } from '../../core/undo-offer';

/** How long the first read of the saved boards may take before it counts as a storage failure. */
export const BOARDS_TIMEOUT_MS = LIVE_QUERY_TIMEOUT_MS;

/** From this many boards on, the list can be narrowed to one kind of board. */
const MANY_BOARDS = 10;

/** So many cards are drawn at once; the others follow in steps, so the page never stands still. */
const CARDS_AT_ONCE = 12;

/** The boards of `list` that are drawn already, and the first `count` of the others. */
function drawMore(
  list: readonly FoundBoard[],
  drawn: ReadonlySet<string> | undefined,
  count: number,
): ReadonlySet<string> {
  const next = new Set<string>();
  for (const { board } of list) if (drawn?.has(board.id) || count-- > 0) next.add(board.id);
  return next;
}

const chosenSet = (ids: string[] | undefined) => ids && new Set(ids);

@Component({
  selector: 'app-library',
  imports: [
    BackupNote,
    BoardCard,
    NgTemplateOutlet,
    ReadyBoardsLink,
    ReadyStoriesLink,
    ReadyTopicsLink,
    RevealAlert,
    RouterLink,
    TemplateIllustration,
    TemplateTile,
    UndoOffer,
    WelcomeHero,
  ],
  templateUrl: './library.html',
  styleUrls: ['./controls.scss', './library.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:dragenter)': 'onDragEnter($event)',
    '(document:dragover)': 'onDragOver($event)',
    '(document:dragleave)': 'onDragLeave()',
    '(document:drop)': 'onDrop($event)',
  },
})
export class Library {
  private readonly document = inject(DOCUMENT);
  private readonly repo = inject(BoardRepository);
  private readonly router = inject(Router);
  private readonly filterMemory = inject(ListFilterMemory);
  private readonly injector = inject(Injector);
  private readonly arasaac = inject(ArasaacClient);
  private readonly share = inject(BoardShareService);
  private readonly welcomeState = inject(WelcomeState);
  private readonly symbols = inject(SymbolLibraryService);
  private readonly backupReminder = inject(BackupReminder);
  protected readonly templates = templates;
  /** All ready boards, for the «Усі готові дошки» link; only the featured ones are drawn here. */
  protected readonly templateCount = TEMPLATE_COUNT;
  protected readonly readyTemplates = FEATURED_TEMPLATES.map((template) => ({
    template,
    badge: BOARD_TYPE_BADGE[template.type],
    pictures: templatePreview(template).map((word) =>
      this.arasaac.imageUrl(PREVIEW_PICTOGRAM_IDS[word], { resolution: 300 }),
    ),
  }));
  /**
   * The saved boards. A Dexie live query stays silent, rather than failing, when IndexedDB is
   * unavailable or an upgrade is blocked; after BOARDS_TIMEOUT_MS without a first result the
   * storage error is shown and the page stays usable. Boards that arrive later still render.
   */
  private readonly boardsQuery = liveQuerySignal<Board[]>(this.repo.boards, {
    timeoutMs: BOARDS_TIMEOUT_MS,
    fallback: [],
  });
  protected readonly loadFailed = this.boardsQuery.failed;
  /** The shelter pack's pointers; once the teacher has a pack, the home page links to it. */
  private readonly shelterQuery = liveQuerySignal<ShelterPack>(inject(ShelterPackService).pack, {
    fallback: {},
  });
  protected readonly shelterReady = computed(() => hasShelterPack(this.shelterQuery.value()));
  protected readonly welcomeDismissed = signal(this.welcomeState.isDismissed());
  /** Why to remind of a backup copy; null while that is being found out. */
  protected readonly backupReason = signal<BackupReason | undefined | null>(null);
  /**
   * They wait until the reminder is decided, a few milliseconds and only when one may be due: it
   * stands above the list and must not push it down later.
   */
  protected readonly boards = computed(() =>
    this.backupReason() === null ? undefined : this.boardsQuery.value(),
  );
  /** Saved items come first once there are some; see savedFirst. */
  protected readonly savedFirst = savedFirst(this.boards);
  /**
   * Only for a page that has had no boards: after the last one is deleted, the banner would push
   * the offer to bring it back out of sight, from under the teacher's finger too.
   */
  protected readonly showWelcome = computed(
    () =>
      !this.savedFirst() &&
      !this.loadFailed() &&
      shouldShowWelcome(this.boards(), this.welcomeDismissed()),
  );
  /** True while the welcome banner or the reminder of a backup copy is undecided. */
  protected readonly pending = computed(
    () =>
      !this.loadFailed() &&
      (this.backupReason() === null || (!this.welcomeDismissed() && this.boards() === undefined)),
  );
  // A blocked IndexedDB must not leave the profile picker broken: no profiles, no picker.
  private readonly profilesQuery = liveQuerySignal(inject(ChildProfileRepository).profiles, {
    fallback: [],
  });
  protected readonly profiles = computed(() => this.profilesQuery.value() ?? []);
  protected readonly names = computed(
    () => new Map(this.profiles().map((p) => [p.id, p.displayName])),
  );
  protected readonly childNames = computed(() => [...this.names().values()]);
  /** The way back from another page finds the same list; see ListFilterMemory. */
  private readonly keptFilters = this.filterMemory.kept();
  private keepTimer: ReturnType<typeof setTimeout> | undefined;
  protected readonly profileId = signal(this.keptFilters.profileId ?? '');
  protected readonly selected = computed(() =>
    this.names().has(this.profileId()) ? this.profileId() : '',
  );
  /**
   * False while filters kept from before wait for the profiles, or a search for the words of the
   * pictures. Other boards would be shown first, and the place in the list lost when they change.
   */
  private readonly filterReady = computed(() => {
    const { profileId, query } = this.keptFilters;
    if (!profileId && !query) return true;
    if (!this.profilesQuery.value() && !this.profilesQuery.failed()) return false;
    return !query || !this.searching() || !!this.pictureWords();
  });
  protected readonly query = signal(this.keptFilters.query ?? '');
  protected readonly creating = signal(false);
  protected readonly dragging = signal(false);
  private dragDepth = 0;
  protected readonly importError = signal('');
  protected readonly error = signal('');
  protected readonly now = toSignal(interval(60000).pipe(map(() => Date.now())), {
    initialValue: Date.now(),
  });
  protected readonly typeId = signal(this.keptFilters.type ?? '');
  /** The kinds the teacher has, once there are many boards of more than one kind. */
  protected readonly typeOptions = computed(() => {
    const boards = this.boards() ?? [];
    // A filter in use stays in sight when a delete brings the number down.
    if (boards.length < MANY_BOARDS && !this.typeId()) return [];
    const used = new Set(boards.map(({ type }) => type));
    if (used.size < 2) return [];
    return templates
      .filter(({ type }) => used.has(type))
      .map(({ type }) => ({ id: type, title: BOARD_TYPE_BADGE[type] }));
  });
  protected readonly selectedType = computed(
    () => this.typeOptions().find(({ id }) => id === this.typeId())?.id,
  );
  private readonly searching = computed(() => !!this.query().trim());
  /** The words of the pictures, read only once the teacher searches. */
  private readonly pictureWords = toSignal(
    toObservable(this.searching).pipe(
      filter(Boolean),
      take(1),
      switchMap(() => this.symbols.pictureWords),
      // Titles, captions and names are still searched.
      catchError(() => of(new Map<string, string>())),
    ),
  );
  private readonly searchable = computed(() =>
    searchableBoards(this.boards() ?? [], this.names(), this.pictureWords() ?? new Map()),
  );
  protected readonly visible = computed(() => {
    const boards = this.boards();
    if (!boards || !this.filterReady()) return undefined;
    const profile = this.selected();
    const type = this.selectedType();
    const found = this.searching()
      ? findBoards(this.searchable(), this.query())
      : boards.map((board) => ({ board, words: '' }));
    return found.filter(
      ({ board }) =>
        (!profile || board.childProfileId === profile) && (!type || board.type === type),
    );
  });
  /** The browser's Back button brought the teacher here: the place to show can be far down the list. */
  private readonly returning = this.router.currentNavigation()?.trigger === 'popstate';
  /**
   * The boards whose cards are drawn; an empty box holds the place of each of the others for a
   * moment. A card stays drawn for as long as its board is in the list.
   */
  private readonly drawn = linkedSignal<FoundBoard[] | undefined, ReadonlySet<string>>({
    source: this.visible,
    computation: (list = [], previous) =>
      drawMore(
        list,
        previous?.value,
        this.returning && !previous?.source ? Infinity : CARDS_AT_ONCE,
      ),
  });

  protected readonly foundText = computed(() => {
    const count = this.visible()?.length;
    const filtering = this.searching() || !!this.selectedType();
    if (!filtering || count === undefined || this.loadFailed()) return '';
    if (count) return `Знайдено дошок: ${count}`;
    // Links to ready boards may follow, so say where nothing was found. A board of another child or
    // kind may match all the same.
    return this.selected() || this.selectedType()
      ? 'За вибраними фільтрами ваших дошок не знайдено.'
      : 'Серед ваших дошок збігів немає.';
  });

  /** Boards ticked to be printed together; undefined while the teacher is not choosing. */
  private readonly chosenIds = signal<ReadonlySet<string> | undefined>(
    chosenSet(boardsChosenBefore(this.router)),
  );
  protected readonly choosing = computed(() => !!this.chosenIds());
  /** In the order of the list, whatever the search shows; a deleted board drops out. */
  private readonly chosen = computed(() =>
    (this.boards() ?? []).filter(({ id }) => this.chosenIds()?.has(id)).map(({ id }) => id),
  );
  protected readonly chosenCount = computed(() => this.chosen().length);
  protected readonly choiceText = computed(() => {
    if (!this.choosing()) return '';
    const count = this.chosenCount();
    if (!count) return 'Торкніться дошок, які треба надрукувати.';
    const shown = new Set(this.visible()?.map(({ board }) => board.id));
    const hidden = this.chosen().filter((id) => !shown.has(id)).length;
    return `Вибрано дошок: ${count}${hidden ? `, зараз не показано: ${hidden}` : ''}`;
  });

  constructor() {
    const reminder = this.backupReminder.check();
    if (reminder) void reminder.then((reason) => this.backupReason.set(reason));
    else this.backupReason.set(undefined);
    effect((onCleanup) => {
      const list = this.visible() ?? [];
      if (this.drawn().size === list.length) return;
      // A timer and not a frame: the list gets complete in a tab in the background too.
      const timer = setTimeout(() =>
        this.drawn.update((drawn) => drawMore(list, drawn, CARDS_AT_ONCE)),
      );
      onCleanup(() => clearTimeout(timer));
    });
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart) clearTimeout(this.keepTimer);
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.keepTimer));
    returnToPlace(() => !!this.visible());
  }

  protected chooseProfile(childProfileId: string): void {
    this.profileId.set(childProfileId);
    this.keepFilters();
  }

  protected chooseType(type: string): void {
    this.typeId.set(type);
    this.keepFilters();
  }

  protected setQuery(query: string): void {
    this.query.set(query);
    clearTimeout(this.keepTimer);
    this.keepTimer = setTimeout(() => this.keepFilters(), KEEP_FILTERS_DELAY_MS);
  }

  protected resetFilters(): void {
    this.query.set('');
    this.profileId.set('');
    this.typeId.set('');
    this.keepFilters();
  }

  protected keepFilters(): void {
    clearTimeout(this.keepTimer);
    // The field also reports a change as the page is left, when the history is at another entry.
    if (this.router.currentNavigation()) return;
    this.filterMemory.keep({
      query: this.query(),
      profileId: this.profileId(),
      type: this.typeId(),
    });
  }

  protected startChoosing(): void {
    this.chosenIds.set(new Set());
    // The list moves up under the finger: the second click of a double click must not tick a board.
    swallowClicksBriefly();
    this.focusAfterRender('app-board-card input[type=checkbox]', '.print-bar button');
  }

  protected stopChoosing(): void {
    this.chosenIds.set(undefined);
    swallowClicksBriefly();
    this.focusAfterRender('.choose-start', '#saved');
  }

  protected isDrawn(id: string): boolean {
    return this.drawn().has(id);
  }

  protected isChosen(id: string): boolean {
    return !!this.chosenIds()?.has(id);
  }

  protected toggleChosen(id: string): void {
    const next = new Set(this.chosenIds());
    if (!next.delete(id)) next.add(id);
    this.chosenIds.set(next);
  }

  protected printChosen(): void {
    void this.router.navigate(['/board/print'], { queryParams: { id: this.chosen() } });
  }

  /** The fallback is for a search that shows no board, or a single board left after a delete. */
  private focusAfterRender(selector: string, fallback: string): void {
    const find = (target: string) => this.document.querySelector<HTMLElement>(target);
    afterNextRender(() => (find(selector) ?? find(fallback))?.focus(), {
      injector: this.injector,
    });
  }

  protected remindLater(): void {
    this.backupReminder.snooze();
    this.backupReason.set(undefined);
    // The page moves up under the finger.
    swallowClicksBriefly();
    this.focusAfterRender(this.savedFirst() ? '#saved' : '.tile', '#saved');
  }

  protected dismissWelcome(): void {
    this.welcomeDismissed.set(true);
    this.welcomeState.dismiss();
  }

  protected scrollToSection(sectionId: 'create' | 'ready'): void {
    const heading = this.document.getElementById(sectionId);
    const section = heading?.closest('section') ?? heading;
    if (!section) return;
    const win = this.document.defaultView;
    const reduced =
      typeof win?.matchMedia === 'function' &&
      win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    section.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    const firstAction = section.querySelector<HTMLElement>('button:not(:disabled), a[href]');
    firstAction?.focus({ preventScroll: true });
  }

  protected async createFromTemplate(template: BoardTemplate) {
    await this.open(async (childProfileId) => {
      // Resolving the vocabulary is only needed once a template is picked, so it is loaded then.
      const { BoardTemplateService } = await import('./board-template.service');
      return this.injector
        .get(BoardTemplateService)
        .create(template, childProfileId ? { childProfileId } : {});
    });
  }

  protected async create(type: BoardType) {
    await this.open(async (childProfileId) =>
      childProfileId ? this.repo.create(type, { childProfileId }) : this.repo.create(type),
    );
  }

  /** A board file from the file picker or dropped on the page: preview it before saving. */
  protected async openFile(file: File | undefined): Promise<void> {
    if (!file) return;
    this.importError.set('');
    try {
      this.share.handOver(await this.share.readFile(file));
    } catch (error) {
      this.importError.set(shareErrorMessage(error));
      return;
    }
    await this.router.navigate(['/import']);
  }

  protected onDragEnter(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    this.dragDepth++;
    this.dragging.set(true);
  }

  protected onDragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.dragging.set(true);
  }

  /** Moving over child elements fires leave/enter pairs: hide only when the last leave arrives. */
  protected onDragLeave(): void {
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (this.dragDepth === 0) this.dragging.set(false);
  }

  protected onDrop(event: DragEvent): void {
    this.dragDepth = 0;
    this.dragging.set(false);
    if (!event.dataTransfer?.files.length) return;
    // A file dropped outside the page would make the browser open it and leave the app.
    event.preventDefault();
    void this.openFile(event.dataTransfer.files[0]);
  }

  private async open(make: (childProfileId: string) => Promise<Board>) {
    if (this.creating()) return;
    this.creating.set(true);
    this.error.set('');
    try {
      const childProfileId = this.selected();
      const board = await make(childProfileId);
      await this.router.navigate(['/board', board.id, 'edit']);
    } catch (error) {
      this.error.set(
        saveErrorMessage(
          error,
          'Не вдалося створити або відкрити дошку. Перевірте збережені дошки.',
        ),
      );
    } finally {
      this.creating.set(false);
    }
  }
}
