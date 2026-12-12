import { DOCUMENT, inject, Injectable, type OnDestroy, signal } from '@angular/core';
import { pickVoice, rankUkrainianVoices } from '../uk-voice';
import { VoiceSettingsService } from './voice-settings.service';

/**
 * Ukrainian Web Speech synthesis helper for child-facing show modes (talk boards, scales).
 * Provide per component so each view owns its voice listener and cancels speech on destroy.
 */
@Injectable()
export class UkSpeechService implements OnDestroy {
  private readonly win = inject(DOCUMENT).defaultView;
  private readonly synth = this.win?.speechSynthesis;
  private readonly settings = inject(VoiceSettingsService);
  private voices: SpeechSynthesisVoice[] = [];
  private pending?: string;
  private timeout?: ReturnType<typeof setTimeout>;
  private utterance?: SpeechSynthesisUtterance;
  private enabled = true;

  /** True when the browser has no Ukrainian voice or no Web Speech synthesis support. */
  readonly unavailable = signal(false);

  /** Available Ukrainian voices, best first. */
  readonly ukVoices = signal<SpeechSynthesisVoice[]>([]);

  private readonly refreshVoices = () => {
    try {
      this.voices = this.synth?.getVoices() ?? [];
    } catch {
      this.voices = [];
    }
    this.ukVoices.set(rankUkrainianVoices(this.voices));
    this.unavailable.set(!this.voice || !this.win?.SpeechSynthesisUtterance);
    if (this.voices.length && this.pending) this.playPending();
  };

  constructor() {
    this.synth?.addEventListener?.('voiceschanged', this.refreshVoices);
    this.refreshVoices();
  }

  private get voice(): SpeechSynthesisVoice | undefined {
    return pickVoice(this.voices, this.settings.voiceURI());
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.stop();
  }

  speak(text: string): void {
    if (!this.enabled || !text) return;
    this.stop();
    if (!this.synth || !this.win?.SpeechSynthesisUtterance) return;
    if (!this.voices.length) this.refreshVoices();
    this.pending = text;
    if (this.voices.length) {
      this.playPending();
    } else {
      // Some engines fill the list without dispatching voiceschanged.
      this.timeout = setTimeout(() => {
        this.refreshVoices();
        this.pending = undefined;
      }, 800);
    }
  }

  stop(): void {
    clearTimeout(this.timeout);
    this.pending = undefined;
    if (this.utterance) {
      this.utterance = undefined;
      this.synth?.cancel?.();
    }
  }

  private playPending(): void {
    clearTimeout(this.timeout);
    const text = this.pending;
    this.pending = undefined;
    const voice = this.voice;
    if (!text || !voice || !this.enabled || !this.synth || !this.win) return;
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
      message.onerror = () => {
        if (this.utterance !== message) return;
        this.utterance = undefined;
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
    this.stop();
  }
}
