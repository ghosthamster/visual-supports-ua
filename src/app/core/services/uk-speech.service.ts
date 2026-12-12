import { DOCUMENT, inject, Injectable, type OnDestroy, signal } from '@angular/core';
import { bestLocalVoice, isRemoteVoice, pickVoice, rankUkrainianVoices } from '../uk-voice';
import { DictionaryAudioService } from './dictionary-audio.service';
import { VoiceSettingsService } from './voice-settings.service';

/**
 * What to say. Priority: a teacher's `recording`, then the pre-generated dictionary voice for the
 * text, then the device's Web Speech voice.
 */
export interface SpeechRequest {
  text: string;
  /** The teacher's own recording of this text, if there is one. */
  recording?: Blob;
}

/** Voices can arrive after the page loads: poll this often, for at most POLL_LIMIT_MS. */
const POLL_INTERVAL_MS = 250;
const POLL_LIMIT_MS = 3000;

/**
 * Ukrainian Web Speech synthesis helper for child-facing show modes (talk boards, scales).
 * Provide per component so each view owns its voice listener and cancels speech on destroy.
 */
@Injectable()
export class UkSpeechService implements OnDestroy {
  private readonly win = inject(DOCUMENT).defaultView;
  private readonly synth = this.win?.speechSynthesis;
  private readonly settings = inject(VoiceSettingsService);
  private readonly dictionary = inject(DictionaryAudioService);
  private audio?: HTMLAudioElement;
  private objectUrl?: string;
  private voices: SpeechSynthesisVoice[] = [];
  private pending?: string;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private pollStarted = 0;
  private utterance?: SpeechSynthesisUtterance;
  private enabled = true;

  /** True when the browser has no Ukrainian voice or no Web Speech synthesis support. */
  readonly unavailable = signal(false);

  /** Available Ukrainian voices, best first, without duplicates. */
  readonly ukVoices = signal<SpeechSynthesisVoice[]>([]);

  /** True while we are still waiting for a Ukrainian voice to show up. */
  readonly searching = signal(false);

  private readonly refreshVoices = () => {
    try {
      this.voices = this.synth?.getVoices() ?? [];
    } catch {
      this.voices = [];
    }
    this.ukVoices.set(rankUkrainianVoices(this.voices));
    this.unavailable.set(!this.voice || !this.win?.SpeechSynthesisUtterance);
    if (this.voice) {
      this.stopPolling();
      if (this.pending) this.playPending();
    }
  };

  constructor() {
    this.synth?.addEventListener?.('voiceschanged', this.refreshVoices);
    this.refreshVoices();
    if (!this.voice) this.startPolling();
    void this.dictionary.load();
  }

  private get online(): boolean {
    return this.win?.navigator?.onLine !== false;
  }

  /** Online voices are only used when we are online and none of them has failed yet. */
  private get allowRemote(): boolean {
    return this.online && !this.settings.remoteFailed();
  }

  private get voice(): SpeechSynthesisVoice | undefined {
    return pickVoice(this.voices, this.settings.voiceId(), { allowRemote: this.allowRemote });
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.stop();
  }

  speak(request: string | SpeechRequest): void {
    const text = typeof request === 'string' ? request : request.text;
    const recording = typeof request === 'string' ? undefined : request.recording;
    if (!this.enabled || (!text && !recording)) return;
    this.stop();
    if (recording && this.playClip(URL.createObjectURL(recording), text, true)) return;
    const url = this.dictionary.urlFor(text);
    if (url && this.playClip(url, text, false)) return;
    this.speakWithDevice(text);
  }

  private speakWithDevice(text: string): void {
    if (!text || !this.enabled) return;
    if (!this.synth || !this.win?.SpeechSynthesisUtterance) return;
    this.refreshVoices();
    this.pending = text;
    if (this.voice) {
      this.playPending();
    } else {
      // Keep the text until a Ukrainian voice appears or the wait is over.
      this.startPolling();
    }
  }

