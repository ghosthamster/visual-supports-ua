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
  signal,
  untracked,
  ViewEncapsulation,
} from '@angular/core';
import { isAssistiveClick } from '../../core/assistive-click';
import { recordingIdsOf } from '../../core/recording';
import { RecordingRepository } from '../../core/services/recording-repository';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { weekColumns } from '../../core/week';
import { BoardView, resolveItemLabel, ScheduleViewSwitch, ShowBoard } from '../boards';
import { RecordingClips } from '../recording/recording-clips';
import { BoardLoadState } from './board-load-state';
import { BoardSession, RELOAD_ON_CONFLICT } from './board-session';

/** A tap this soon after the cards were rearranged was meant for what was there before. */
const REARRANGED_MS = 400;

@Component({
  selector: 'app-board-show-page',
  imports: [BoardLoadState, BoardView, ScheduleViewSwitch, ShowBoard],
  providers: [BoardSession, UkSpeechService, { provide: RELOAD_ON_CONFLICT, useValue: true }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './board-show-page.scss',
  host: {
    '(window:beforeunload)': 'session.guardUnload($event)',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
  template: `
    @if (session.preview(); as board) {
      <app-show-board
        [title]="board.title"
        [highContrast]="board.style.highContrast"
        [boardColor]="board.style.boardColor"
        [closeOnExit]="false"
        [showReset]="hasDone()"
        [speechEnabled]="hasVoice() ? voiceOn() : undefined"
        (speechEnabledChange)="setVoice($event)"
        (exit)="speech()?.stop(); session.goBack()"
        (resetBoard)="reset()"
      >
        <!-- The adult can change how a schedule is shown; the child's screen has no such button. -->
        @if (board.type === 'schedule' && !session.fromKid()) {
          <app-schedule-view-switch
            showToolbar
            [current]="board.style.showMode ?? 'all'"
            (modeChange)="session.setShowMode($event)"
          />
        }
        @if (session.status() === 'failed') {
          <div class="save-error" role="alert">
            Не вдалося зберегти зміни.
            <button class="vs-btn" type="button" (click)="session.flush()">Повторити</button>
          </div>
        }
        <div class="presentation">
          <app-board-view
            [board]="board"
            [symbolImages]="session.images()"
            [symbolLabels]="session.labels()"
            mode="show"
            [(day)]="session.day"
            (dayChange)="speech()?.stop()"
            (toggleDone)="toggle($event)"
            (hear)="say($event)"
            (resetAll)="reset()"
            (choiceSelect)="choose($event)"
          />
        </div>
      </app-show-board>
    } @else {
      <app-board-load-state />
    }
  `,
})
export class BoardShowPage {
  readonly session = inject(BoardSession);
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly recordings = inject(RecordingRepository);
  /** The teacher's recordings on this board, preloaded when it opens. */
  private readonly clips = new RecordingClips();
  private readonly voices = computed(() => {
    const board = this.session.preview();
    // Tokens and the reward are not words the child taps.
    if (!board || board.type === 'token') return [];
    return recordingIdsOf(board.items.filter((item) => item.symbolId));
  });
  /** Boards are silent, except for the cards the teacher has recorded. */
  protected readonly hasVoice = computed(() => this.voices().length > 0);
  protected readonly voiceOn = signal(true);
  /** Created only for a board with recordings: it loads the list of voice files. */
  protected readonly speech = computed(() =>
    this.hasVoice() ? untracked(() => this.injector.get(UkSpeechService)) : undefined,
  );

  constructor() {
    effect(() => this.clips.load(this.recordings, this.voices()));
    effect(() => this.speech()?.setEnabled(this.voiceOn()));
    inject(DestroyRef).onDestroy(() => this.clips.dispose());
    this.keepFocus();
    this.guardRearranged();
  }

  /**
   * An edit in another tab may put another card under a finger that is already on its way. That tap
   * does nothing, rather than tick a card the child has not seen there.
   */
  private guardRearranged(): void {
    let until = 0;
    effect(() => {
      if (this.session.rearranged()) until = performance.now() + REARRANGED_MS;
    });
    const onClick = (event: Event) => {
      if (performance.now() >= until || isAssistiveClick(event)) return;
      if (!(event.target as Element | null)?.closest?.('.presentation')) return;
      event.stopImmediatePropagation();
      event.preventDefault();
    };
    this.document.addEventListener('click', onClick, true);
    inject(DestroyRef).onDestroy(() => this.document.removeEventListener('click', onClick, true));
  }

  /**
   * A version from another tab may move the focused card or take it away. The effect runs before it
   * is drawn: afterwards the focus goes back to that card, or to the first one, without scrolling.
   */
  private keepFocus(): void {
    effect(() => {
      if (!this.session.followed()) return;
      const held = this.document.activeElement as HTMLElement | null;
      const area = held?.closest('.presentation');
      if (!held || !area) return;
      afterNextRender(
        () => {
          if (this.document.activeElement?.closest('dialog')) return;
          const target = held.isConnected ? held : area.querySelector<HTMLElement>('button');
          target?.focus({ preventScroll: true });
        },
        { injector: this.injector },
      );
    });
  }

  protected setVoice(on: boolean): void {
    this.voiceOn.set(on);
    // At once: the child must not hear the rest.
    this.speech()?.setEnabled(on);
  }

  protected toggle(index: number): void {
    const board = this.session.preview();
    // «Зараз і далі» and «По одному кроку» move on to another picture: the voice of the finished
    // step would sound over it. They have a button of their own to listen.
    if (board?.type === 'schedule' && (board.style.showMode ?? 'all') !== 'all') {
      this.speech()?.stop();
    } else {
      this.say(index);
    }
    this.session.toggle(index);
  }

  protected choose(index: number | null): void {
    this.say(index);
    this.session.selectChoice(index);
  }

  protected reset(): void {
    this.speech()?.stop();
    this.session.resetDone();
  }

  /** Only on a tap, never by itself. A card without a recording just ends the one before it. */
  protected say(index: number | null): void {
    const speech = this.speech();
    if (index === null) return speech?.stop();
    const item = this.session.preview()?.items[index];
    if (!speech || !item?.symbolId) return;
    if (!item.recordingId) return speech.stop();
    speech.speak({
      text: resolveItemLabel(item, this.session.labels()),
      recording: this.clips.get(item.recordingId),
    });
  }

  protected readonly hasDone = computed(() => {
    const board = this.session.preview();
    const items =
      board?.type === 'week' ? weekColumns(board)[this.session.day()]?.items : board?.items;
    return !!items?.some((item) => item.done);
  });

  protected onVisibilityChange(): void {
    if (document.visibilityState === 'visible') void this.session.checkForChanges();
  }
}
