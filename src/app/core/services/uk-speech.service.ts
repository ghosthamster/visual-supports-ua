import { DOCUMENT, inject, Injectable, type OnDestroy, signal } from '@angular/core';
import { bestLocalVoice, isRemoteVoice, pickVoice, rankUkrainianVoices } from '../uk-voice';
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
const AUDIO_BLOB_CACHE_SIZE = 30;
const AUDIO_FETCH_TIMEOUT_MS = 8000;
/** 5 ms of silence, mono 8-bit PCM at 8 kHz. */
const SILENT_WAV =
  'data:audio/wav;base64,UklGRkwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSgAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA';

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
  private clipId = 0;
  private recordingUrl?: string;
  /** Only one fetch at a time, either the current clip or the next segment. */
  private inFlight?: {
    url: string;
    controller: AbortController;
    promise: Promise<string | undefined>;
  };
  /** Oldest first. Dictionary URLs survive stop() so repeated taps can reuse them. */
  private readonly dictionaryUrls = new Map<string, string>();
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

  /** The current request exhausted its recorded and dictionary audio sources. */
  readonly usingDevice = signal(false);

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
    this.stopPlayback();
    this.unlockAudio();
    // An immediate dictionary lookup can reuse the previous tap's pending request.
    if (recording || this.dictionary.loadingNow) this.abortFetch();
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

  /**
   * WebKit grants playback per element, and only to a play() call made inside a user gesture.
   * Prime the element in the tap, before waiting for any files. This runs on every tap, not just
   * the first: a first speak() that is not a gesture (a game that reads its prompt when it opens)
   * is refused, and the element would then stay locked for the whole session. The element is idle
   * here (stopPlayback ran first), and the unlock source is dropped before the real clip is set.
   */
  private unlockAudio(): void {
    if (!this.win?.Audio) return;
    try {
      this.audio ??= new this.win.Audio();
      this.audio.src = SILENT_WAV;
      void this.audio.play()?.catch(() => undefined);
    } catch {
      // Best effort. Real clips still have their normal fallback.
    }
    this.stopClip();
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
    const playAt = async (index: number, clip: Promise<string | undefined>) => {
      const url = await clip;
      if (tap !== this.tapId) return;
      // Load one segment ahead while this one plays to keep the gap short.
      const nextClip = index + 1 < urls.length ? this.dictionaryClip(urls[index + 1]) : undefined;
      const advance = () => {
        if (nextClip) {
          this.gapTimer = setTimeout(() => void playAt(index + 1, nextClip), SEGMENT_GAP_MS);
        }
      };
      const failed = () => {
        // Voices can arrive late without a voiceschanged event; re-check before skipping ahead.
        this.refreshVoices();
        if (nextClip && !(this.voice && this.win?.SpeechSynthesisUtterance)) {
          advance();
        } else {
          this.speakWithDevice(text);
        }
      };
      if (!url || !this.playClip(url, false, failed, advance)) failed();
    };
    void playAt(0, this.dictionaryClip(urls[0]));
  }

  private abortFetch(): void {
    this.inFlight?.controller.abort();
    this.inFlight = undefined;
  }

  private dictionaryClip(url: string): Promise<string | undefined> {
    if (this.inFlight?.url === url && !this.inFlight.controller.signal.aborted) {
      return this.inFlight.promise;
    }
    this.abortFetch();
    const cached = this.dictionaryUrls.get(url);
    if (cached) {
      this.dictionaryUrls.delete(url);
      this.dictionaryUrls.set(url, cached);
      return Promise.resolve(cached);
    }

    const controller = new AbortController();
    const promise = this.fetchClip(url, controller).finally(() => {
      if (this.inFlight?.controller === controller) this.inFlight = undefined;
    });
    this.inFlight = { url, controller, promise };
    return promise;
  }

  /**
   * Safari requests byte ranges for media URLs, which the Angular service worker cannot serve
   * from its cache. Fetch the whole MP3 and let the audio element seek within a local blob.
   */
  private async fetchClip(url: string, controller: AbortController): Promise<string | undefined> {
    const timer = setTimeout(() => controller.abort(), AUDIO_FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok || controller.signal.aborted) return undefined;
      const blob = await response.blob();
      if (!blob.size || controller.signal.aborted) return undefined;
      // Some servers label MP3s as application/octet-stream.
      const audio = blob.type.startsWith('audio/')
        ? blob
        : new Blob([blob], { type: 'audio/mpeg' });
      const objectUrl = URL.createObjectURL(audio);
      this.dictionaryUrls.set(url, objectUrl);
      if (this.dictionaryUrls.size > AUDIO_BLOB_CACHE_SIZE) {
        for (const [key, evicted] of this.dictionaryUrls) {
          if (evicted === this.audio?.src) continue;
          this.dictionaryUrls.delete(key);
          URL.revokeObjectURL(evicted);
          break;
        }
      }
      return objectUrl;
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  private speakWithDevice(text: string): void {
    this.abortFetch();
    if (!this.enabled) return;
    this.usingDevice.set(true);
    if (!text || !this.synth || !this.win?.SpeechSynthesisUtterance) {
      this.unavailable.set(true);
      return;
    }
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
    this.abortFetch();
    this.stopPlayback();
  }

  private stopPlayback(): void {
    this.tapId++;
    this.usingDevice.set(false);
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
    isRecording: boolean,
    next: () => void,
    ended?: () => void,
  ): boolean {
    const clip = this.audio;
    if (!clip) {
      if (isRecording) URL.revokeObjectURL(url);
      return false;
    }
    try {
      const id = ++this.clipId;
      this.recordingUrl = isRecording ? url : undefined;
      const fallBack = () => {
        if (this.clipId !== id) return;
        this.stopClip();
        next();
      };
      clip.onended = () => {
        if (this.clipId !== id) return;
        this.stopClip();
        ended?.();
      };
      clip.onerror = fallBack;
      clip.src = url;
      const started = clip.play() as Promise<void> | undefined;
      started?.then(
        () => {
          if (this.clipId === id) this.unavailable.set(false);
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
    this.clipId++;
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
    if (this.recordingUrl) URL.revokeObjectURL(this.recordingUrl);
    this.recordingUrl = undefined;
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
    for (const url of this.dictionaryUrls.values()) URL.revokeObjectURL(url);
    this.dictionaryUrls.clear();
  }
}