  stop(): void {
    this.pending = undefined;
    this.stopClip();
    if (this.utterance) {
      this.utterance = undefined;
      this.synth?.cancel?.();
    }
  }

  /** Plays a recorded clip; if it cannot play, the text is read by the device voice instead. */
  private playClip(url: string, text: string, isObjectUrl: boolean): boolean {
    const AudioCtor = this.win?.Audio;
    if (!AudioCtor) {
      if (isObjectUrl) URL.revokeObjectURL(url);
      return false;
    }
    try {
      const clip = new AudioCtor();
      this.audio = clip;
      this.objectUrl = isObjectUrl ? url : undefined;
      const fallBack = () => {
        if (this.audio !== clip) return;
        this.stopClip();
        this.speakWithDevice(text);
      };
      clip.onended = () => {
        if (this.audio === clip) this.stopClip();
      };
      clip.onerror = fallBack;
      clip.src = url;
      const started = clip.play() as Promise<void> | undefined;
      started?.then(
        () => {
          if (this.audio === clip) this.unavailable.set(false);
        },
        (error: unknown) => {
          // A newer tap or a mute pauses this clip first: that is not a failure.
          if ((error as DOMException | undefined)?.name !== 'AbortError') fallBack();
        },
      );
      return true;
    } catch {
      this.stopClip();
      return false;
    }
  }

  private stopClip(): void {
    const clip = this.audio;
    this.audio = undefined;
    if (clip) {
      clip.onended = null;
      clip.onerror = null;
      try {
        clip.pause();
        clip.removeAttribute('src');
        clip.load();
      } catch {
        // Nothing left to stop.
      }
    }
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = undefined;
  }

  private startPolling(): void {
    if (!this.synth) return;
    // A new tap extends the wait window, but there is only ever one timer.
    this.pollStarted = Date.now();
    this.searching.set(true);
    if (this.pollTimer) return;
    const tick = () => {
      this.pollTimer = undefined;
      this.refreshVoices();
      if (this.voice) return;
      if (Date.now() - this.pollStarted >= POLL_LIMIT_MS) {
        this.pending = undefined;
        this.searching.set(false);
        return;
      }
      this.pollTimer = setTimeout(tick, POLL_INTERVAL_MS);
    };
    this.pollTimer = setTimeout(tick, POLL_INTERVAL_MS);
  }

  private stopPolling(): void {
    clearTimeout(this.pollTimer);
    this.pollTimer = undefined;
    this.searching.set(false);
  }

  private playPending(): void {
    const text = this.pending;
    this.pending = undefined;
    if (!text || !this.enabled) return;
    this.say(text, this.voice, true);
  }

  private say(text: string, voice: SpeechSynthesisVoice | undefined, mayRetry: boolean): void {
    if (!voice || !this.synth || !this.win) return;
    try {
      const message = new this.win.SpeechSynthesisUtterance(text);
      message.lang = 'uk-UA';
      message.voice = voice;
      message.rate = this.settings.rate();
      // Keep a strong reference until the engine finishes or we cancel it.
      this.utterance = message;
      message.onend = () => {
        if (this.utterance === message) this.utterance = undefined;
      };
      message.onerror = (event) => {
        if (this.utterance !== message) return;
        this.utterance = undefined;
        const reason = (event as SpeechSynthesisErrorEvent | undefined)?.error;
        if (reason === 'canceled' || reason === 'interrupted') return;
        if (mayRetry && isRemoteVoice(voice)) {
          // The online voice failed (probably no network): remember it and use a local one.
          this.settings.remoteFailed.set(true);
          const local = bestLocalVoice(this.voices);
          if (local && !isRemoteVoice(local) && this.enabled) {
            this.say(text, local, false);
            return;
          }
        }
        this.unavailable.set(true);
      };
      this.unavailable.set(false);
      this.synth.speak(message);
    } catch {
      this.utterance = undefined;
      this.unavailable.set(true);
    }
  }

  ngOnDestroy(): void {
    this.synth?.removeEventListener?.('voiceschanged', this.refreshVoices);
    this.stopPolling();
    this.stop();
  }
}
