import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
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
import { catchError, from, of } from 'rxjs';
import type { Board, Story } from '../../core/models';
import type { Scale } from '../../core/scale';
import { BoardRepository } from '../../core/services/board-repository';
import { ScaleRepository } from '../../core/services/scale-repository';
import { titleWithChild } from '../../core/services/record-utils';
import { ShelterPackService } from '../../core/services/shelter-pack.service';
import { StoryRepository } from '../../core/services/story-repository';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import type { ShelterPack } from '../../core/shelter-pack';
import type { TalkBoard } from '../../core/talk-board';
import { chosenGameTitle } from '../games/game-list';
import { pageCountLabel } from '../stories/story-pages';
import { PRESET_MINUTES } from '../timer/timer-settings';
import {
  addKidTile,
  boardTypeLabel,
  createBoardTile,
  createScaleTile,
  createStoryTile,
  createTalkTile,
  createTimerTile,
  GAMES_TILE,
  type KidTileConfig,
  MAX_KID_TILES,
  moveKidTile,
  removeKidTile,
  resolveKidTiles,
  resolveShelterTiles,
  SHELTER_TILE,
  shortTimerDuration,
} from './kid-home-config';
import { boardPicture, scalePicture, storyPicture, talkPicture } from './tile-picture';
import { KidHomeStore } from './kid-home-store';
import { KidScreenChoice } from './kid-screen-choice';
import { KidScreenFor } from './kid-screen-for';
import { KidSession } from './kid-session';
import { KidSetupTrip } from './kid-setup-trip';
import { KidTileVisual } from './kid-tile-visual';

/** Something made on a trip from this page: {@link KidSetupTrip}. */
interface FreshItem {
  tile: KidTileConfig;
  title: string;
  symbolId: string | null;
}

