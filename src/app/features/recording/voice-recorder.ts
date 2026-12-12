import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  type OnDestroy,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { MAX_RECORDING_MS } from '../../core/recording';
import { RecordingRepository } from '../../core/services/recording-repository';
import { VoiceRecorderService } from '../../core/services/voice-recorder.service';

/**
 * Record, play back, re-record and delete a teacher's own voice for one card or level. The clip
 * is stored right away; the parent decides when a replaced or removed recording is deleted.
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
          <button type="button" class="vs-btn" (click)="recorder.stop()">Зупинити запис</button>
          <button type="button" class="vs-btn vs-btn--secondary" (click)="recorder.cancel()">
            Скасувати
          </button>
        </div>
      } @else {
        <div class="row">
          @if (recordingId()) {
            <button type="button" class="vs-btn vs-btn--secondary" (click)="togglePlay()">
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
            <button type="button" class="vs-btn vs-btn--secondary" (click)="remove()">
              Видалити запис
            </button>
          } @else {
            <button
              type="button"
              class="vs-btn vs-btn--secondary"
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
      <p class="hint">
        Запис триває до {{ max }} с і зберігається лише на цьому пристрої. У посилання на дошку він
        не потрапляє.
      </p>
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
  `,
})
export class VoiceRecorder implements OnDestroy {
  readonly recordingId = input<string | undefined>();
  /** What is being recorded, for screen readers. */
  readonly label = input('');
  /** A new recording was stored under this id. */
  readonly recorded = output<string>();
  /** The recording was removed by the user. */
  readonly removed = output<void>();

  protected readonly recorder = inject(VoiceRecorderService);
  private readonly repo = inject(RecordingRepository);
  private readonly win = inject(DOCUMENT).defaultView;
  protected readonly max = MAX_RECORDING_MS / 1000;
  protected readonly playing = signal(false);
  protected readonly message = signal('');
  protected readonly busy = signal(false);
  private audio?: HTMLAudioElement;
  private url?: string;

  protected seconds(): number {
    return Math.floor(this.recorder.elapsedMs() / 1000);
  }

  protected async record(): Promise<void> {
    this.stopPlayback();
    this.message.set('');
    this.busy.set(true);
    try {
      const clip = await this.recorder.record();
      if (!clip) return;
      try {
        this.recorded.emit(await this.repo.add(clip.blob, clip.durationMs));
      } catch (error) {
        this.message.set(
          error instanceof Error && error.name === 'Error'
            ? error.message
            : 'Не вдалося зберегти запис. Спробуйте ще раз.',
        );
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected remove(): void {
    this.stopPlayback();
    this.message.set('');
    this.removed.emit();
  }

  protected async togglePlay(): Promise<void> {
    if (this.playing()) return this.stopPlayback();
    const id = this.recordingId();
    const AudioCtor = this.win?.Audio;
    if (!id || !AudioCtor) return;
    this.message.set('');
    try {
      const blob = (await this.repo.blobs([id])).get(id);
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
      this.stopPlayback();
      this.message.set(
        error instanceof Error && error.message === 'missing'
          ? 'Запис не знайдено на цьому пристрої.'
          : 'Не вдалося відтворити запис.',
      );
    }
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
    this.playing.set(false);
  }

  ngOnDestroy(): void {
    this.stopPlayback();
  }
}
