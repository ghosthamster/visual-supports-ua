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
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { recordingIdsOf } from '../../core/recording';
import { RecordingRepository } from '../../core/services/recording-repository';
import { FeedbackSoundService } from '../../core/services/feedback-sound.service';
import { silentWordsNote } from '../../core/silent-words';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { nextSequenceSeed } from '../activities/generator';
import { fitsPlace, isRightOrder } from '../activities/sequences';
import { ShowBoard } from '../boards/show-board/show-board';
import { KidReturn } from '../kid-home/kid-return';
import { KidSession } from '../kid-home/kid-session';
import { RecordingClips } from '../recording/recording-clips';
import { SymbolImage } from '../symbols/symbol-image';
import { type CardDrag, dropTarget, startCardDrag } from './drop-target';
import { FeedbackBurst } from './feedback-burst';
import type { GameConfig } from './game-config';
import { OneSound } from './one-sound';
import { sequenceRound, type SequenceSource, type SequenceStepCard } from './rounds';

export const SEQUENCE_TITLE = 'Що спочатку?';
const DRAG_THRESHOLD = 8;

@Component({
  selector: 'app-sequence-play',
  imports: [FeedbackBurst, KidReturn, ShowBoard, SymbolImage],
  providers: [UkSpeechService],
  templateUrl: './sequence-play.html',
  styleUrl: './sequence-play.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SequencePlay {
  readonly config = input.required<GameConfig>();
  readonly sequences = input.required<SequenceSource[]>();
  readonly exit = output<void>();
  protected readonly kid = inject(KidSession).active;
  private readonly speech = inject(UkSpeechService);
  protected readonly cues = inject(FeedbackSoundService);
  private readonly sounds = new OneSound();
  private readonly recordings = inject(RecordingRepository);
  /** The teacher's recordings of the steps of their own schedule. */
  private readonly clips = new RecordingClips();
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly slotButtons = viewChildren<ElementRef<HTMLButtonElement>>('slotButton');
  private readonly trayButtons = viewChildren<ElementRef<HTMLButtonElement>>('trayButton');
  private readonly advanceButton = viewChild<ElementRef<HTMLButtonElement>>('advanceButton');
  private readonly checkButton = viewChild<ElementRef<HTMLButtonElement>>('checkButton');
  // The sequence is kept by id: the list may grow while pictures load, which would shift positions.
  private readonly currentId = linkedSignal(() => untracked(this.sequences)[0]?.id);
  private readonly seed = signal(Math.floor(Math.random() * 2 ** 32));
  private drag?: CardDrag & { step: number };
  /** The card whose click is expected to follow a drop; that one click is ignored. */
  private suppressedStep: number | null = null;
  private attempts = 0;

  protected readonly title = SEQUENCE_TITLE;
  protected readonly errorless = computed(() => this.config().sequence.errorless);
  // New pictures can join the next deal without changing the cards mid-turn.
  protected readonly round = computed(() => {
    const list = untracked(this.sequences);
    const id = this.currentId();
    return sequenceRound(
      list.find((source) => source.id === id) ?? list[0],
      this.config().counts.sequence,
      this.seed(),
    );
  });
  /** Captions that nothing can say: no recording, no voice file and no device voice. */
  protected readonly silentNote = computed(() =>
    this.config().speech
      ? silentWordsNote(
          this.speech.silent(
            this.round().steps.flatMap((step) =>
              this.clips.has(step.recordingId) ? [] : [step.label],
            ),
          ),
        )
      : '',
  );
  protected readonly several = computed(() => this.sequences().length > 1);
  protected readonly columns = computed(() => this.round().steps.length);
  /** Only a teacher's schedule can be this long: more cards a row, with smaller captions. */
  protected readonly many = computed(() => this.columns() > 6);
  // Phones show three cards a row, or two when four steps would otherwise leave one alone.
  protected readonly phoneColumns = computed(() =>
    this.many() ? 4 : this.columns() === 4 ? 2 : Math.min(this.columns(), 3),
  );

  /** Slot `i` holds the index of the step that lies there, or null. */
  protected readonly placed = linkedSignal<(number | null)[]>(() =>
    Array<number | null>(this.round().steps.length).fill(null),
  );
  protected readonly selected = signal<number | null>(null);
  /** The wiggle after a wrong place; it ends by itself. */
  protected readonly retry = signal<{ card: number; slot: number } | null>(null);
  /** The card and place of the last wrong try. The mark stays until the child's next action. */
  protected readonly missed = signal<{ card: number; slot: number } | null>(null);
  /** Places that are right and show a ✓ until the next action: the one just filled, or after a check. */
  protected readonly confirmed = signal<number[]>([]);
  /** The place just filled correctly; a small burst of stars flies out of it. */
  protected readonly burst = signal<number | null>(null);
  /** Slots that «Перевірити» found out of place; neutral, and cleared by the next move. */
  protected readonly marked = signal<number[]>([]);
  protected readonly finished = signal(false);
  protected readonly feedback = signal<'retry' | 'success' | 'look' | null>(null);
  protected readonly announcement = signal('');
  protected readonly offset = signal('');
  protected readonly dragging = signal<number | null>(null);
  /** The slot a drop would land in right now, highlighted while dragging. */
  protected readonly dropSlot = signal<number | null>(null);
  protected readonly full = computed(() => this.placed().every((step) => step !== null));
  protected readonly hint = computed(() => {
    if (this.selected() !== null) return 'Обери місце';
    if (!this.errorless() && this.full()) return 'Натисни «Перевірити»';
    return 'Що спочатку? Натисни картку, потім місце';
  });

  constructor() {
    effect(() => this.clips.load(this.recordings, recordingIdsOf(this.round().steps)));
    inject(DestroyRef).onDestroy(() => this.clips.dispose());
  }

  protected stepAt(slot: number): SequenceStepCard | undefined {
    const step = this.placed()[slot];
    return step === null ? undefined : this.round().steps[step];
  }

  // A filled place starts with its visible text, the number and the caption, as an accessible name should.
  protected slotLabel(slot: number) {
    const step = this.stepAt(slot);
    const flag = this.marked().includes(slot)
      ? ', подивись ще раз'
      : this.confirmed().includes(slot) && !this.errorless()
        ? ', правильно'
        : '';
    // A wrong try is announced by the status line; the names of the card and place stay as they are.
    return step ? slot + 1 + ' ' + step.label + flag : 'Місце ' + (slot + 1) + ', порожнє';
  }

  protected isLocked(slot: number) {
    return this.finished() || (this.errorless() && this.placed()[slot] !== null);
  }

  /** Same sequence, new order of cards. */
  protected restart() {
    const { id, steps } = this.round();
    const seed = nextSequenceSeed(steps.length, this.seed(), (order) => isRightOrder(steps, order));
    this.reset(id, seed);
  }

  /** Moves past the sequence being played, wherever it now lies in the list. */
  protected next() {
    const list = untracked(this.sequences);
    const at = list.findIndex((source) => source.id === this.round().id);
    this.reset(list[(at + 1) % list.length].id, (this.seed() + 1) >>> 0);
  }

  private reset(id: string, seed: number) {
    this.sounds.stop();
    this.currentId.set(id);
    this.seed.set(seed);
    this.selected.set(null);
    this.retry.set(null);
    this.marked.set([]);
    this.missed.set(null);
    this.confirmed.set([]);
    this.burst.set(null);
    this.finished.set(false);
    this.feedback.set(null);
    this.announcement.set('');
    this.attempts = 0;
    this.cancelDrag();
    this.suppressedStep = null;
    this.focusTray();
  }

  /** Taps and keyboard presses toggle the selection. */
  protected pick(step: number, event?: MouseEvent) {
    // Safari may dispatch a plain MouseEvent after pointerup and lostpointercapture.
    // A new pointerdown starts a real tap. Keyboard clicks have detail zero.
    if (event?.detail && this.suppressedStep === step) {
      this.suppressedStep = null;
      return;
    }
    if (this.selected() === step) {
      this.selected.set(null);
      this.announcement.set('Вибір скасовано');
      return;
    }
    this.select(step);
    // Keyboard users go on to the first empty place; the answer is not given away.
    if (!event?.detail) this.focusSlot(this.placed().indexOf(null));
  }

  private select(step: number) {
    if (this.finished() || this.placed().includes(step)) return;
    this.selected.set(step);
    this.retry.set(null);
    this.feedback.set(null);
    this.clearMarks();
    this.say(this.round().steps[step]);
    this.announcement.set(this.round().steps[step].label + '. Обери місце');
  }

  protected tapSlot(slot: number) {
    if (this.finished()) return;
    const card = this.selected();
    if (card === null) {
      const step = this.stepAt(slot);
      if (!step) {
        this.announcement.set('Спочатку обери картку');
      } else if (!this.errorless()) {
        // Without errorless help, a card can be taken back and moved.
        this.placed.update((value) => value.map((item, i) => (i === slot ? null : item)));
        this.clearMarks();
        this.feedback.set(null);
        this.announcement.set(step.label + ' повернено до карток');
        this.focusTray();
      }
      return;
    }
    if (this.isLocked(slot)) return;
    if (this.errorless()) this.placeCorrectly(card, slot);
    else this.placeFreely(card, slot);
  }

  private placeCorrectly(card: number, slot: number) {
    const step = this.round().steps[card];
    if (!fitsPlace(this.round().steps, card, slot)) {
      // The card goes back to the tray with a neutral wiggle.
      this.selected.set(null);
      this.retry.set({ card, slot });
      this.missed.set({ card, slot });
      this.confirmed.set([]);
      this.burst.set(null);
      this.feedback.set('retry');
      this.sounds.cue('again');
      this.announcement.set(
        'Спроба ' + ++this.attempts + '. ' + step.label + ': спробуй інше місце',
      );
      this.focusTray();
      return;
    }
    this.put(card, slot);
    this.say(step);
    this.missed.set(null);
    this.confirmed.set([slot]);
    this.burst.set(slot);
    this.feedback.set('success');
    this.attempts = 0;
    if (this.full()) return this.complete(step.label);
    this.sounds.cue('right');
    this.announcement.set(step.label + ' — чудово!');
    this.focusTray();
  }

  private placeFreely(card: number, slot: number) {
    const step = this.round().steps[card];
    this.put(card, slot);
    this.clearMarks();
    this.feedback.set(null);
    this.say(step);
    const place = step.label + ', місце ' + (slot + 1);
    if (this.full()) {
      this.announcement.set(place + '. Усі місця заповнені. Натисни «Перевірити»');
      afterNextRender(() => this.checkButton()?.nativeElement.focus(), { injector: this.injector });
    } else {
      this.announcement.set(place);
      this.focusTray();
    }
  }

  /** Puts the card in the slot. A card already lying there goes back to the tray. */
  private put(card: number, slot: number) {
    this.placed.update((value) => value.map((item, i) => (i === slot ? card : item)));
    this.selected.set(null);
    this.retry.set(null);
  }

  protected check() {
    if (this.finished() || !this.full()) return;
    const { steps } = this.round();
    const right = this.placed().map((step, slot) => step !== null && fitsPlace(steps, step, slot));
    const wrong = right.flatMap((ok, slot) => (ok ? [] : [slot + 1]));
    this.confirmed.set(right.flatMap((ok, slot) => (ok ? [slot] : [])));
    if (!wrong.length) return this.complete();
    this.marked.set(wrong.map((slot) => slot - 1));
    this.feedback.set('look');
    this.sounds.cue('again');
    this.announcement.set(
      'Подивись ще раз: ' + (wrong.length > 1 ? 'місця ' : 'місце ') + wrong.join(', '),
    );
    this.focusSlot(wrong[0] - 1);
  }

  private complete(last?: string) {
    this.finished.set(true);
    this.feedback.set('success');
    this.marked.set([]);
    this.sounds.cue('done');
    this.announcement.set((last ? last + ' — ' : '') + 'Готово!');
    afterNextRender(() => this.advanceButton()?.nativeElement.focus(), { injector: this.injector });
  }

  private clearMarks() {
    if (this.marked().length) this.marked.set([]);
    if (this.confirmed().length) this.confirmed.set([]);
    this.missed.set(null);
    this.burst.set(null);
    if (this.feedback() === 'look') this.feedback.set(null);
  }

  /**
   * The teacher's recording of the step, else its caption. Every built-in caption has its own voice
   * file, so the child hears exactly what the card says.
   */
  private say({ label, recordingId }: SequenceStepCard) {
    if (!this.config().speech) return;
    const recording = this.clips.get(recordingId);
    this.sounds.speak(recording ? { text: label, recording } : label);
  }

  private focusSlot(slot: number) {
    afterNextRender(() => this.slotButtons()[slot]?.nativeElement.focus(), {
      injector: this.injector,
    });
  }

  private focusTray() {
    afterNextRender(
      () => {
        const placed = this.placed();
        const position = this.round().deck.findIndex((step) => !placed.includes(step));
        this.trayButtons()[position]?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected startDrag(event: PointerEvent, step: number) {
    if (!event.isPrimary || event.button !== 0) return;
    this.cancelDrag();
    this.suppressedStep = null;
    this.drag = { ...startCardDrag(event), step };
  }

  protected moveDrag(event: PointerEvent) {
    if (this.drag?.pointer !== event.pointerId) return;
    const x = event.clientX - this.drag.x;
    const y = event.clientY - this.drag.y;
    if (this.dragging() === null) {
      if (Math.hypot(x, y) < DRAG_THRESHOLD) return;
      this.select(this.drag.step);
      this.dragging.set(this.drag.step);
    }
    this.offset.set('translate(' + x + 'px,' + y + 'px)');
    const slot = dropTarget(this.document, this.drag, event, 'data-slot');
    this.dropSlot.set(slot !== null && !this.isLocked(slot) ? slot : null);
  }

  protected endDrag(event: PointerEvent) {
    if (this.drag?.pointer !== event.pointerId) return;
    const dragged = this.dragging();
    // Measure where the card was let go while it is still at its dragged position.
    const slot = dragged === null ? null : dropTarget(this.document, this.drag, event, 'data-slot');
    this.cancelDrag();
    if (dragged === null) return;
    this.suppressedStep = dragged;
    if (slot !== null) this.tapSlot(slot);
  }

  protected cancelDrag(event?: PointerEvent) {
    if (event && event.pointerId !== this.drag?.pointer) return;
    this.drag = undefined;
    this.dragging.set(null);
    this.offset.set('');
    this.dropSlot.set(null);
  }

  protected setCues(on: boolean) {
    this.cues.setEnabled(on);
    if (on) this.sounds.sample();
  }

  /** Only the card's own wiggle ends it; the badge and the stars have animations of their own. */
  protected endWiggle(event: Event) {
    if (event.target === event.currentTarget) this.retry.set(null);
  }
}