/** Adult setup page (`/kid/setup`): pick and order up to 6 tiles for the child home screen. */
@Component({
  selector: 'app-kid-setup-page',
  imports: [NgTemplateOutlet, RouterLink, KidScreenFor, KidTileVisual],
  providers: [KidScreenChoice],
  templateUrl: './kid-setup-page.html',
  styleUrls: ['../library/controls.scss', './kid-setup-page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Another tab may have changed the game.
  host: { '(window:storage)': 'gameTitle.set(readGameTitle())' },
})
export class KidSetupPage {
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  private readonly store = inject(KidHomeStore);
  private readonly kidSession = inject(KidSession);
  private readonly boardRepo = inject(BoardRepository);
  private readonly storyRepo = inject(StoryRepository);
  private readonly talkRepo = inject(TalkBoardRepository);
  private readonly scaleRepo = inject(ScaleRepository);
  protected readonly choice = inject(KidScreenChoice);

  protected readonly trip = inject(KidSetupTrip);
  /** Boards, stories and so on made since then are offered first. */
  private readonly freshSince = this.trip.finish();

  private readonly packs = inject(ShelterPackService);

  protected readonly maxTiles = MAX_KID_TILES;
  /** What the «Ігри» tile opens: the game chosen on `/games`. */
  protected readonly readGameTitle = () =>
    chosenGameTitle(() => this.document.defaultView?.localStorage);
  protected readonly gameTitle = signal(this.readGameTitle());
  protected readonly timerPresets = PRESET_MINUTES;
  protected readonly timerMinutes = signal<number>(5);
  protected readonly boardsFailed = signal(false);
  protected readonly storiesFailed = signal(false);
  protected readonly talkFailed = signal(false);
  protected readonly scalesFailed = signal(false);
  protected readonly packFailed = signal(false);
  protected readonly loadFailed = computed(
    () =>
      this.boardsFailed() ||
      this.storiesFailed() ||
      this.talkFailed() ||
      this.scalesFailed() ||
      this.packFailed() ||
      this.choice.failed(),
  );
  protected readonly saveFailed = this.store.saveFailed;
  protected readonly announcement = signal('');
  protected readonly profileId = signal('');

  /** The own tiles of a child who went back to the common ones, as long as this page is open. */
  private readonly dropped = signal<ReadonlyMap<string, readonly KidTileConfig[]>>(new Map());
  protected readonly canReturnOwn = computed(() => this.dropped().has(this.choice.child()));
  private readonly openedEmpty = !this.choice.tiles().length;

  protected readonly boards = toSignal<Board[] | undefined>(
    from(this.boardRepo.boards).pipe(
      catchError(() => {
        this.boardsFailed.set(true);
        return of([] as Board[]);
      }),
    ),
  );
  protected readonly stories = toSignal<Story[] | undefined>(
    from(this.storyRepo.stories).pipe(
      catchError(() => {
        this.storiesFailed.set(true);
        return of([] as Story[]);
      }),
    ),
  );
  protected readonly talkBoards = toSignal<TalkBoard[] | undefined>(
    from(this.talkRepo.boards).pipe(
      catchError(() => {
        this.talkFailed.set(true);
        return of([] as TalkBoard[]);
      }),
    ),
  );
  protected readonly scales = toSignal<Scale[] | undefined>(
    from(this.scaleRepo.scales).pipe(
      catchError(() => {
        this.scalesFailed.set(true);
        return of([] as Scale[]);
      }),
    ),
  );
  private readonly pack = toSignal<ShelterPack | undefined>(
    from(this.packs.pack).pipe(
      catchError(() => {
        this.packFailed.set(true);
        return of({} as ShelterPack);
      }),
    ),
  );
  protected readonly profiles = this.choice.profiles;

  protected readonly loaded = computed(
    () =>
      this.boards() !== undefined &&
      this.stories() !== undefined &&
      this.talkBoards() !== undefined &&
      this.scales() !== undefined &&
      this.pack() !== undefined &&
      this.choice.loaded(),
  );

  private readonly sources = computed(() => ({
    boards: this.boards() ?? [],
    stories: this.stories() ?? [],
    talkBoards: this.talkBoards() ?? [],
    scales: this.scales() ?? [],
    shelterPack: this.pack(),
    gameTitle: this.gameTitle(),
  }));
  /** What the «Укриття» tile would open: the pack's items that still exist. */
  protected readonly shelterItems = computed(() => resolveShelterTiles(this.sources()));

  private readonly nothingSaved = computed(
    () =>
      this.loaded() &&
      !this.loadFailed() &&
      !this.boards()?.length &&
      !this.stories()?.length &&
      !this.talkBoards()?.length &&
      !this.scales()?.length &&
      !this.shelterItems().length,
  );
  /**
   * A new user: nothing is saved and nothing was chosen when the page opened. They get a short way
   * to begin instead of a list of empty groups. It stays while they add a game or a timer.
   */
  protected readonly starting = computed(() => this.openedEmpty && this.nothingSaved());
  /** The full list. On an empty screen it waits until it is known that something is saved. */
  protected readonly picking = computed(
    () => !this.starting() && (!this.openedEmpty || this.loaded() || this.loadFailed()),
  );

  protected readonly profileNames = computed(
    () => new Map(this.profiles().map((profile) => [profile.id, profile.displayName])),
  );

  protected readonly selectedProfileId = computed(() =>
    this.profileNames().has(this.profileId()) ? this.profileId() : '',
  );

  /**
   * Tiles kept in config: drops references confirmed deleted from sources that loaded cleanly,
   * while preserving unresolved references from any source that failed to load.
   */
  protected readonly activeConfigs = computed<readonly KidTileConfig[]>(() => {
    const raw = this.choice.tiles();
    if (!this.loaded()) return raw;
    const boardIds = new Set((this.boards() ?? []).map((b) => b.id));
    const storyIds = new Set((this.stories() ?? []).map((s) => s.id));
    const talkIds = new Set((this.talkBoards() ?? []).map((t) => t.id));
    const scaleIds = new Set((this.scales() ?? []).map((s) => s.id));
    return raw.filter((tile) => {
      switch (tile.kind) {
        case 'board':
          return this.boardsFailed() || boardIds.has(tile.boardId);
        case 'story':
          return this.storiesFailed() || storyIds.has(tile.storyId);
        case 'talk':
          return this.talkFailed() || talkIds.has(tile.talkBoardId);
        case 'scale':
          return this.scalesFailed() || scaleIds.has(tile.scaleId);
        case 'shelter':
          return this.loadFailed() || this.shelterItems().length > 0;
        case 'games':
        case 'timer':
          return true;
      }
    });
  });

  /** By tile: the child of its board or story. */
  private readonly tileChildren = computed(() => {
    const names = this.profileNames();
    const children = new Map<string, string>();
    const add = (id: string, childProfileId = '') => {
      const name = names.get(childProfileId);
      if (name) children.set(id, name);
    };
    for (const { id, childProfileId } of this.boards() ?? []) {
      add(createBoardTile(id).id, childProfileId);
    }
    for (const { id, childProfileId } of this.stories() ?? []) {
      add(createStoryTile(id).id, childProfileId);
    }
    return children;
  });

  /** Copies for several children have one title, so here, and only here, a tile says whose it is. */
  protected readonly selectedTiles = computed(() =>
    resolveKidTiles(this.choice.tiles(), this.sources()).map((tile) => {
      const child = this.tileChildren().get(tile.id);
      return child
        ? { ...tile, name: `${tile.label} — ${child}`, subtitle: `${tile.subtitle} · ${child}` }
        : { ...tile, name: tile.label };
    }),
  );

  protected readonly unresolvedCount = computed(() =>
    this.loaded() ? Math.max(0, this.activeConfigs().length - this.selectedTiles().length) : 0,
  );

  protected readonly selectedIds = computed(
    () => new Set(this.activeConfigs().map((tile) => tile.id)),
  );

  protected readonly isFull = computed(() => this.activeConfigs().length >= MAX_KID_TILES);

  protected readonly filteredBoards = computed(() => {
    const profile = this.selectedProfileId();
    const list = this.boards() ?? [];
    return (profile ? list.filter((b) => b.childProfileId === profile) : list).map((board) => ({
      board,
      name: titleWithChild(board.title, board, this.profiles()),
      tileId: createBoardTile(board.id).id,
      typeLabel: boardTypeLabel(board.type),
      profileName: board.childProfileId ? this.profileNames().get(board.childProfileId) : undefined,
      symbolId: boardPicture(board),
    }));
  });

  protected readonly filteredStories = computed(() => {
    const profile = this.selectedProfileId();
    const list = this.stories() ?? [];
    return (profile ? list.filter((s) => s.childProfileId === profile) : list).map((story) => ({
      story,
      name: titleWithChild(story.title, story, this.profiles()),
      tileId: createStoryTile(story.id).id,
      pagesLabel: pageCountLabel(story.pages.length),
      profileName: story.childProfileId ? this.profileNames().get(story.childProfileId) : undefined,
      symbolId: storyPicture(story),
    }));
  });

  protected readonly talkItems = computed(() =>
    (this.talkBoards() ?? []).map((board) => ({
      board,
      tileId: createTalkTile(board.id).id,
      symbolId: talkPicture(board),
    })),
  );

  protected readonly scaleItems = computed(() =>
    (this.scales() ?? []).map((scale) => ({
      scale,
      tileId: createScaleTile(scale.id).id,
      levelsLabel: scale.levelCount === 3 ? '3 рівні' : '5 рівнів',
      symbolId: scalePicture(scale),
    })),
  );

  /** What the teacher has just made for this screen and not added yet, newest first. */
  protected readonly freshItems = computed<FreshItem[]>(() => {
    const since = this.freshSince;
    if (since === undefined) return [];
    const made = [
      ...(this.boards() ?? []).map((item) => ({
        item,
        tile: createBoardTile(item.id),
        symbolId: boardPicture(item),
      })),
      ...(this.stories() ?? []).map((item) => ({
        item,
        tile: createStoryTile(item.id),
        symbolId: storyPicture(item),
      })),
      ...(this.talkBoards() ?? []).map((item) => ({
        item,
        tile: createTalkTile(item.id),
        symbolId: talkPicture(item),
      })),
      ...(this.scales() ?? []).map((item) => ({
        item,
        tile: createScaleTile(item.id),
        symbolId: scalePicture(item),
      })),
    ];
    return made
      .filter(({ item, tile }) => item.createdAt >= since && !this.selectedIds().has(tile.id))
      .sort((a, b) => b.item.createdAt - a.item.createdAt)
      .map(({ item, tile, symbolId }) => ({
        tile,
        symbolId,
        title: titleWithChild(item.title, item, this.profiles()),
      }));
  });

  protected readonly pendingTimerTile = computed(() => createTimerTile(this.timerMinutes() * 60));

  protected readonly pendingTimerAdded = computed(() =>
    this.selectedIds().has(this.pendingTimerTile().id),
  );

  protected readonly pendingTimerLabel = computed(() =>
    shortTimerDuration(this.timerMinutes() * 60),
  );

  constructor() {
    // On leaving, silently drop references confirmed deleted from sources that loaded cleanly,
    // while preserving references belonging to any source that failed to load. Not at once: the
    // item may come back from the «Повернути» of another tab, before this page hears of it.
    inject(DestroyRef).onDestroy(() => {
      const valid = this.activeConfigs();
      if (!this.loaded() || valid.length === this.choice.tiles().length) return;
      // Not an edit: a child with the common tiles gets no set of their own by it.
      this.store.setTiles(valid, this.choice.hasOwn() ? this.choice.child() : '');
    });
  }

  protected announceScreen(): void {
    this.announcement.set(
      this.choice.hasOwn()
        ? `Показано окремі плитки цієї дитини: ${this.activeConfigs().length}.`
        : `Показано спільні плитки: ${this.activeConfigs().length}.`,
    );
  }

  protected useCommon(): void {
    const child = this.choice.child();
    const tiles = this.store.dropSet(child);
    if (!tiles) return;
    this.dropped.update((dropped) => new Map(dropped).set(child, tiles));
    this.announcement.set('Тепер ця дитина має спільні плитки. Окремі можна повернути.');
    this.focusSetButton();
  }

  protected returnOwn(): void {
    const tiles = this.dropped().get(this.choice.child());
    if (!tiles) return;
    this.commit(tiles);
    this.announcement.set('Окремі плитки повернуто.');
    this.focusSetButton();
  }

  /** The pressed button gives way to the one that takes the change back. */
  private focusSetButton(): void {
    afterNextRender(() => this.document.querySelector<HTMLElement>('.set-btn')?.focus(), {
      injector: this.injector,
    });
  }

  protected toggleBoard(board: Board, name: string): void {
    this.toggleTile(createBoardTile(board.id), name);
  }

  protected toggleStory(story: Story, name: string): void {
    this.toggleTile(createStoryTile(story.id), name);
  }

  protected toggleTalk(board: TalkBoard): void {
    this.toggleTile(createTalkTile(board.id), board.title);
  }

  protected toggleScale(scale: Scale): void {
    this.toggleTile(createScaleTile(scale.id), scale.title);
  }

  protected toggleGames(): void {
    this.toggleTile(GAMES_TILE, 'Ігри');
  }

  protected toggleShelter(): void {
    this.toggleTile(SHELTER_TILE, 'Укриття');
  }

  /** The pressed button goes away: the focus moves to the next new item, or to «Відкрити». */
  protected addFresh(item: FreshItem): void {
    this.toggleTile(item.tile, item.title);
    afterNextRender(
      () => {
        const next =
          this.document.querySelector<HTMLElement>('.fresh-btn:not(:disabled)') ??
          this.document.querySelector<HTMLElement>('.launch-btn');
        next?.focus();
      },
      { injector: this.injector },
    );
  }

  protected addTimer(): void {
    const tile = this.pendingTimerTile();
    if (this.selectedIds().has(tile.id) || this.isFull()) return;
    const next = addKidTile(this.activeConfigs(), tile);
    this.commit(next);
    this.announcement.set(`Додано: Таймер · ${this.pendingTimerLabel()}.`);
  }

  protected remove(id: string, label: string): void {
    const index = this.selectedTiles().findIndex((tile) => tile.id === id);
    const next = removeKidTile(this.activeConfigs(), id);
    this.commit(next);
    this.announcement.set(`Прибрано: ${label}.`);
    // The pressed button is gone: on to the next tile, else the last one, else the heading.
    afterNextRender(
      () => {
        const buttons = this.document.querySelectorAll<HTMLElement>('.selected-item .remove');
        const heading = this.document.getElementById('selected-heading');
        (buttons[index] ?? buttons[buttons.length - 1] ?? heading)?.focus();
      },
      { injector: this.injector },
    );
  }

  protected move(fromIndex: number, toIndex: number): void {
    const resolved = this.selectedTiles();
    const moved = resolved[fromIndex];
    const target = resolved[toIndex];
    if (!moved || !target) return;
    const current = this.activeConfigs();
    const actualFrom = current.findIndex((tile) => tile.id === moved.id);
    const actualTo = current.findIndex((tile) => tile.id === target.id);
    if (actualFrom < 0 || actualTo < 0) return;
    const next = moveKidTile(current, actualFrom, actualTo);
    this.commit(next);
    this.announcement.set(`«${moved.name}» тепер на позиції ${toIndex + 1} з ${resolved.length}.`);

    const movingUp = toIndex < fromIndex;
    const preferred = movingUp
      ? toIndex > 0
        ? 'up'
        : 'down'
      : toIndex < resolved.length - 1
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

  /** The session starts with the child screen: when its code does not load, the adult stays here. */
  protected async openKidScreen(): Promise<void> {
    if (!this.selectedTiles().length) return;
    const child = this.choice.child();
    const opened = await this.router.navigate(['/kid'], { replaceUrl: true }).catch(() => false);
    if (opened) this.kidSession.start(child);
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

  private commit(tiles: readonly KidTileConfig[]): void {
    const child = this.choice.child();
    this.choice.setTiles(tiles);
    if (!this.dropped().has(child)) return;
    const dropped = new Map(this.dropped());
    dropped.delete(child);
    this.dropped.set(dropped);
  }
}
