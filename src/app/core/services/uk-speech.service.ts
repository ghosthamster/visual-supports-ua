import { computed, DOCUMENT, inject, Injectable, type OnDestroy, signal } from '@angular/core';
import { bestLocalVoice, isRemoteVoice, pickVoice, rankUkrainianVoices } from '../uk-voice';
import { APP_DB } from './app-db';
import { AUDIO_FOLDER, DictionaryAudioService } from './dictionary-audio.service';
import { normalizeSpeechText } from './speech-text';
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
   * Parts spoken one after another, each with its own source order: its own recording, then its
   * dictionary voice file, then the device voice. Use it when the parts can differ in source (a
   * sentence built from board words, some of them recorded by the teacher). `text` is then only
   * the readable whole; `segments` and `recording` are ignored.
   */
  parts?: readonly SpeechPart[];
  /**
   * The teacher's own recording of this text, if there is one: the clip itself, or a promise while
   * it is still being read from storage (the tap then waits briefly, see FIRST_TAP_WAIT_MS).
   */
  recording?: Blob | Promise<Blob | undefined>;
}

export interface SpeechPart {
  text: string;
  recording?: Blob | Promise<Blob | undefined>;
}

/** A tap that arrives before the voice files are ready waits at most this long for them. */
export const FIRST_TAP_WAIT_MS = 1500;

/** Voices can arrive after the page loads: poll this often, for at most POLL_LIMIT_MS. */
const POLL_INTERVAL_MS = 250;
const POLL_LIMIT_MS = 3000;
const SEGMENT_GAP_MS = 150;
/**
 * Some devices never report the end of an utterance. A word in a sentence moves on after this long
 * anyway: a base plus a share per letter, far more than a slow voice needs.
 */
const DEVICE_WORD_BASE_MS = 2500;
const DEVICE_WORD_PER_CHAR_MS = 200;
const AUDIO_BLOB_CACHE_SIZE = 30;
const AUDIO_FETCH_TIMEOUT_MS = 8000;
// A blocked database must not delay the dictionary fallback. Normal reads are a single indexed get.
const STORED_CLIP_WAIT_MS = 150;
// After the network failed, a slow database is the last copy of the clip: wait for it a little.
const STORED_LATE_MS = 2000;
/** 5 ms of silence, mono 8-bit PCM at 8 kHz. */
const SILENT_WAV =
  'data:audio/wav;base64,UklGRkwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSgAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA';

