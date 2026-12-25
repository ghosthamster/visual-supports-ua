import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, from, of } from 'rxjs';
import { isAssistiveClick } from '../../core/assistive-click';
import { ignoreHoldRelease } from '../../core/hold-release';
import type { Board, Story } from '../../core/models';
import type { Scale } from '../../core/scale';
import { BoardRepository } from '../../core/services/board-repository';
import { ScaleRepository } from '../../core/services/scale-repository';
import { ShelterPackService } from '../../core/services/shelter-pack.service';
import { StoryRepository } from '../../core/services/story-repository';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import type { ShelterPack } from '../../core/shelter-pack';
import type { TalkBoard } from '../../core/talk-board';
import { reducedMotionSignal } from '../boards/board-motion';
import { ScreenWakeLock } from '../timer/wake-lock.service';
import { AdultExitDialog } from './adult-exit-dialog';
import {
  resolveKidTiles,
  type ResolvedKidTile,
  resolveShelterTiles,
  SHELTER_TILE,
} from './kid-home-config';
import { KidHomeStore } from './kid-home-store';
import {
  KID_GROUP_PARAM,
  KID_SHELTER_GROUP,
  KID_TILE_CHILD_STATE,
  KidSession,
} from './kid-session';
import { KidTileVisual } from './kid-tile-visual';

export const ADULT_EXIT_HOLD_MS = 2000;
const EXIT_HINT_HIDE_MS = 3000;
const HOLD_PROGRESS_STEPS = 4;
const HOLD_CLICK_GRACE_MS = 400;
/** After the tiles change in place, the second tap of a quick double tap must not open one. */
export const SWITCH_TAP_GRACE_MS = 500;

/** Full-screen child-facing home screen (`/kid`): big calm tiles, no nav, adult exit gate. */
@Component({
  selector: 'app-kid-screen-page',
  imports: [KidTileVisual, AdultExitDialog],
  templateUrl: './kid-screen-page.html',
  styleUrl: './kid-screen-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:fullscreenchange)': 'onFullscreenChange()',
  },
})
export class KidScreenPage {
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly injector = inject(Injector);
  private readonly wakeLock = inject(ScreenWakeLock);
  private readonly store = inject(KidHomeStore);
  private readonly kidSession = inject(KidSession);
  private readonly boardRepo = inject(BoardRepository);
  private readonly storyRepo = inject(StoryRepository);
  private readonly talkRepo = inject(TalkBoardRepository);
  private readonly scaleRepo = inject(ScaleRepository);

  private readonly packs = inject(ShelterPackService);

  private readonly stageRef = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly exitBtnRef = viewChild<ElementRef<HTMLButtonElement>>('exitBtn');
  private readonly adultExitDialog = viewChild(AdultExitDialog);

  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private holdStepTimer: ReturnType<typeof setInterval> | null = null;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private completedViaHold = false;
  private completedViaHoldTimer: ReturnType<typeof setTimeout> | null = null;
  private pointerIsDown = false;
  private switchedAt = 0;

  protected readonly isFullscreen = signal(false);
  protected readonly fullscreenSupported = signal(
    typeof this.document.documentElement?.requestFullscreen === 'function',
  );
  protected readonly holding = signal(false);
  protected readonly hintVisible = signal(false);
  protected readonly holdStep = signal(0);
  protected readonly reducedMotion = reducedMotionSignal();

  protected readonly holdStepScale = computed(() =>
    Math.min(1, this.holdStep() / HOLD_PROGRESS_STEPS),
  );

  protected readonly exitHintText = computed(() => {
    if (this.reducedMotion() && this.holding() && this.holdStep() > 0) {
      return `Утримуйте 2 секунди… ${this.holdStep()}/${HOLD_PROGRESS_STEPS}`;
    }
    return 'Утримуйте 2 секунди (або Enter на клавіатурі)';
  });

  /** A source could not be read, so tiles may be missing although their items still exist. */
  private readonly readFailed = signal(false);

  private readonly boards = toSignal<Board[] | undefined>(
    from(this.boardRepo.boards).pipe(catchError(() => this.unread([] as Board[]))),
  );
  private readonly stories = toSignal<Story[] | undefined>(
    from(this.storyRepo.stories).pipe(catchError(() => this.unread([] as Story[]))),
  );
  private readonly talkBoards = toSignal<TalkBoard[] | undefined>(
    from(this.talkRepo.boards).pipe(catchError(() => this.unread([] as TalkBoard[]))),
  );
  private readonly scales = toSignal<Scale[] | undefined>(
    from(this.scaleRepo.scales).pipe(catchError(() => this.unread([] as Scale[]))),
  );

