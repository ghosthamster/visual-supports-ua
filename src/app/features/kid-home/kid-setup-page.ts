import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, from, of } from 'rxjs';
import type { Board, ChildProfile, Story } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { StoryRepository } from '../../core/services/story-repository';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import type { TalkBoard } from '../../core/talk-board';
import { pageCountLabel } from '../stories/story-pages';
import { PRESET_MINUTES } from '../timer/timer-settings';
import {
  addKidTile,
  boardTypeLabel,
  createBoardTile,
  createStoryTile,
  createTalkTile,
  createTimerTile,
  firstBoardSymbolId,
  firstStorySymbolId,
  firstTalkSymbolId,
  KID_HOME_STORAGE_KEY,
  type KidHomeConfig,
  type KidTileConfig,
  loadKidHomeConfig,
  MAX_KID_TILES,
  moveKidTile,
  removeKidTile,
  resolveKidTiles,
  saveKidHomeConfig,
  shortTimerDuration,
} from './kid-home-config';
import { KidTileVisual } from './kid-tile-visual';

/** Adult setup page (`/kid/setup`): pick and order up to 6 tiles for the child home screen. */
@Component({
  selector: 'app-kid-setup-page',
  imports: [RouterLink, KidTileVisual],
  templateUrl: './kid-setup-page.html',
  styleUrls: ['../library/controls.scss', './kid-setup-page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:storage)': 'onStorage($event)',
  },
})
export class KidSetupPage {
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  private readonly boardRepo = inject(BoardRepository);
  private readonly storyRepo = inject(StoryRepository);
  private readonly talkRepo = inject(TalkBoardRepository);
  private readonly profileRepo = inject(ChildProfileRepository);

  protected readonly maxTiles = MAX_KID_TILES;
  protected readonly timerPresets = PRESET_MINUTES;
  protected readonly timerMinutes = signal<number>(5);
  protected readonly loadFailed = signal(false);
  protected readonly announcement = signal('');
  protected readonly profileId = signal('');

  protected readonly config = signal<KidHomeConfig>(loadKidHomeConfig());

  protected readonly boards = toSignal<Board[] | undefined>(
    from(this.boardRepo.boards).pipe(
      catchError(() => {
        this.loadFailed.set(true);
        return of([] as Board[]);
      }),
    ),
  );
  protected readonly stories = toSignal<Story[] | undefined>(
    from(this.storyRepo.stories).pipe(
      catchError(() => {
        this.loadFailed.set(true);
        return of([] as Story[]);
      }),
    ),
  );
  protected readonly talkBoards = toSignal<TalkBoard[] | undefined>(
    from(this.talkRepo.boards).pipe(
      catchError(() => {
        this.loadFailed.set(true);
        return of([] as TalkBoard[]);
      }),
    ),
  );
  protected readonly profiles = toSignal<ChildProfile[], ChildProfile[]>(
    from(this.profileRepo.profiles).pipe(catchError(() => of([] as ChildProfile[]))),
    { initialValue: [] },
  );

  protected readonly loaded = computed(
    () =>
      this.boards() !== undefined &&
      this.stories() !== undefined &&
      this.talkBoards() !== undefined,
  );

  protected readonly profileNames = computed(
    () => new Map(this.profiles().map((profile) => [profile.id, profile.displayName])),
  );

  protected readonly selectedProfileId = computed(() =>
    this.profileNames().has(this.profileId()) ? this.profileId() : '',
  );

  protected readonly selectedTiles = computed(() =>
    resolveKidTiles(this.config().tiles, {
      boards: this.boards() ?? [],
      stories: this.stories() ?? [],
      talkBoards: this.talkBoards() ?? [],
    }),
  );

  protected readonly selectedIds = computed(
    () => new Set(this.selectedTiles().map((tile) => tile.id)),
  );

  protected readonly isFull = computed(() => this.selectedTiles().length >= MAX_KID_TILES);

  protected readonly filteredBoards = computed(() => {
    const profile = this.selectedProfileId();
    const list = this.boards() ?? [];
    return (profile ? list.filter((b) => b.childProfileId === profile) : list).map((board) => ({
      board,
      tileId: createBoardTile(board.id).id,
      typeLabel: boardTypeLabel(board.type),
      profileName: board.childProfileId ? this.profileNames().get(board.childProfileId) : undefined,
      symbolId: firstBoardSymbolId(board),
    }));
  });

