import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  Injector,
  input,
  OnInit,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FeedbackSoundService } from '../../core/services/feedback-sound.service';
import { silentWordsNote } from '../../core/silent-words';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { ShowBoard } from '../boards/show-board/show-board';
import { KidReturn } from '../kid-home/kid-return';
import { KidSession } from '../kid-home/kid-session';
import { SymbolImage } from '../symbols/symbol-image';
import { buildRound, type GameConfig, GAMES } from './game-config';
import { type CardDrag, dropTarget, startCardDrag } from './drop-target';
import { FeedbackBurst } from './feedback-burst';
import { OneSound } from './one-sound';
import type { Pool } from './rounds';
import { showPrompt } from './show-prompt';

@Component({
  selector: 'app-game-play',
  imports: [FeedbackBurst, KidReturn, ShowBoard, SymbolImage],
  providers: [UkSpeechService],
  templateUrl: './game-play.html',
  styleUrl: './game-play.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GamePlay implements OnInit {
  readonly config = input.required<GameConfig>();
  readonly pools = input.required<Pool[]>();
  readonly exit = output<void>();
  protected readonly kid = inject(KidSession).active;
  private readonly speech = inject(UkSpeechService);
  protected readonly cues = inject(FeedbackSoundService);
  private readonly sounds = new OneSound();
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly topCard = viewChild<ElementRef<HTMLButtonElement>>('topCard');
  private readonly feedbackArea = viewChild<ElementRef<HTMLElement>>('feedbackArea');
  private readonly seed = signal(Math.floor(Math.random() * 2 ** 32));
  private closeCards?: ReturnType<typeof setTimeout>;
  private drag?: CardDrag;
  private dragged = false;
  private suppressClick = false;

  protected readonly game = computed(() => this.config().game);
  protected readonly title = computed(() => GAMES.find((item) => item.id === this.game())!.title);
  // New pictures can join the next deal without changing cards mid-turn.
  protected readonly round = computed(() =>
    buildRound(this.config(), untracked(this.pools), this.seed()),
  );
  /** «Покажи, де яблуко» or «Покажи: читати». */
  private readonly task = computed(() => showPrompt(this.round().cards[this.round().answer!]));
  protected readonly prompt = computed(() =>
    this.game() === 'show' ? this.task().text : this.title(),
  );
  /** What this deal says aloud but nothing can say: no voice file and no device voice. */
  protected readonly silentNote = computed(() => {
    const { cards } = this.round();
    return silentWordsNote(
      this.speech.silent([
        ...(this.game() === 'show' ? this.task().segments : []),
        ...(this.config().speech ? cards.map((card) => card.labelUk) : []),
      ]),
    );
  });
  protected readonly columns = computed(() => {
    const n = this.round().cards.length;
    return n <= 3 ? n : n === 4 ? 2 : n <= 6 ? 3 : 4;
  });
  /** On a phone held sideways: one row, and two for the pairs. */
  protected readonly wideColumns = computed(() => {
    const n = this.round().cards.length;
    return this.game() === 'pairs' ? n / 2 : n;
  });
  protected readonly opened = signal<number[]>([]);
  protected readonly matched = signal<number[]>([]);
  protected readonly position = signal(0);
  protected readonly selected = signal(false);
  protected readonly offset = signal('');
  /** The bin a drop would land in right now, highlighted while dragging. */
  protected readonly dropBin = signal<number | null>(null);
  /** The card or bin that wiggles; the wiggle ends by itself. */
  protected readonly retry = signal<number | null>(null);
  /** Cards or bins marked «try again». The mark stays until the child's next action. */
  protected readonly missed = signal<number[]>([]);
  /** Cards or bins that were just right: they get a ✓ and a small burst of stars. */
  protected readonly fresh = signal<number[]>([]);
  protected readonly feedback = signal<'retry' | 'success' | null>(null);
  protected readonly announcement = signal('');
  private attempts = 0;
  protected readonly done = computed(() => {
    const { cards } = this.round();
    if (this.game() === 'pairs') return this.matched().length === cards.length;
    if (this.game() === 'sort') return this.position() === cards.length;
    return this.matched().length > 0;
  });
  protected readonly examples = computed(() => {
    const placed = this.round().cards.slice(0, this.position()).reverse();
    return this.round().bins?.map(
      (bin) => placed.find((card) => bin.cards.includes(card)) ?? bin.example,
    );
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.closeCards));
  }

  ngOnInit() {
    if (this.game() === 'show') this.repeat();
  }

  protected repeat() {
    if (this.game() !== 'show') return this.sounds.speak(this.prompt());
    // The prompt's words and the card's word have voice files; the device reads the whole prompt.
    this.sounds.speak(this.task());
  }

  protected restart() {
    clearTimeout(this.closeCards);
    this.sounds.stop();
    const previous = this.round();
    // A small custom pool can yield the same order on successive seeds.
    for (let i = 0; i < 32; i++) {
      this.seed.update((value) => (value + 1) >>> 0);
      if (
        this.round().cards.length !== previous.cards.length ||
        this.round().answer !== previous.answer ||
        this.round().cards.some((card, index) => card.id !== previous.cards[index].id)
      )
        break;
    }
    this.opened.set([]);
    this.matched.set([]);
    this.selected.set(false);
    this.position.set(0);
    this.clearMarks();
    this.cancelDrag();
    this.suppressClick = false;
    this.announcement.set('');
    this.attempts = 0;
    if (this.game() === 'show') this.repeat();
    this.focusCard();
  }

  protected choose(index: number) {
    if (this.done() || this.matched().includes(index)) return;
    const card = this.round().cards[index];
    if (this.config().speech) this.sounds.speak(card.labelUk);
    else this.sounds.hush();
    if (this.game() !== 'pairs') {
      if (index !== this.round().answer) return this.again([index], index, card.labelUk);
      this.matched.set([index]);
      this.success([index], card.labelUk);
      return;
    }
    const [first, second] = this.opened();
    if (first === undefined || second !== undefined) {
      clearTimeout(this.closeCards);
      this.opened.set([index]);
      this.announcement.set('Відкрито: ' + card.labelUk);
      this.clearMarks();
    } else if (first !== index) {
      if (this.round().cards[first].id === card.id) {
        this.matched.update((previous) => [...previous, first, index]);
        this.opened.set([]);
        this.success([first, index], 'Відкрито: ' + card.labelUk);
      } else {
        this.opened.set([first, index]);
        this.again([first, index], index, 'Відкрито: ' + card.labelUk);
        this.closeCards = setTimeout(() => {
          this.opened.set([]);
          this.clearMarks();
          this.announcement.set('');
        }, 1400);
      }
    }
  }

  protected selectCard(event?: MouseEvent) {
    // Safari may dispatch a plain MouseEvent after pointerup and lostpointercapture.
    // A new pointerdown starts a real tap. Keyboard clicks have detail zero.
    if (event?.detail && this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    if (this.done()) return;
    this.selected.set(true);
    this.clearMarks();
    if (this.config().speech) this.sounds.speak(this.round().cards[this.position()].labelUk);
  }

  protected place(index: number) {
    if (this.done() || !this.selected()) return;
    const bin = this.round().bins![index];
    const card = this.round().cards[this.position()];
    const choice = card.labelUk + ', ' + bin.name;
    if (!bin.cards.includes(card)) return this.again([index], index, choice);
    this.position.update((value) => value + 1);
    this.selected.set(false);
    this.success([index], choice);
    if (!this.done()) this.focusCard();
  }

  private clearMarks() {
    this.retry.set(null);
    this.missed.set([]);
    this.fresh.set([]);
    this.feedback.set(null);
  }

  /** `marked`: the cards or bins that were right. They keep their ✓ until the next action. */
  private success(marked: number[], choice: string) {
    this.retry.set(null);
    this.missed.set([]);
    this.fresh.set(marked);
    this.feedback.set('success');
    this.attempts = 0;
    this.announcement.set(choice + (this.done() ? ' — готово!' : ' — чудово!'));
    if (this.done()) {
      this.sounds.cue('done');
      afterNextRender(() => this.feedbackArea()?.nativeElement.focus(), {
        injector: this.injector,
      });
    } else {
      this.sounds.cue('right');
    }
  }

  /** `marked`: what stays marked «try again»; `index`: the one that wiggles. */
  private again(marked: number[], index: number, choice: string) {
    this.retry.set(index);
    this.missed.set(marked);
    this.fresh.set([]);
    this.feedback.set('retry');
    this.sounds.cue('again');
    this.announcement.set('Спроба ' + ++this.attempts + '. ' + choice + ' — спробуй ще раз');
  }

  /** Only the card's own wiggle ends it; the badge and the stars have animations of their own. */
  protected endWiggle(event: Event) {
    if (event.target === event.currentTarget) this.retry.set(null);
  }

  protected setCues(on: boolean) {
    this.cues.setEnabled(on);
    if (on) this.sounds.sample();
  }

  private focusCard() {
    afterNextRender(() => this.topCard()?.nativeElement.focus(), { injector: this.injector });
  }

  protected startDrag(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0) return;
    this.cancelDrag();
    this.suppressClick = false;
    this.drag = startCardDrag(event);
  }

  protected moveDrag(event: PointerEvent) {
    if (this.drag?.pointer !== event.pointerId) return;
    const x = event.clientX - this.drag.x;
    const y = event.clientY - this.drag.y;
    if (!this.dragged && Math.hypot(x, y) < 8) return;
    if (!this.dragged) this.selectCard();
    this.dragged = true;
    this.offset.set('translate(' + x + 'px,' + y + 'px)');
    this.dropBin.set(dropTarget(this.document, this.drag, event, 'data-bin'));
  }

  protected endDrag(event: PointerEvent) {
    if (this.drag?.pointer !== event.pointerId) return;
    const dragged = this.dragged;
    // Measure where the card was let go while it is still at its dragged position.
    const bin = dragged ? dropTarget(this.document, this.drag, event, 'data-bin') : null;
    this.cancelDrag();
    if (!dragged) return;
    this.suppressClick = true;
    if (bin !== null) this.place(bin);
  }

  protected cancelDrag(event?: PointerEvent) {
    if (event && event.pointerId !== this.drag?.pointer) return;
    this.drag = undefined;
    this.dragged = false;
    this.offset.set('');
    this.dropBin.set(null);
  }
}