  private readonly pack = toSignal<ShelterPack | undefined>(
    from(this.packs.pack).pipe(catchError(() => this.unread({} as ShelterPack))),
  );
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  protected readonly loaded = computed(
    () =>
      this.boards() !== undefined &&
      this.stories() !== undefined &&
      this.talkBoards() !== undefined &&
      this.scales() !== undefined &&
      this.pack() !== undefined,
  );

  private readonly sources = computed(() => ({
    boards: this.boards() ?? [],
    stories: this.stories() ?? [],
    talkBoards: this.talkBoards() ?? [],
    scales: this.scales() ?? [],
    shelterPack: this.pack(),
  }));
  private readonly homeTiles = computed(() => resolveKidTiles(this.store.tiles(), this.sources()));

  /**
   * The pack's items are on show. Only behind a tile the adult chose: with the tile gone (or the
   * pack emptied in another tab) the address alone opens nothing, and the usual tiles show.
   */
  protected readonly inShelter = computed(
    () =>
      this.query().get(KID_GROUP_PARAM) === KID_SHELTER_GROUP &&
      this.homeTiles().some((tile) => tile.id === SHELTER_TILE.id),
  );
  protected readonly tiles = computed(() =>
    this.inShelter() ? resolveShelterTiles(this.sources()) : this.homeTiles(),
  );

  constructor() {
    this.kidSession.start();
    void this.wakeLock.acquire();
    // With the setup or all its items deleted there is nothing to come back to after a relaunch.
    effect(() => {
      if (this.loaded() && !this.readFailed()) {
        this.kidSession.keepForRelaunch(this.homeTiles().length > 0);
      }
    });
    // Same page, new tiles: the pressed button is gone, so put the focus somewhere that makes sense.
    let shown: boolean | undefined;
    effect(() => {
      if (!this.loaded()) return;
      const inShelter = this.inShelter();
      const changed = shown !== undefined && shown !== inShelter;
      shown = inShelter;
      if (!changed) return;
      this.switchedAt = Date.now();
      const target = inShelter ? '.kid-heading' : `[data-tile="${SHELTER_TILE.id}"]`;
      afterNextRender(
        () => this.stageRef()?.nativeElement.querySelector<HTMLElement>(target)?.focus(),
        { injector: this.injector },
      );
    });
    this.destroyRef.onDestroy(() => {
      this.clearHoldTimers();
      this.clearHintTimer();
      this.clearCompletedViaHold();
      if (this.isOwnFullscreen() && typeof this.document.exitFullscreen === 'function') {
        void this.document.exitFullscreen().catch(() => undefined);
      }
      void this.wakeLock.release();
    });
  }

  private unread<T>(empty: T) {
    this.readFailed.set(true);
    return of(empty);
  }

  protected openTile(tile: ResolvedKidTile): void {
    if (this.justSwitched()) return;
    void this.router.navigate(tile.route, {
      queryParams: tile.queryParams,
      state: { [KID_TILE_CHILD_STATE]: this.kidSession.child() },
    });
  }

  /** The ignored second tap must not take the focus off the heading (or tile) it moved to. */
  protected keepFocusAfterSwitch(event: MouseEvent): void {
    if (this.justSwitched()) event.preventDefault();
  }

  private justSwitched(): boolean {
    return Date.now() - this.switchedAt < SWITCH_TAP_GRACE_MS;
  }

  /** «Назад» on the pack's screen: the chosen tiles again. */
  protected leaveShelter(): void {
    void this.router.navigate(['/kid'], { replaceUrl: true });
  }

  protected onExitPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    this.clearCompletedViaHold();
    this.pointerIsDown = true;
    this.clearHoldTimers();
    this.holding.set(true);
    this.holdStep.set(1);
    this.showHint();

    const stepIntervalMs = Math.floor(ADULT_EXIT_HOLD_MS / HOLD_PROGRESS_STEPS);
    this.holdStepTimer = setInterval(() => {
      this.holdStep.update((step) => Math.min(HOLD_PROGRESS_STEPS, step + 1));
    }, stepIntervalMs);

