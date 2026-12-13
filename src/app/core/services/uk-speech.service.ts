import { DOCUMENT, inject, Injectable, type OnDestroy, signal } from '@angular/core';
import { bestLocalVoice, isRemoteVoice, pickVoice, rankUkrainianVoices } from '../uk-voice';
import { AudioBlobCache } from './audio-blob-cache.service';
import { DictionaryAudioService } from './dictionary-audio.service';
import { VoiceSettingsService } from './voice-settings.service';

/**
 * What to say. Priority: a teacher's `recording`, then the pre-generated dictionary voice for the
 * text, then the device's Web Speech voice. A recording that fails to play falls back to the next
 * one in this order.
 */
export interface SpeechRequest {
  text: string;
  /** Optional individual dictionary keys, in spoken order. The device reads the full text. */
  segments?: readonly string[];
  /**
   * The teacher's own recording of this text, if there is one: the clip itself, or a promise while
   * it is still being read from storage (the tap then waits briefly, see FIRST_TAP_WAIT_MS).
   */
  recording?: Blob | Promise<Blob | undefined>;
}

/** A tap that arrives before the voice files are ready waits at most this long for them. */
export const FIRST_TAP_WAIT_MS = 1500;

/** Voices can arrive after the page loads: poll this often, for at most POLL_LIMIT_MS. */
const POLL_INTERVAL_MS = 250;
const POLL_LIMIT_MS = 3000;
const SEGMENT_GAP_MS = 150;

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
  private readonly blobs = inject(AudioBlobCache);
  private audio?: HTMLAudioElement;
  private objectUrl?: string;
  private voices: SpeechSynthesisVoice[] = [];
  private pending?: string;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private pollStarted = 0;
  private utterance?: SpeechSynthesisUtterance;
  private enabled = true;
  /** Bumped by every tap and every stop, so a tap that is still waiting can tell it is stale. */
  private tapId = 0;
  private waitTimer?: ReturnType<typeof setTimeout>;
  private gapTimer?: ReturnType<typeof setTimeout>;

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
    const { text, recording, segments }: SpeechRequest =
      typeof request === 'string' ? { text: request } : request;
    if (!this.enabled || (!text && !recording)) return;
    this.stop();
    const tap = this.tapId;
    const recordingLoading = recording instanceof Promise;
    if (!recordingLoading && !this.dictionary.loadingNow) {
      this.play(text, recording, segments);
      return;
    }
    // The first tap can beat the preloading of the voice files: hold it (the next tap or a stop
    // cancels it), then use the best source that is ready, within a short bound.
    let clip: Blob | undefined;
    const waits: Promise<unknown>[] = [this.dictionary.load()];
    if (recordingLoading) {
      waits.push(
        recording.then(
          (blob) => (clip = blob),
          () => undefined,
        ),
      );
    } else {
      clip = recording;
    }
    const bound = new Promise<void>((resolve) => {
      this.waitTimer = setTimeout(resolve, FIRST_TAP_WAIT_MS);
    });
    void Promise.race([Promise.all(waits), bound]).then(() => {
      if (tap !== this.tapId) return;
      clearTimeout(this.waitTimer);
      this.waitTimer = undefined;
      this.play(text, clip, segments);
    });
  }

  /** Recording, then the dictionary voice file, then the device voice; each falls back to the next. */
  private play(text: string, recording?: Blob, segments: readonly string[] = [text]): void {
    const next = () => this.playDictionary(text, segments);
    if (recording && this.playClip(URL.createObjectURL(recording), true, next)) return;
    next();
  }

  private playDictionary(text: string, segments: readonly string[]): void {
    const urls = segments
      .map((segment) => this.dictionary.urlFor(segment))
      .filter((url) => url !== undefined);
    if (!urls.length) return this.speakWithDevice(text);
    if (urls.length < segments.length) {
      this.refreshVoices();
      if (this.voice && this.win?.SpeechSynthesisUtterance) return this.speakWithDevice(text);
    }

    const tap = this.tapId;
    // Start loading every segment now (the cache shares in-flight loads), so the gaps stay short.
    for (const url of urls) void this.blobs.get(url);
    const playAt = (index: number) => {
      if (tap !== this.tapId) return;
      const advance = () => {
        if (index + 1 < urls.length) {
          this.gapTimer = setTimeout(() => playAt(index + 1), SEGMENT_GAP_MS);
        }
      };
      const failed = () => {
        // Voices can arrive late without a voiceschanged event; re-check before skipping ahead.
        this.refreshVoices();
        if (index + 1 < urls.length && !(this.voice && this.win?.SpeechSynthesisUtterance)) {
          advance();
        } else {
          this.speakWithDevice(text);
        }
      };
      // The file is played from a Blob, not from its URL: see AudioBlobCache. A file that cannot be
      // loaded counts as a playback failure. A tap or stop meanwhile makes this result stale.
      void this.blobs.get(urls[index]).then((blob) => {
        if (tap !== this.tapId) return;
        if (!blob || !this.playClip(URL.createObjectURL(blob), true, failed, advance)) failed();
      });
    };
    playAt(0);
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
    this.tapId++;
    clearTimeout(this.gapTimer);
    this.gapTimer = undefined;
    clearTimeout(this.waitTimer);
    this.waitTimer = undefined;
    this.pending = undefined;
    this.stopClip();
    if (this.utterance) {
      this.utterance = undefined;
      this.synth?.cancel?.();
    }
  }

  /** Plays a clip; if it cannot play, `next` runs (a clip that cannot even start returns false). */
  private playClip(
    url: string,
    isObjectUrl: boolean,
    next: () => void,
    ended?: () => void,
  ): boolean {
    const AudioCtor = this.win?.Audio;
    if (!AudioCtor) {
      if (isObjectUrl) URL.revokeObjectURL(url);
      return false;
    }
    // Owned from here on: stopClip revokes it, including when the element cannot be created.
    this.objectUrl = isObjectUrl ? url : undefined;
    try {
      const clip = new AudioCtor();
      this.audio = clip;
      const fallBack = () => {
        if (this.audio !== clip) return;
        this.stopClip();
        next();
      };
      clip.onended = () => {
        if (this.audio !== clip) return;
        this.stopClip();
        ended?.();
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
