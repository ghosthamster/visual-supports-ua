import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, from, interval, map, merge, of, tap, timer, ignoreElements } from 'rxjs';
import type { Board, BoardType, ChildProfile } from '../../core/models';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { RemovalStatus } from '../../core/services/removal-status';
import { BoardRepository } from '../../core/services/board-repository';
import { BoardShareService } from '../../core/services/board-share.service';
import { shareErrorMessage } from '../../core/share/board-share';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { BoardCard } from './board-card';
import {
  BOARD_TYPE_BADGE,
  FEATURED_TEMPLATES,
  PREVIEW_PICTOGRAM_IDS,
  TEMPLATE_COUNT,
  templatePreview,
  type BoardTemplate,
} from './board-templates';
import { templates } from './templates';
import { TemplateIllustration } from './template-illustration';
import { TemplateTile } from './template-tile';
import { WelcomeHero } from './welcome-hero';
import { shouldShowWelcome, WelcomeState } from './welcome-state';
import { savedFirst } from '../../core/saved-first';

/** How long the first read of the saved boards may take before it counts as a storage failure. */
export const BOARDS_TIMEOUT_MS = 2500;

@Component({
  selector: 'app-library',
  imports: [
    BoardCard,
    NgTemplateOutlet,
    RouterLink,
    TemplateIllustration,
    TemplateTile,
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
  private readonly injector = inject(Injector);
  private readonly arasaac = inject(ArasaacClient);
  private readonly share = inject(BoardShareService);
  private readonly welcomeState = inject(WelcomeState);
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
  protected readonly loadFailed = signal(false);
  protected readonly welcomeDismissed = signal(this.welcomeState.isDismissed());
  protected readonly boards = toSignal<Board[]>(this.loadBoards());
  /** Saved items come first once there are some; see savedFirst. */
  protected readonly savedFirst = savedFirst(this.boards);
  protected readonly showWelcome = computed(
    () => !this.loadFailed() && shouldShowWelcome(this.boards(), this.welcomeDismissed()),
  );
  /** True while the saved boards are still being read and the welcome banner is undecided. */
  protected readonly pending = computed(
    () => !this.loadFailed() && !this.welcomeDismissed() && this.boards() === undefined,
  );
  protected readonly profiles = toSignal<ChildProfile[], ChildProfile[]>(
    from(inject(ChildProfileRepository).profiles).pipe(
      // A blocked IndexedDB must not leave the profile picker broken: no profiles, no picker.
      catchError(() => of([] as ChildProfile[])),
    ),
    { initialValue: [] },
  );
  protected readonly names = computed(
    () => new Map(this.profiles().map((p) => [p.id, p.displayName])),
  );
  protected readonly profileId = signal('');
  protected readonly selected = computed(() =>
    this.names().has(this.profileId()) ? this.profileId() : '',
  );
  protected readonly query = signal('');
  protected readonly creating = signal(false);
  protected readonly dragging = signal(false);
  private dragDepth = 0;
  protected readonly importError = signal('');
  protected readonly error = signal('');
  /** Announced to screen readers after a board is deleted (set by the board card). */
  private readonly removalStatus = inject(RemovalStatus);
  protected readonly status = this.removalStatus.message;
  protected readonly now = toSignal(interval(60000).pipe(map(() => Date.now())), {
    initialValue: Date.now(),
  });
  protected readonly visible = computed(() => {
    const term = this.query().trim().toLocaleLowerCase('uk');
    const profile = this.selected();
    return this.boards()?.filter(
      (b) =>
        (!profile || b.childProfileId === profile) &&
        b.title.toLocaleLowerCase('uk').includes(term),
    );
  });

  /**
   * The saved boards. A Dexie live query stays silent, rather than failing, when IndexedDB is
   * unavailable or an upgrade is blocked; after BOARDS_TIMEOUT_MS without a first result the
   * storage error is shown and the page stays usable. Boards that arrive later still render.
   */
  private loadBoards() {
    let received = false;
    return merge(
      from(this.repo.boards).pipe(
        tap(() => {
          received = true;
          this.loadFailed.set(false);
        }),
        catchError(() => {
          // IndexedDB can be blocked or full (e.g. some private modes).
          received = true;
          this.loadFailed.set(true);
          return of([] as Board[]);
        }),
      ),
      timer(BOARDS_TIMEOUT_MS).pipe(
        tap(() => {
          if (!received) this.loadFailed.set(true);
        }),
        ignoreElements(),
      ),
    );
  }

  constructor() {
    // A message left over from an earlier visit must not be announced again, and a delete
    // started on another page must not announce here.
    this.removalStatus.claim(inject(DestroyRef));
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
    } catch {
      this.error.set('Не вдалося створити або відкрити дошку. Перевірте збережені дошки.');
    } finally {
      this.creating.set(false);
    }
  }
}