    this.holdTimer = setTimeout(() => {
      this.clearHoldTimers();
      this.holding.set(false);
      this.holdStep.set(0);
      this.armCompletedViaHold();
      ignoreHoldRelease(this.document.defaultView);
      this.openAdultGate();
    }, ADULT_EXIT_HOLD_MS);
  }

  protected onExitPointerUp(): void {
    this.pointerIsDown = false;
    this.clearHoldTimers();
    this.holding.set(false);
    this.holdStep.set(0);
    if (this.completedViaHold) {
      this.armCompletedViaHold();
    }
  }

  protected onExitPointerLeave(): void {
    this.clearHoldTimers();
    this.holding.set(false);
    this.holdStep.set(0);
    if (this.pointerIsDown) {
      this.pointerIsDown = false;
      this.clearCompletedViaHold();
    }
  }

  protected onExitPointerCancel(): void {
    this.pointerIsDown = false;
    this.clearCompletedViaHold();
    this.clearHoldTimers();
    this.holding.set(false);
    this.holdStep.set(0);
  }

  protected onExitClick(event: Event): void {
    if (this.completedViaHold) {
      this.clearCompletedViaHold();
      return;
    }
    // A screen reader, a switch or Space: they cannot hold, and the question still guards the exit.
    if (isAssistiveClick(event)) {
      this.openAdultGate();
      return;
    }
    this.showHint();
  }

  protected onExitEnter(event: Event): void {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.repeat) return;
    keyEvent.preventDefault();
    this.clearHoldTimers();
    this.holding.set(false);
    this.holdStep.set(0);
    this.openAdultGate();
  }

  protected async toggleFullscreen(): Promise<void> {
    const doc = this.document;
    try {
      if (this.isOwnFullscreen()) {
        if (typeof doc.exitFullscreen === 'function') {
          await doc.exitFullscreen();
        }
        this.isFullscreen.set(false);
        return;
      }
      const stage = this.stageRef()?.nativeElement;
      if (stage && typeof stage.requestFullscreen === 'function') {
        await stage.requestFullscreen();
        this.isFullscreen.set(this.isOwnFullscreen());
      }
    } catch {
      this.isFullscreen.set(this.isOwnFullscreen());
    }
  }

  protected onFullscreenChange(): void {
    this.isFullscreen.set(this.isOwnFullscreen());
  }

  protected async onAdultExitConfirmed(): Promise<void> {
    if (this.isOwnFullscreen() && typeof this.document.exitFullscreen === 'function') {
      try {
        await this.document.exitFullscreen();
      } catch {
        // Ignore fullscreen errors and still exit kid mode.
      }
    }
    this.kidSession.end();
    void this.router.navigate(['/kid/setup'], { replaceUrl: true });
  }

  private openAdultGate(): void {
    this.clearHintTimer();
    this.hintVisible.set(false);
    this.adultExitDialog()?.open(this.exitBtnRef()?.nativeElement ?? null);
  }

  private showHint(): void {
    this.hintVisible.set(true);
    this.clearHintTimer();
    this.hintTimer = setTimeout(() => {
      this.hintTimer = null;
      if (!this.holding()) {
        this.hintVisible.set(false);
      }
    }, EXIT_HINT_HIDE_MS);
  }

  private armCompletedViaHold(): void {
    this.clearCompletedViaHold();
    this.completedViaHold = true;
    this.completedViaHoldTimer = setTimeout(
      () => this.clearCompletedViaHold(),
      HOLD_CLICK_GRACE_MS,
    );
  }

  private clearCompletedViaHold(): void {
    this.completedViaHold = false;
    if (this.completedViaHoldTimer !== null) {
      clearTimeout(this.completedViaHoldTimer);
      this.completedViaHoldTimer = null;
    }
  }

  private clearHoldTimers(): void {
    if (this.holdTimer !== null) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
    if (this.holdStepTimer !== null) {
      clearInterval(this.holdStepTimer);
      this.holdStepTimer = null;
    }
  }

  private clearHintTimer(): void {
    if (this.hintTimer !== null) {
      clearTimeout(this.hintTimer);
      this.hintTimer = null;
    }
  }

  private isOwnFullscreen(): boolean {
    const stage = this.stageRef()?.nativeElement;
    return Boolean(stage && this.document.fullscreenElement === stage);
  }
}
