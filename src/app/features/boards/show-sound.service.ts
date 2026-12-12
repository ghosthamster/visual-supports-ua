import { Injectable, OnDestroy, signal } from '@angular/core';

/**
 * Optional, OFF-by-default WebAudio chime synthesizer for Show Mode.
 * Produces gentle, calm sine-wave chimes with no external audio files.
 */
@Injectable()
export class ShowSoundService implements OnDestroy {
  readonly enabled = signal(false);

  private audioCtx: AudioContext | null = null;

  toggle(): void {
    this.enabled.update((v) => !v);
  }

  setEnabled(value: boolean): void {
    this.enabled.set(value);
  }

  /** Gentle two-note ascending chime (C5 -> E5) when a step/token/choice is tapped. */
  playStepChime(): void {
    if (!this.enabled()) {
      return;
    }
    this.playNotes([
      { freq: 523.25, offsetSec: 0, durationSec: 0.22, gain: 0.11 },
      { freq: 659.25, offsetSec: 0.12, durationSec: 0.3, gain: 0.11 },
    ]);
  }

  /** Calm three-note celebration chime (C5 -> E5 -> G5) when a board finishes. */
  playCelebrationChime(): void {
    if (!this.enabled()) {
      return;
    }
    this.playNotes([
      { freq: 523.25, offsetSec: 0, durationSec: 0.24, gain: 0.1 },
      { freq: 659.25, offsetSec: 0.13, durationSec: 0.26, gain: 0.1 },
      { freq: 783.99, offsetSec: 0.26, durationSec: 0.42, gain: 0.12 },
    ]);
  }

  /**
   * Creates (or resumes) the AudioContext. Call from a user gesture, so a chime that has to
   * sound later, with nobody touching the screen, is allowed to play.
   */
  unlock(): void {
    this.ensureContext();
  }

  /** Soft, slow rising chime (twice) for the end of a visual timer. */
  playTimerChime(): void {
    if (!this.enabled()) {
      return;
    }
    const arpeggio = [
      { freq: 523.25, offsetSec: 0, durationSec: 0.9, gain: 0.09 },
      { freq: 659.25, offsetSec: 0.35, durationSec: 0.9, gain: 0.09 },
      { freq: 783.99, offsetSec: 0.7, durationSec: 1.1, gain: 0.09 },
      { freq: 1046.5, offsetSec: 1.05, durationSec: 1.4, gain: 0.07 },
    ];
    this.playNotes([...arpeggio, ...arpeggio.map((n) => ({ ...n, offsetSec: n.offsetSec + 3 }))]);
  }

  ngOnDestroy(): void {
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }
      return this.audioCtx;
    }
    if (typeof window === 'undefined') {
      return null;
    }
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (typeof Ctor !== 'function') {
      return null;
    }
    try {
      this.audioCtx = new Ctor();
      return this.audioCtx;
    } catch {
      return null;
    }
  }

  private playNotes(
    notes: readonly { freq: number; offsetSec: number; durationSec: number; gain: number }[],
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    try {
      const now = ctx.currentTime;
      for (const note of notes) {
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(note.freq, now + note.offsetSec);

        const start = now + note.offsetSec;
        const attackEnd = start + 0.02;
        const end = start + note.durationSec;

        gainNode.gain.setValueAtTime(0.0001, start);
        gainNode.gain.linearRampToValueAtTime(note.gain, attackEnd);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, end);

        osc.connect(gainNode);
        gainNode.connect(ctx.destination);
        osc.start(start);
        osc.stop(end + 0.02);
      }
    } catch {
      // Ignore WebAudio playback restrictions or mock environments.
    }
  }
}
