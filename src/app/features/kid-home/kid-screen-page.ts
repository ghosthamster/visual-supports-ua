import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { catchError, from, of } from 'rxjs';
import type { Board, Story } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { StoryRepository } from '../../core/services/story-repository';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import type { TalkBoard } from '../../core/talk-board';
import { ShowBoard } from '../boards/show-board/show-board';
import { ScreenWakeLock } from '../timer/wake-lock.service';
import {
  KID_HOME_STORAGE_KEY,
  type KidHomeConfig,
  loadKidHomeConfig,
  resolveKidTiles,
  type ResolvedKidTile,
} from './kid-home-config';
import { KidTileVisual } from './kid-tile-visual';

/** Full-screen child-facing home screen (`/kid`): big calm tiles, no nav, guarded adult exit. */
@Component({
  selector: 'app-kid-screen-page',
  imports: [ShowBoard, KidTileVisual],
  templateUrl: './kid-screen-page.html',
  styleUrl: './kid-screen-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:storage)': 'onStorage($event)',
  },
})
export class KidScreenPage {
  private readonly router = inject(Router);
  private readonly wakeLock = inject(ScreenWakeLock);
  private readonly boardRepo = inject(BoardRepository);
  private readonly storyRepo = inject(StoryRepository);
  private readonly talkRepo = inject(TalkBoardRepository);

  private readonly config = signal<KidHomeConfig>(loadKidHomeConfig());

  private readonly boards = toSignal<Board[] | undefined>(
    from(this.boardRepo.boards).pipe(catchError(() => of([] as Board[]))),
  );
  private readonly stories = toSignal<Story[] | undefined>(
    from(this.storyRepo.stories).pipe(catchError(() => of([] as Story[]))),
  );
  private readonly talkBoards = toSignal<TalkBoard[] | undefined>(
    from(this.talkRepo.boards).pipe(catchError(() => of([] as TalkBoard[]))),
  );

  protected readonly loaded = computed(
    () =>
      this.boards() !== undefined &&
      this.stories() !== undefined &&
      this.talkBoards() !== undefined,
  );

  protected readonly tiles = computed(() =>
    resolveKidTiles(this.config().tiles, {
      boards: this.boards() ?? [],
      stories: this.stories() ?? [],
      talkBoards: this.talkBoards() ?? [],
    }),
  );

  constructor() {
    void this.wakeLock.acquire();
    inject(DestroyRef).onDestroy(() => {
      void this.wakeLock.release();
    });
  }

  protected onStorage(event: StorageEvent): void {
    if (event.key === null || event.key === KID_HOME_STORAGE_KEY) {
      this.config.set(loadKidHomeConfig());
    }
  }

  protected openTile(tile: ResolvedKidTile): void {
    void this.router.navigate(tile.route, { queryParams: tile.queryParams });
  }

  protected exitToSetup(): void {
    void this.router.navigate(['/kid/setup'], { replaceUrl: true });
  }
}
