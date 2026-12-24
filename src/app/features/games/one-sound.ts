import { DestroyRef, effect, inject, untracked } from '@angular/core';
import { MAX_RECORDING_MS } from '../../core/recording';
import { FeedbackSoundService } from '../../core/services/feedback-sound.service';
import { type SpeechRequest, UkSpeechService } from '../../core/services/uk-speech.service';

type Cue = 'right' | 'again' | 'done';

/** A word that has not begun by now has no voice, or a very slow one: the cue goes first. */
export const WORD_START_MS = 1000;
/** Longer than any caption; some devices never report the end of speech. */
export const WORD_LIMIT_MS = 6000;
/** A teacher's recording may be longer than a caption: the cue must not cut it off. */
export const RECORDING_LIMIT_MS = MAX_RECORDING_MS + 1500;

/**
 * Lets a game make one sound at a time: a cue waits until the word is spoken, and a new word drops
 * the cue that has not played yet and silences one that is playing. A cue never waits for ever.
 * Create it in a component's field initializer, next to the component's own `UkSpeechService`.
 */
export class OneSound {
  private readonly speech = inject(UkSpeechService);
  private readonly cues = inject(FeedbackSoundService);
  private waiting?: Cue;
  private timer?: ReturnType<typeof setTimeout>;
  private spokenAt = 0;
  private limit = WORD_LIMIT_MS;

  constructor() {
    effect(() => {
      if (this.speech.phase() === 'idle') untracked(() => this.release());
    });
    inject(DestroyRef).onDestroy(() => {
      this.forget();
      this.cues.stop();
    });
  }

  speak(request: string | SpeechRequest): void {
    this.forget();
    this.cues.stop();
    this.spokenAt = Date.now();
    const recorded = typeof request !== 'string' && !!request.recording;
    this.limit = recorded ? RECORDING_LIMIT_MS : WORD_LIMIT_MS;
    this.speech.speak(request);
  }

  cue(cue: Cue): void {
    this.forget();
    if (this.speech.phase() === 'idle') {
      this.cues[cue]();
      return;
    }
    this.waiting = cue;
    this.cues.prime();
    this.check();
  }

  /** Ends the spoken task: the child has answered, so the feedback need not wait for it. */
  hush(): void {
    this.forget();
    this.speech.stop();
  }

  /** The sound switch: a sample of the cues, alone. */
  sample(): void {
    this.stop();
    this.cues.sample();
  }

  stop(): void {
    this.hush();
    this.cues.stop();
  }

  /** Looks again at each limit while the word is starting or sounding. */
  private check(): void {
    const age = Date.now() - this.spokenAt;
    const limit = this.speech.phase() === 'starting' ? WORD_START_MS : this.limit;
    if (age >= limit) {
      // Stopped, so that a late voice cannot join the cue.
      this.speech.stop();
      this.release();
      return;
    }
    const next = age < WORD_START_MS ? WORD_START_MS : this.limit;
    this.timer = setTimeout(() => this.check(), next - age);
  }

  private release(): void {
    const cue = this.waiting;
    this.forget();
    if (cue) this.cues[cue]();
  }

  private forget(): void {
    this.waiting = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
