import { APP_LOCAL_STORAGE_KEYS } from '../app-storage';
import { DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { clampVoiceRate, DEFAULT_VOICE_RATE } from '../uk-voice';

export const VOICE_STORAGE_KEY = APP_LOCAL_STORAGE_KEYS.voice;

interface StoredVoice {
  voiceURI: string | null;
  rate: number;
}

function parse(raw: string | null): StoredVoice {
  try {
    const value: unknown = raw ? JSON.parse(raw) : null;
    if (typeof value === 'object' && value !== null) {
      const { voiceURI, rate } = value as Record<string, unknown>;
      return {
        voiceURI: typeof voiceURI === 'string' && voiceURI ? voiceURI : null,
        rate: clampVoiceRate(rate),
      };
    }
  } catch {
    // A hand-edited or corrupt value falls back to the defaults.
  }
  return { voiceURI: null, rate: DEFAULT_VOICE_RATE };
}

/** Device-local read-aloud preferences (voice and speed); never part of backups. */
@Injectable({ providedIn: 'root' })
export class VoiceSettingsService {
  private readonly win = inject(DOCUMENT).defaultView;
  private readonly initial = parse(this.read());
  /** Id (see voiceId()) of the chosen voice, or null for «Автоматично». */
  readonly voiceId = signal<string | null>(this.initial.voiceURI);
  readonly rate = signal(this.initial.rate);
  /** Set for the rest of the session once an online voice failed to speak. */
  readonly remoteFailed = signal(false);

  constructor() {
    const win = this.win;
    if (!win?.addEventListener) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== VOICE_STORAGE_KEY) return;
      // Re-read storage instead of trusting event.newValue (which may be stale or reordered).
      const next = parse(this.read());
      this.voiceId.set(next.voiceURI);
      this.rate.set(next.rate);
    };
    win.addEventListener('storage', onStorage);
    inject(DestroyRef).onDestroy(() => win.removeEventListener('storage', onStorage));
  }

  setVoice(voiceURI: string | null): void {
    this.voiceId.set(voiceURI || null);
    this.write();
  }

  setRate(rate: number): void {
    this.rate.set(clampVoiceRate(rate));
    this.write();
  }

  reset(): void {
    this.remoteFailed.set(false);
    this.voiceId.set(null);
    this.rate.set(DEFAULT_VOICE_RATE);
    try {
      this.win?.localStorage?.removeItem(VOICE_STORAGE_KEY);
    } catch {
      // Nothing to clear when storage is blocked.
    }
  }

  private read(): string | null {
    try {
      return this.win?.localStorage?.getItem(VOICE_STORAGE_KEY) ?? null;
    } catch {
      return null;
    }
  }

  private write(): void {
    try {
      this.win?.localStorage?.setItem(
        VOICE_STORAGE_KEY,
        JSON.stringify({ voiceURI: this.voiceId(), rate: this.rate() }),
      );
    } catch {
      // Storage may be unavailable; the choice still applies until reload.
    }
  }
}