  protected readonly filteredStories = computed(() => {
    const profile = this.selectedProfileId();
    const list = this.stories() ?? [];
    return (profile ? list.filter((s) => s.childProfileId === profile) : list).map((story) => ({
      story,
      tileId: createStoryTile(story.id).id,
      pagesLabel: pageCountLabel(story.pages.length),
      profileName: story.childProfileId ? this.profileNames().get(story.childProfileId) : undefined,
      symbolId: firstStorySymbolId(story),
    }));
  });

  protected readonly talkItems = computed(() =>
    (this.talkBoards() ?? []).map((board) => ({
      board,
      tileId: createTalkTile(board.id).id,
      symbolId: firstTalkSymbolId(board),
    })),
  );

  protected readonly pendingTimerTile = computed(() => createTimerTile(this.timerMinutes() * 60));

  protected readonly pendingTimerAdded = computed(() =>
    this.selectedIds().has(this.pendingTimerTile().id),
  );

  protected readonly pendingTimerLabel = computed(() =>
    shortTimerDuration(this.timerMinutes() * 60),
  );

  constructor() {
    // Once IndexedDB has loaded, silently drop references to items deleted elsewhere so they
    // never block adding new tiles up to the 6-tile limit.
    effect(() => {
      if (!this.loaded() || this.loadFailed()) return;
      const valid = this.selectedTiles().map((tile) => tile.config);
      if (valid.length !== this.config().tiles.length) {
        this.commit(valid);
      }
    });
  }

  protected onStorage(event: StorageEvent): void {
    if (event.key === null || event.key === KID_HOME_STORAGE_KEY) {
      this.config.set(loadKidHomeConfig());
    }
  }

  protected toggleBoard(board: Board): void {
    this.toggleTile(createBoardTile(board.id), board.title);
  }

  protected toggleStory(story: Story): void {
    this.toggleTile(createStoryTile(story.id), story.title);
  }

  protected toggleTalk(board: TalkBoard): void {
    this.toggleTile(createTalkTile(board.id), board.title);
  }

  protected addTimer(): void {
    const tile = this.pendingTimerTile();
    if (this.selectedIds().has(tile.id) || this.isFull()) return;
    const next = addKidTile(this.activeConfigs(), tile);
    this.commit(next);
    this.announcement.set(`Додано: Таймер · ${this.pendingTimerLabel()}.`);
  }

  protected remove(id: string, label: string): void {
    const next = removeKidTile(this.activeConfigs(), id);
    this.commit(next);
    this.announcement.set(`Прибрано: ${label}.`);
  }

  protected move(fromIndex: number, toIndex: number): void {
    const resolved = this.selectedTiles();
    const moved = resolved[fromIndex];
    if (!moved || toIndex < 0 || toIndex >= resolved.length) return;
    const next = moveKidTile(this.activeConfigs(), fromIndex, toIndex);
    this.commit(next);
    this.announcement.set(`«${moved.label}» тепер на позиції ${toIndex + 1} з ${next.length}.`);

    const movingUp = toIndex < fromIndex;
    const preferred = movingUp
      ? toIndex > 0
        ? 'up'
        : 'down'
      : toIndex < next.length - 1
        ? 'down'
        : 'up';
    afterNextRender(
      () => {
        const selector = `button[data-move="${preferred}-${CSS.escape(moved.id)}"]`;
        this.document.querySelector<HTMLButtonElement>(selector)?.focus();
      },
      { injector: this.injector },
    );
  }

  protected openKidScreen(): void {
    if (!this.selectedTiles().length) return;
    void this.router.navigate(['/kid']);
  }

  private toggleTile(tile: KidTileConfig, label: string): void {
    const current = this.activeConfigs();
    if (this.selectedIds().has(tile.id)) {
      this.commit(removeKidTile(current, tile.id));
      this.announcement.set(`Прибрано: ${label}.`);
      return;
    }
    if (current.length >= MAX_KID_TILES) return;
    this.commit(addKidTile(current, tile));
    this.announcement.set(`Додано: ${label}.`);
  }

  private activeConfigs(): readonly KidTileConfig[] {
    return this.loaded() ? this.selectedTiles().map((tile) => tile.config) : this.config().tiles;
  }

  private commit(tiles: readonly KidTileConfig[]): void {
    const next: KidHomeConfig = { tiles };
    this.config.set(next);
    saveKidHomeConfig(next);
  }
}
