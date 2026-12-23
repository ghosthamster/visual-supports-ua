import { DOCUMENT, inject, Injectable, type OnDestroy, signal } from '@angular/core';
import { baseMimeType, isAudioMimeType, MAX_RECORDING_MS } from '../recording';

export type RecorderState = 'idle' | 'starting' | 'recording' | 'stopping';

export interface RecordedClip {
  blob: Blob;
  durationMs: number;
  /** The recording ended by itself (a call, an unplugged microphone): this is only its start. */
  interrupted?: true;
}

/** Candidates in order of preference; Safari only does mp4, Chrome and Firefox webm/ogg. */
const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
];

/** Friendly Ukrainian text for a getUserMedia / MediaRecorder failure. */
export function recorderErrorMessage(error: unknown): string {
  const name = (error as { name?: string } | undefined)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Немає дозволу на мікрофон. Дозвольте доступ до мікрофона в налаштуваннях браузера й спробуйте ще раз.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Мікрофон не знайдено. Підключіть мікрофон і спробуйте ще раз.';
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'Мікрофон зайнятий іншою програмою. Закрийте її й спробуйте ще раз.';
  }
  return 'Не вдалося записати звук. Спробуйте ще раз.';
}

/** A timer this late means the page itself was frozen (an iPad with the app in the background). */
const FROZEN_MS = 2000;

/**
 * Records one short clip from the microphone. Provide per component: it releases the microphone
 * and the timer when destroyed.
 */
@Injectable()
export class VoiceRecorderService implements OnDestroy {
  private readonly win = inject(DOCUMENT).defaultView;
  private recorder?: MediaRecorder;
  private stream?: MediaStream;
  private timer?: ReturnType<typeof setInterval>;
  private startedAt = 0;
  private resolve?: (clip: RecordedClip | undefined) => void;
  /** The teacher or the time limit ended this recording while the microphone was still working. */
  private complete = false;
  /** Bumped by every `record()` and `cancel()`, so a stale microphone request can tell. */
  private session = 0;

  readonly state = signal<RecorderState>('idle');
  /** Milliseconds recorded so far. */
  readonly elapsedMs = signal(0);
  readonly error = signal('');

  /** True when this browser can record at all. */
  get supported(): boolean {
    return !!this.win?.MediaRecorder && !!this.win.navigator?.mediaDevices?.getUserMedia;
  }

  /**
   * Starts recording; the promise resolves with the clip after `stop()` or after the time limit,
   * or with undefined when it failed or was cancelled (see `error`).
   *
   * A clip that ended any other way is marked `interrupted`: the recorder stopped by itself, or
   * the system ended or muted the microphone. Mute counts because iOS mutes the track for a call
   * or another app instead of ending it, and the rest would be silence. A hidden page does not
   * count: on a computer the teacher may read the text from another window while recording, and
   * where hiding does take the microphone away the track is muted or ended as well.
   */
  async record(): Promise<RecordedClip | undefined> {
    this.error.set('');
    if (!this.supported) {
      this.error.set(
        'Цей браузер не вміє записувати звук. Спробуйте Chrome, Edge, Firefox або Safari.',
      );
      return undefined;
    }
    if (this.state() !== 'idle') return undefined;
    const session = ++this.session;
    this.state.set('starting');
    try {
      const stream = await this.win!.navigator.mediaDevices.getUserMedia({ audio: true });
      if (session !== this.session) {
        // Cancelled (or the owner was destroyed) while the permission prompt was open.
        stream.getTracks().forEach((track) => track.stop());
        return undefined;
      }
      this.stream = stream;
      const mimeType = MIME_CANDIDATES.find((type) =>
        this.win!.MediaRecorder.isTypeSupported?.(type),
      );
      const recorder = new this.win!.MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      this.recorder = recorder;
      const chunks: Blob[] = [];
      return await new Promise<RecordedClip | undefined>((resolve) => {
        this.resolve = resolve;
        recorder.ondataavailable = (event) => {
          if (this.recorder === recorder && event.data?.size) chunks.push(event.data);
        };
        recorder.onerror = () => {
          if (this.recorder === recorder)
            this.finish(undefined, 'Не вдалося записати звук. Спробуйте ще раз.');
        };
        recorder.onstop = () => {
          if (this.recorder === recorder) this.finish(chunks);
        };
        this.complete = false;
        for (const track of stream.getTracks()) {
          track.onended = track.onmute = () => {
            if (this.recorder === recorder && this.state() === 'recording') this.stopRecorder();
          };
        }
        this.startedAt = Date.now();
        this.elapsedMs.set(0);
        recorder.start();
        this.state.set('recording');
        this.timer = setInterval(() => {
          const elapsed = Date.now() - this.startedAt;
          this.elapsedMs.set(Math.min(elapsed, MAX_RECORDING_MS));
          if (elapsed >= MAX_RECORDING_MS + FROZEN_MS) this.stopRecorder();
          else if (elapsed >= MAX_RECORDING_MS) this.stop();
        }, 100);
      });
    } catch (error) {
      if (session !== this.session) return undefined;
      this.release();
      this.error.set(recorderErrorMessage(error));
      return undefined;
    }
  }

  /** Ends the recording; `record()` then resolves with the clip. */
  stop(): void {
    if (!this.recorder || this.recorder.state === 'inactive') return;
    // The event that says the microphone is gone may still be on its way.
    this.complete = !this.stream
      ?.getTracks()
      .some((track) => track.readyState === 'ended' || track.muted);
    this.stopRecorder();
  }

  private stopRecorder(): void {
    const recorder = this.recorder;
    if (recorder && recorder.state !== 'inactive') {
      try {
        this.state.set('stopping');
        recorder.stop();
      } catch {
        this.finish(undefined, 'Не вдалося записати звук. Спробуйте ще раз.');
      }
    }
  }

  /** Abandons the recording without producing a clip. */
  cancel(): void {
    this.session++;
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.onstop = null;
      try {
        this.recorder.stop();
      } catch {
        // Already stopped.
      }
    }
    this.finish();
    // Also covers a cancel while the microphone permission is still being asked for.
    this.release();
  }

  private finish(chunks?: Blob[], message?: string): void {
    const resolve = this.resolve;
    if (!resolve) return;
    this.resolve = undefined;
    const durationMs = Math.min(Date.now() - this.startedAt, MAX_RECORDING_MS);
    const type = baseMimeType(this.recorder?.mimeType || chunks?.[0]?.type || '');
    const blob = new Blob(chunks, { type });
    this.release();
    if (message) this.error.set(message);
    if (!chunks || !blob.size || !isAudioMimeType(type)) {
      if (chunks) {
        this.error.set(
          this.complete
            ? 'Запис порожній. Перевірте мікрофон і спробуйте ще раз.'
            : 'Запис перервався, нічого не записано. Перевірте мікрофон і спробуйте ще раз.',
        );
      }
      resolve(undefined);
    } else {
      resolve({ blob, durationMs, ...(this.complete ? {} : { interrupted: true as const }) });
    }
  }

  private release(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = undefined;
    this.recorder = undefined;
    this.state.set('idle');
  }

  ngOnDestroy(): void {
    this.cancel();
  }
}