/** The promise's value, or undefined when it has not settled after `ms`. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = new Promise<undefined>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return Promise.race([promise, wait]).finally(() => clearTimeout(timer));
}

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
  private readonly db = inject(APP_DB);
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
  private pendingDone?: () => void;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private pollStarted = 0;
  private utterance?: SpeechSynthesisUtterance;
  private enabled = true;
  /** Bumped by every tap and every stop, so a tap that is still waiting can tell it is stale. */
  private tapId = 0;
  private waitTimer?: ReturnType<typeof setTimeout>;
  private gapTimer?: ReturnType<typeof setTimeout>;
  private deviceTimer?: ReturnType<typeof setTimeout>;

  /**
   * True when the device itself cannot speak: no Ukrainian voice, or no speech synthesis. Most words
   * have a voice file or a recording, so this alone never means «без звуку»: ask `silent` about the
   * words on the page.
   */
  readonly unavailable = signal(false);

  /** Voices can be listed late: until the first search ends, a missing voice is not a fact. */
  private readonly voicesKnown = signal(false);

  /** `unavailable`, once it is certain. */
  readonly noDeviceVoice = computed(() => this.unavailable() && this.voicesKnown());

  /** Voice files that could not be loaded when they were needed (offline and not stored). */
  private readonly unreachable = signal<ReadonlySet<string>>(new Set());

  /** The current request exhausted its recorded and dictionary audio sources. */
  readonly usingDevice = signal(false);

  /**
   * What the latest request is doing: `starting` while its sound is being found, `sounding` while it
   * plays, `idle` once it ended, was stopped, or turned out to have no voice at all.
   */
  readonly phase = signal<'idle' | 'starting' | 'sounding'>('idle');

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
      this.voicesKnown.set(true);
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

  /**
   * Which of these texts (without a recording of their own) nothing here can say: there is no voice
   * file for them and no device voice. Each once, in order; empty while that is not known yet.
   */
  silent(texts: readonly string[]): string[] {
    if (!this.noDeviceVoice() || this.dictionary.loadingNow) return [];
    const unreachable = this.unreachable();
    const seen = new Set<string>();
    return texts.filter((text) => {
      const key = normalizeSpeechText(text);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      const url = this.dictionary.urlFor(text);
      return !url || unreachable.has(url);
    });
  }

  /** Remembers whether a voice file could be loaded, for `silent`. */
  private noteFile(url: string, loaded: boolean): void {
    if (this.unreachable().has(url) !== loaded) return;
    this.unreachable.update((files) => {
      const next = new Set(files);
      if (loaded) next.delete(url);
      else next.add(url);
      return next;
    });
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.stop();
  }

  speak(request: string | SpeechRequest): void {
    const { text, recording, segments, parts }: SpeechRequest =
      typeof request === 'string' ? { text: request } : request;
    const sequence = parts?.length ? parts : undefined;
    if (!this.enabled || (!text && !recording && !sequence)) return;
    this.stopPlayback();
    this.phase.set('starting');
    this.unlockAudio();
    const recordings = sequence ? sequence.map((part) => part.recording) : [recording];
    // An immediate dictionary lookup can reuse the previous tap's pending request.
    if (recordings.some(Boolean) || this.dictionary.loadingNow) this.abortFetch();
    const tap = this.tapId;
    const start = (clips: (Blob | undefined)[]) =>
      sequence
        ? this.playParts(
            sequence.map((part, index) => ({ text: part.text, recording: clips[index] })),
          )
        : this.play(text, clips[0], segments);
    if (!recordings.some((clip) => clip instanceof Promise) && !this.dictionary.loadingNow) {
      start(recordings as (Blob | undefined)[]);
      return;
    }
    // The first tap can beat the preloading of the voice files: hold it (the next tap or a stop
    // cancels it), then use the best source that is ready, within a short bound.
    const clips: (Blob | undefined)[] = recordings.map((clip) =>
      clip instanceof Promise ? undefined : clip,
    );
    const waits: Promise<unknown>[] = [this.dictionary.load()];
    recordings.forEach((clip, index) => {
      if (clip instanceof Promise) {
        waits.push(
          clip.then(
            (blob) => (clips[index] = blob),
            () => undefined,
          ),
        );
      }
    });
    const bound = new Promise<void>((resolve) => {
      this.waitTimer = setTimeout(resolve, FIRST_TAP_WAIT_MS);
    });
    void Promise.race([Promise.all(waits), bound]).then(() => {
      if (tap !== this.tapId) return;
      clearTimeout(this.waitTimer);
      this.waitTimer = undefined;
      start(clips);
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
    const ended = () => this.phase.set('idle');
    if (recording && this.playClip(URL.createObjectURL(recording), true, next, ended)) return;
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
      this.noteFile(urls[index], !!url);
      // Load one segment ahead while this one plays to keep the gap short.
      const nextClip = index + 1 < urls.length ? this.dictionaryClip(urls[index + 1]) : undefined;
      const advance = () => {
        if (nextClip) {
          this.gapTimer = setTimeout(() => void playAt(index + 1, nextClip), SEGMENT_GAP_MS);
        } else {
          this.phase.set('idle');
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

  /** Speaks each part in order; a part that cannot play is skipped after its own fallbacks. */
  private playParts(parts: readonly { text: string; recording?: Blob }[]): void {
    const tap = this.tapId;
    const run = (index: number) => {
      if (tap !== this.tapId || index >= parts.length) return;
      const next = parts[index + 1];
      this.playPart(parts[index], next && !next.recording ? next.text : undefined, () => {
        if (tap !== this.tapId) return;
        if (index + 1 >= parts.length) return this.phase.set('idle');
        this.gapTimer = setTimeout(() => run(index + 1), SEGMENT_GAP_MS);
      });
    };
    run(0);
  }

  /** One part: its recording, then its dictionary file, then the device voice. `done` ends it. */
  private playPart(
    part: { text: string; recording?: Blob },
    upcoming: string | undefined,
    done: () => void,
  ): void {
    const tap = this.tapId;
    const device = () => this.speakWithDevice(part.text, done);
    const dictionary = () => {
      const url = this.dictionary.urlFor(part.text);
      if (!url) return device();
      const clip = this.dictionaryClip(url);
      void clip.then((blobUrl) => {
        if (tap !== this.tapId) return;
        this.noteFile(url, !!blobUrl);
        // Fetch the next word while this one plays to keep the gap short.
        const nextUrl = upcoming ? this.dictionary.urlFor(upcoming) : undefined;
        if (nextUrl) void this.dictionaryClip(nextUrl);
        if (!blobUrl || !this.playClip(blobUrl, false, device, done)) device();
      });
    };
    if (
      part.recording &&
      this.playClip(URL.createObjectURL(part.recording), true, dictionary, done)
    ) {
      return;
    }
    dictionary();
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
      const stored = this.storedClip(url);
      let blob = await within(stored, STORED_CLIP_WAIT_MS);
      if (controller.signal.aborted) return undefined;
      if (!blob?.size) {
        blob = await this.networkClip(url, controller);
        // A slow database may still answer after the network failed: that copy is the only one.
        if (!blob?.size && !controller.signal.aborted) blob = await within(stored, STORED_LATE_MS);
      }
      if (!blob?.size || controller.signal.aborted) return undefined;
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

  private async networkClip(url: string, controller: AbortController): Promise<Blob | undefined> {
    try {
      const response = await fetch(url, { signal: controller.signal });
      return response.ok && !controller.signal.aborted ? await response.blob() : undefined;
    } catch {
      return undefined;
    }
  }

  /** The clip stored for an app voice file, or undefined: absent, or the database failed. */
  private async storedClip(url: string): Promise<Blob | undefined> {
    if (!url.startsWith(AUDIO_FOLDER)) return undefined;
    try {
      return (await this.db.voiceClips.get(url.slice(AUDIO_FOLDER.length)))?.blob;
    } catch {
      return undefined;
    }
  }

  /** `done` runs when the utterance ends, or at once when the device cannot speak it. */
  private speakWithDevice(text: string, done?: () => void): void {
    // The next word's file may already be on its way: only a plain request drops it.
    if (!done) this.abortFetch();
    if (!this.enabled) return;
    this.usingDevice.set(true);
    if (!text || !this.synth || !this.win?.SpeechSynthesisUtterance) {
      this.unavailable.set(true);
      this.settle(done);
      return;
    }
    this.refreshVoices();
    this.pending = text;
    this.pendingDone = done;
    if (this.voice) {
      this.playPending();
    } else {
      // Keep the text until a Ukrainian voice appears or the wait is over.
      this.startPolling();
    }
  }

  /** The device is through with a text: the next part follows, or the request is over. */
  private settle(done?: () => void): void {
    if (done) done();
    else this.phase.set('idle');
  }

  stop(): void {
    this.abortFetch();
    this.stopPlayback();
  }

  private stopPlayback(): void {
    this.tapId++;
    this.phase.set('idle');
    this.usingDevice.set(false);
    clearTimeout(this.gapTimer);
    this.gapTimer = undefined;
    clearTimeout(this.waitTimer);
    this.waitTimer = undefined;
    clearTimeout(this.deviceTimer);
    this.deviceTimer = undefined;
    this.pending = undefined;
    this.pendingDone = undefined;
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
      this.phase.set('sounding');
      started?.catch((error: unknown) => {
        // A newer tap or a mute pauses this clip first: that is not a failure.
        if ((error as DOMException | undefined)?.name !== 'AbortError') fallBack();
      });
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
    if (!this.synth) {
      this.voicesKnown.set(true);
      return;
    }
    // A new tap extends the wait window, but there is only ever one timer.
    this.pollStarted = Date.now();
    this.searching.set(true);
    if (this.pollTimer) return;
    const tick = () => {
      this.pollTimer = undefined;
      this.refreshVoices();
      if (this.voice) return;
      if (Date.now() - this.pollStarted >= POLL_LIMIT_MS) {
        const waiting = this.pending !== undefined;
        const done = this.pendingDone;
        this.pending = undefined;
        this.pendingDone = undefined;
        this.searching.set(false);
        this.voicesKnown.set(true);
        if (waiting) this.settle(done);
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
    const done = this.pendingDone;
    this.pending = undefined;
    this.pendingDone = undefined;
    if (!text || !this.enabled) return;
    this.say(text, this.voice, true, done);
  }

  private say(
    text: string,
    voice: SpeechSynthesisVoice | undefined,
    mayRetry: boolean,
    done?: () => void,
  ): void {
    if (!voice || !this.synth || !this.win) {
      this.settle(done);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clearTimer = () => {
      clearTimeout(timer);
      if (this.deviceTimer === timer) this.deviceTimer = undefined;
    };
    const finish = () => {
      clearTimer();
      this.settle(done);
    };
    try {
      const message = new this.win.SpeechSynthesisUtterance(text);
      message.lang = 'uk-UA';
      message.voice = voice;
      message.rate = this.settings.rate();
      // Keep a strong reference until the engine finishes or we cancel it.
      this.utterance = message;
      message.onend = () => {
        if (this.utterance !== message) return;
        this.utterance = undefined;
        finish();
      };
      message.onerror = (event) => {
        if (this.utterance !== message) return;
        this.utterance = undefined;
        clearTimer();
        const reason = (event as SpeechSynthesisErrorEvent | undefined)?.error;
        if (reason === 'canceled' || reason === 'interrupted') {
          this.phase.set('idle');
          return;
        }
        if (mayRetry && isRemoteVoice(voice)) {
          // The online voice failed (probably no network): remember it and use a local one.
          this.settings.remoteFailed.set(true);
          const local = bestLocalVoice(this.voices);
          if (local && !isRemoteVoice(local) && this.enabled) {
            this.say(text, local, false, done);
            return;
          }
        }
        this.unavailable.set(true);
        this.settle(done);
      };
      if (done) {
        clearTimeout(this.deviceTimer);
        timer = setTimeout(
          () => {
            if (this.utterance !== message) return;
            this.utterance = undefined;
            this.deviceTimer = undefined;
            // Unwedge engines that never report onend and keep slow voices from overlapping.
            this.synth?.cancel?.();
            done();
          },
          DEVICE_WORD_BASE_MS + text.length * DEVICE_WORD_PER_CHAR_MS,
        );
        this.deviceTimer = timer;
      }
      this.unavailable.set(false);
      this.synth.speak(message);
      this.phase.set('sounding');
    } catch {
      this.utterance = undefined;
      this.unavailable.set(true);
      finish();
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
