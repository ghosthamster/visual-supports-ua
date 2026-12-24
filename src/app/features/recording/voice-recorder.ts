import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  type OnChanges,
  type OnDestroy,
  type SimpleChanges,
  output,
  signal,
} from '@angular/core';
import { MAX_RECORDING_MS, type RecordingRecord } from '../../core/recording';
import { RecordingRepository } from '../../core/services/recording-repository';
import {
  type RecordedClip,
  VoiceRecorderService,
} from '../../core/services/voice-recorder.service';
import { saveErrorMessage } from '../../core/storage-errors';

/** The screen reader is told when this many seconds are left. */
const WARN_SECONDS_LEFT = 3;

/** Asked before leaving an editor while an interrupted recording waits for a decision. */
export const FRAGMENT_QUESTION =
  'Уривок перерваного запису ще не збережено, і він зникне. Вийти без нього?';

/**
 * Record, play back, re-record and delete a teacher's own voice for one card or level. The clip
 * is stored right away; the owner decides what happens to replaced, removed or unsaved clips.
 * Destroying the component (closing the dialog, leaving the page) cancels a running recording,
 * releases the microphone and stops playback; nothing started here outlives it.
 */
@Component({
  selector: 'app-voice-recorder',
  providers: [VoiceRecorderService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="recorder" role="group" [attr.aria-label]="'Власний голос: ' + label()">
      @if (recorder.state() === 'recording') {
        <p role="timer" class="time">Іде запис: {{ seconds() }} с із {{ max }} с</p>
        <div class="row">
          <button type="button" class="vs-btn" data-primary (click)="recorder.stop()">
            Зупинити запис
          </button>
          <button type="button" class="vs-btn vs-btn--secondary" (click)="cancelRecording()">
            Скасувати
          </button>
        </div>
      } @else if (fragment(); as clip) {
        <p role="alert" class="time">
          Запис перервався: мікрофон вимкнувся. Уривок ще не збережено ({{ fragmentSeconds(clip) }}
          с).
          @if (recordingId()) {
            Попередній запис лишився без змін.
          }
        </p>
        <div class="row">
          <button
            type="button"
            class="vs-btn vs-btn--secondary"
            data-primary
            [disabled]="working()"
            (click)="togglePlay()"
          >
            {{ playing() ? 'Зупинити' : 'Прослухати уривок' }}
          </button>
          <button
            type="button"
            class="vs-btn vs-btn--secondary"
            [disabled]="working()"
            (click)="record()"
          >
            Записати ще раз
          </button>
          <button
            type="button"
            class="vs-btn vs-btn--secondary"
            [disabled]="working()"
            (click)="useFragment(clip)"
          >
            Використати уривок
          </button>
          <button
            type="button"
            class="vs-btn vs-btn--secondary"
            [disabled]="working()"
            (click)="dropFragment()"
          >
            {{ recordingId() ? 'Залишити попередній запис' : 'Відкинути уривок' }}
          </button>
        </div>
      } @else {
        <div class="row">
          @if (recordingId()) {
            <button
              type="button"
              class="vs-btn vs-btn--secondary"
              data-primary
              [disabled]="busy()"
              (click)="togglePlay()"
            >
              {{ playing() ? 'Зупинити' : 'Прослухати' }}
            </button>
            <button
              type="button"
              class="vs-btn vs-btn--secondary"
              [disabled]="busy()"
              (click)="record()"
            >
              Перезаписати
            </button>
            <button
              type="button"
              class="vs-btn vs-btn--secondary"
              [disabled]="busy()"
              (click)="remove()"
            >
              Видалити запис
            </button>
          } @else {
            <button
              type="button"
              class="vs-btn vs-btn--secondary"
              data-primary
              [disabled]="busy()"
              [attr.aria-label]="'Записати голос: ' + label()"
              (click)="record()"
            >
              Записати голос
            </button>
          }
        </div>
      }
      @if (message(); as text) {
        <p role="alert">{{ text }}</p>
      } @else if (recorder.error(); as text) {
        <p role="alert">{{ text }}</p>
      }
      @if (showHint()) {
        <p class="hint">
          Запис триває до {{ max }} с. Він зберігається на цьому пристрої та входить до резервної
          копії, якщо ви зберігаєте її із записами. У посилання для обміну запис не потрапляє.
        </p>
      }
      <div class="visually-hidden" role="status" aria-live="polite">
        @for (item of announcements(); track item.id) {
          <span>{{ item.text }}</span>
        }
      </div>
    </div>
  `,
  styles: `
    .recorder {
      display: grid;
      gap: 8px;
      margin-block: 8px;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .time,
    .hint {
      margin: 0;
    }
    .hint {
      font-size: 0.85em;
      opacity: 0.85;
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  `,
})
export class VoiceRecorder implements OnChanges, OnDestroy {
  readonly recordingId = input<string | undefined>();
  /** Said after a recording. An owner with its own «Зберегти» must not promise more. */
  readonly storedMessage = input('Запис збережено');
  /** Editors with atomic saves keep new and undoable clips in memory. */
  readonly drafts = input<Map<string, RecordingRecord>>();
  /** What is being recorded, for screen readers. */
  readonly label = input('');
  /** An editor with many recorders shows this note once itself and turns it off here. */
  readonly showHint = input(true);
  /** A new recording was stored under this id. */
  readonly recorded = output<string>();
  /** The recording was removed by the user. */
  readonly removed = output<void>();

  protected readonly recorder = inject(VoiceRecorderService);
  private readonly repo = inject(RecordingRepository);
  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly win = this.doc.defaultView;
  protected readonly max = MAX_RECORDING_MS / 1000;
  protected readonly playing = signal(false);
  protected readonly message = signal('');
  /** Asking for the microphone, recording or storing. */
  readonly working = signal(false);
  /** What an interrupted recording left. It is not stored until the teacher chooses to use it. */
  readonly fragment = signal<RecordedClip | undefined>(undefined);
  /** Also while the teacher decides about a fragment: the controls must keep their card or page. */
  readonly busy = computed(() => this.working() || !!this.fragment());
  private capture?: Promise<void>;

  /** After Stop, keep the owner alive until the stored id has been handed over. */
  pendingStore(): Promise<void> | undefined {
    const state = this.recorder.state();
    return this.working() && (state === 'stopping' || state === 'idle') ? this.capture : undefined;
  }
  protected readonly announcements = signal<{ id: number; text: string }[]>([]);
  private audio?: HTMLAudioElement;
  private url?: string;
  private announced = 0;
  private warned = false;
  private lastState = this.recorder.state();
  /** Bumped by every new recording / playback and when destroyed, to drop stale results. */
  private recordGeneration = 0;
  private playGeneration = 0;
  private destroyed = false;

  constructor() {
    effect(() => {
      const state = this.recorder.state();
      const before = this.lastState;
      this.lastState = state;
      if (state === 'recording' && before !== 'recording') {
        this.warned = false;
        this.announce('Запис почався');
        this.moveFocus();
      }
    });
    effect(() => {
      const left = MAX_RECORDING_MS - this.recorder.elapsedMs();
      if (
        this.recorder.state() === 'recording' &&
        !this.warned &&
        left <= WARN_SECONDS_LEFT * 1000
      ) {
        this.warned = true;
        this.announce(`Залишилося ${WARN_SECONDS_LEFT} секунди`);
      }
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    // An editor can reuse the same controls for a different page after reorder, undo or reload.
    if (changes['recordingId'] || changes['drafts']) {
      this.playGeneration++;
      this.stopPlayback();
      this.message.set('');
      // «Запис готовий…» must not stay for a screen reader when the owner drops the clip.
      if (!this.recordingId()) this.announcements.set([]);
    }
    if (changes['drafts'] && !changes['drafts'].firstChange && this.busy()) {
      this.recordGeneration++;
      this.recorder.cancel();
      this.fragment.set(undefined);
    }
  }

  protected fragmentSeconds(clip: RecordedClip): number {
    return Math.max(1, Math.round(clip.durationMs / 1000));
  }

  protected seconds(): number {
    return Math.floor(this.recorder.elapsedMs() / 1000);
  }

  private announce(text: string): void {
    // A new node per message, so the same text is read out again when it repeats.
    this.announcements.set([{ id: ++this.announced, text }]);
  }

  /**
   * A button that had focus is replaced when the recorder changes state; keep focus on the new
   * main control instead of letting it fall back to the page.
   */
  private moveFocus(): void {
    afterNextRender(
      () => {
        const active = this.doc.activeElement;
        const lost = !active || active === this.doc.body || !active.isConnected;
        if (lost || this.host.nativeElement.contains(active)) {
          this.host.nativeElement.querySelector<HTMLElement>('[data-primary]:enabled')?.focus();
        }
      },
      { injector: this.injector },
    );
  }

  protected cancelRecording(): void {
    this.recorder.cancel();
    this.announce('Запис скасовано');
  }

  protected record(): void {
    this.capture = this.work(async (generation) => {
      const clip = await this.recorder.record();
      if (!clip || generation !== this.recordGeneration) return;
      // A fragment from before is kept until something better is stored.
      if (clip.interrupted) this.fragment.set(clip);
      else await this.store(clip, generation);
    });
  }

  protected useFragment(clip: RecordedClip): void {
    this.capture = this.work((generation) => this.store(clip, generation));
  }

  protected dropFragment(): void {
    this.playGeneration++;
    this.stopPlayback();
    this.message.set('');
    this.recorder.error.set('');
    this.fragment.set(undefined);
    this.announce('Уривок відкинуто');
    this.moveFocus();
  }

  private async work(task: (generation: number) => Promise<void>): Promise<void> {
    this.playGeneration++;
    this.stopPlayback();
    this.message.set('');
    const generation = ++this.recordGeneration;
    this.working.set(true);
    try {
      await task(generation);
    } finally {
      if (!this.destroyed) {
        this.working.set(false);
        this.moveFocus();
      }
    }
  }

  private async store(clip: RecordedClip, generation: number): Promise<void> {
    const drafts = this.drafts();
    let id: string;
    try {
      id = await this.repo.add(clip.blob, clip.durationMs, drafts);
    } catch (error) {
      if (generation === this.recordGeneration) {
        this.message.set(saveErrorMessage(error, 'Не вдалося зберегти запис. Спробуйте ще раз.'));
      }
      return;
    }
    if (generation !== this.recordGeneration) {
      // Closed or superseded while the clip was being stored: nobody owns it, so remove it.
      if (drafts) drafts.delete(id);
      else await this.repo.delete(id).catch(() => undefined);
      return;
    }
    this.fragment.set(undefined);
    if (!drafts) this.announce(this.storedMessage());
    this.recorded.emit(id);
  }

  protected remove(): void {
    this.playGeneration++;
    this.stopPlayback();
    this.message.set('');
    this.removed.emit();
    this.moveFocus();
  }

  protected async togglePlay(): Promise<void> {
    if (this.playing()) return this.stopPlayback();
    const id = this.recordingId();
    const fragment = this.fragment();
    const AudioCtor = this.win?.Audio;
    if ((!id && !fragment) || !AudioCtor) return;
    this.message.set('');
    const generation = ++this.playGeneration;
    try {
      const blob = fragment ? fragment.blob : await this.storedBlob(id!);
      if (generation !== this.playGeneration) return;
      if (!blob) throw new Error('missing');
      this.stopPlayback();
      const url = URL.createObjectURL(blob);
      const audio = new AudioCtor();
      this.url = url;
      this.audio = audio;
      audio.onended = () => this.stopPlayback();
      audio.onerror = () => {
        this.stopPlayback();
        this.message.set('Не вдалося відтворити запис.');
      };
      audio.src = url;
      this.playing.set(true);
      await audio.play();
    } catch (error) {
      if ((error as DOMException | undefined)?.name === 'AbortError') return;
      if (generation !== this.playGeneration) return;
      this.stopPlayback();
      this.message.set(
        error instanceof Error && error.message === 'missing'
          ? 'Запис не знайдено на цьому пристрої.'
          : 'Не вдалося відтворити запис.',
      );
    }
  }

  private async storedBlob(id: string): Promise<Blob | undefined> {
    return this.drafts()?.get(id)?.blob ?? (await this.repo.blobs([id])).get(id);
  }

  private stopPlayback(): void {
    const audio = this.audio;
    this.audio = undefined;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // Nothing left to stop.
      }
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = undefined;
    if (!this.destroyed) this.playing.set(false);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.recordGeneration++;
    this.playGeneration++;
    this.recorder.cancel();
    this.stopPlayback();
  }
}
