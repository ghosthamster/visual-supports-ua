import { DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { APP_LOCAL_STORAGE_KEYS } from '../app-storage';

export const FEEDBACK_SOUND_STORAGE_KEY = APP_LOCAL_STORAGE_KEYS.feedbackSound;

interface Note {
  /** Frequency in Hz. */
  freq: number;
  offsetSec: number;
  durationSec: number;
  /** Peak gain. Kept low (<= 0.12): many children are sensitive to sound. */
  gain: number;
  type: OscillatorType;
}

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;
const A4 = 440;

/** Right: a short, bright two-note rise (C5 → G5). */
export const RIGHT_CUE: readonly Note[] = [
  { freq: C5, offsetSec: 0, durationSec: 0.2, gain: 0.1, type: 'triangle' },
  { freq: G5, offsetSec: 0.11, durationSec: 0.26, gain: 0.1, type: 'triangle' },
];

/**
 * Try again: two soft notes on the same pitch, a gentle «boop-boop». The pitch neither falls
 * nor sits in a minor interval, so it reads as «not yet», never as «wrong».
 */
export const AGAIN_CUE: readonly Note[] = [
  { freq: A4, offsetSec: 0, durationSec: 0.13, gain: 0.07, type: 'triangle' },
  { freq: A4, offsetSec: 0.17, durationSec: 0.15, gain: 0.07, type: 'triangle' },
];

/** Done: a calm four-note arpeggio (C5 E5 G5 C6). */
export const DONE_CUE: readonly Note[] = [
  { freq: C5, offsetSec: 0, durationSec: 0.3, gain: 0.1, type: 'sine' },
  { freq: E5, offsetSec: 0.14, durationSec: 0.3, gain: 0.1, type: 'sine' },
  { freq: G5, offsetSec: 0.28, durationSec: 0.34, gain: 0.11, type: 'sine' },
  { freq: C6, offsetSec: 0.42, durationSec: 0.6, gain: 0.12, type: 'sine' },
];

/**
 * The short cues the games play when a choice is right, not yet right, or the round is done.
 * Synthesised with WebAudio, so there are no audio files. One setting for every game, on by
 * default and kept on this device. It never touches the read-aloud voice.
 */
@Injectable({ providedIn: 'root' })
export class FeedbackSoundService {
  private readonly win = inject(DOCUMENT).defaultView;
  readonly enabled = signal(this.read());
  private audioCtx: AudioContext | null = null;
  private readonly active = new Map<OscillatorNode, GainNode>();
  private cueId = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.close());
  }

  toggle(): void {
    this.setEnabled(!this.enabled());
  }

  setEnabled(value: boolean): void {
    if (!value) this.close();
    this.enabled.set(value);
    try {
      this.win?.localStorage?.setItem(FEEDBACK_SOUND_STORAGE_KEY, value ? 'on' : 'off');
    } catch {
      // Storage may be unavailable; the choice still applies until reload.
    }
  }

  /** Back to the default (on); «Видалити всі дані» has already cleared the stored value. */
  reset(): void {
    this.stop();
    this.enabled.set(true);
  }

  right(): void {
    this.play(RIGHT_CUE);
  }

  again(): void {
    this.play(AGAIN_CUE);
  }

  done(): void {
    this.play(DONE_CUE);
  }

  /** Plays a sample so that switching the sound on is heard at once; needs a user gesture. */
  sample(): void {
    this.play(RIGHT_CUE);
  }

  /** Call it inside the tap when a cue will follow later: Safari starts audio only in a gesture. */
  prime(): void {
    if (!this.enabled()) return;
    const ctx = this.ensureContext();
    if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
  }

  stop(): void {
    this.cueId++;
    for (const [osc, gain] of this.active) {
      osc.stop();
      this.release(osc, gain);
    }
  }

  private close(): void {
    this.stop();
    const ctx = this.audioCtx;
    this.audioCtx = null;
    if (ctx) void Promise.resolve(ctx.close?.()).catch(() => undefined);
  }

  private play(notes: readonly Note[]): void {
    if (!this.enabled()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.stop();
    const cueId = this.cueId;
    if (ctx.state === 'running') {
      this.schedule(ctx, notes);
    } else {
      // Resume inside the gesture, including on the first tap and after a Safari interruption.
      // Only the latest cue may play once audio starts again.
      void ctx
        .resume()
        .then(() => {
          if (this.cueId === cueId && ctx.state === 'running') this.schedule(ctx, notes);
        })
        .catch(() => undefined);
    }
  }

  private schedule(ctx: AudioContext, notes: readonly Note[]): void {
    try {
      const now = ctx.currentTime;
      for (const note of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + note.offsetSec;
        const end = start + note.durationSec;
        osc.type = note.type;
        osc.frequency.setValueAtTime(note.freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(note.gain, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
        osc.connect(gain);
        gain.connect(ctx.destination);
        const release = () => this.release(osc, gain);
        if (typeof osc.addEventListener === 'function') {
          osc.addEventListener('ended', release, { once: true });
        } else {
          osc.onended = release;
        }
        osc.start(start);
        osc.stop(end + 0.02);
        this.active.set(osc, gain);
      }
    } catch {
      // WebAudio may refuse to play (autoplay rules) or be missing in a test environment.
    }
  }

  private release(osc: OscillatorNode, gain: GainNode): void {
    if (!this.active.delete(osc)) return;
    osc.disconnect();
    gain.disconnect();
  }

  private ensureContext(): AudioContext | null {
    if (this.audioCtx && this.audioCtx.state !== 'closed') return this.audioCtx;
    const win = this.win as
      | (Window & { webkitAudioContext?: typeof AudioContext; AudioContext?: typeof AudioContext })
      | null;
    const Ctor = win?.AudioContext ?? win?.webkitAudioContext;
    if (typeof Ctor !== 'function') return null;
    try {
      this.audioCtx = new Ctor();
      return this.audioCtx;
    } catch {
      return null;
    }
  }

  private read(): boolean {
    try {
      return this.win?.localStorage?.getItem(FEEDBACK_SOUND_STORAGE_KEY) !== 'off';
    } catch {
      return true;
    }
  }
}
