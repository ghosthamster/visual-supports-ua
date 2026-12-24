import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  inject,
  Injector,
  linkedSignal,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { interval, map } from 'rxjs';
import { LIVE_QUERY_TIMEOUT_MS, liveQuerySignal } from '../../core/live-query-signal';
import type { Board, BoardType } from '../../core/models';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { RemovalStatus } from '../../core/services/removal-status';
import { BoardRepository } from '../../core/services/board-repository';
import { BoardShareService } from '../../core/services/board-share.service';
import { shareErrorMessage } from '../../core/share/board-share';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { ShelterPackService } from '../../core/services/shelter-pack.service';
import { hasShelterPack, type ShelterPack } from '../../core/shelter-pack';
import { ReadyStoriesLink } from '../stories/ready-stories-link';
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
import { swallowClicksBriefly } from '../../core/removal-focus';
import { RevealAlert } from '../../core/reveal-alert';
import { savedFirst } from '../../core/saved-first';
import { saveErrorMessage } from '../../core/storage-errors';

/** How long the first read of the saved boards may take before it counts as a storage failure. */
export const BOARDS_TIMEOUT_MS = LIVE_QUERY_TIMEOUT_MS;

@Component({
  selector: 'app-library',
  imports: [
    BoardCard,
    NgTemplateOutlet,
    ReadyStoriesLink,
    RevealAlert,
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
  protected readonly boards = this.boardsQuery.value;
  /** Saved items come first once there are some; see savedFirst. */
  protected readonly savedFirst = savedFirst(this.boards);
  protected readonly showWelcome = computed(
    () => !this.loadFailed() && shouldShowWelcome(this.boards(), this.welcomeDismissed()),
  );
  /** True while the saved boards are still being read and the welcome banner is undecided. */
  protected readonly pending = computed(
    () => !this.loadFailed() && !this.welcomeDismissed() && this.boards() === undefined,
  );
  // A blocked IndexedDB must not leave the profile picker broken: no profiles, no picker.
  private readonly profilesQuery = liveQuerySignal(inject(ChildProfileRepository).profiles, {
    fallback: [],
  });
  protected readonly profiles = computed(() => this.profilesQuery.value() ?? []);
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
  protected readonly undo = this.removalStatus.undo;
  protected readonly undoing = signal(false);
  /** Belongs to the offer beside it, so it goes away with that offer. */
  protected readonly undoError = linkedSignal({ source: this.undo, computation: () => '' });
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

  constructor() {
    // A message left over from an earlier visit must not be announced again, and a delete
    // started on another page must not announce here.
    this.removalStatus.claim(inject(DestroyRef));
  }

  protected async undoDelete(): Promise<void> {
    const undo = this.undo();
    if (!undo || this.undoing()) return;
    const owner = this.removalStatus.owner();
    this.undoing.set(true);
    this.undoError.set('');
    try {
      await undo();
      // The button is gone: the second tap of a double tap must not open the board under it.
      swallowClicksBriefly();
      // Another board may have been deleted meanwhile: its own offer stays.
      if (this.undo() !== undo) return;
      this.removalStatus.announce('Дошку повернуто.', owner);
      this.focusSaved();
    } catch (error) {
      this.undoError.set(saveErrorMessage(error, 'Не вдалося повернути дошку. Спробуйте ще раз.'));
    } finally {
      this.undoing.set(false);
    }
  }

  /** «Сховати»: the teacher does not want the board back. */
  protected dropUndo(): void {
    swallowClicksBriefly();
    this.removalStatus.clear();
    this.focusSaved();
  }

  /** The pressed button is gone: go on from the list. */
  private focusSaved(): void {
    const heading = this.document.getElementById('saved');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus();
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
