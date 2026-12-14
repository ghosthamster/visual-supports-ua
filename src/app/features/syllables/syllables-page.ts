import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { APP_LOCAL_STORAGE_KEYS } from '../../core/app-storage';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { splitText, type TextPart } from './syllables';

export const SYLLABLES_KEY = APP_LOCAL_STORAGE_KEYS.syllables;
export const MAX_TEXT_LENGTH = 3000;
/** How long the selected syllable or word stays highlighted after activation. */
const HIGHLIGHT_MS = 600;

export type SyllableStyle = 'colours' | 'hyphens' | 'arcs';
export type TextSize = 'md' | 'lg' | 'xl';

export interface SyllableOptions {
  text: string;
  style: SyllableStyle;
  size: TextSize;
  upper: boolean;
}

export const DEFAULT_OPTIONS: SyllableOptions = {
  text: 'Мама мила раму.\nСонце світить.',
  style: 'colours',
  size: 'lg',
  upper: false,
};

export const STYLES: readonly { id: SyllableStyle; title: string }[] = [
  { id: 'colours', title: 'Кольори' },
  { id: 'hyphens', title: 'Дефіси' },
  { id: 'arcs', title: 'Дуги' },
];

export const SIZES: readonly { id: TextSize; title: string }[] = [
  { id: 'md', title: 'Середній' },
  { id: 'lg', title: 'Великий' },
  { id: 'xl', title: 'Дуже великий' },
];

/** Reads saved options; anything missing or damaged falls back to the defaults. */
export function parseOptions(raw: string | null): SyllableOptions {
  let stored: Partial<Record<keyof SyllableOptions, unknown>> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object') stored = parsed;
  } catch {
    // Damaged storage: start from the defaults.
  }
  const pick = <T extends string>(value: unknown, allowed: readonly { id: T }[], fallback: T): T =>
    allowed.find((item) => item.id === value)?.id ?? fallback;
  return {
    text:
      typeof stored.text === 'string'
        ? stored.text.slice(0, MAX_TEXT_LENGTH)
        : DEFAULT_OPTIONS.text,
    style: pick(stored.style, STYLES, DEFAULT_OPTIONS.style),
    size: pick(stored.size, SIZES, DEFAULT_OPTIONS.size),
    upper: typeof stored.upper === 'boolean' ? stored.upper : DEFAULT_OPTIONS.upper,
  };
}

/** A word with the punctuation stuck to it, so that a full stop never wraps onto a line alone. */
export interface WordToken {
  readonly kind: 'word';
  readonly syllables: readonly string[];
  readonly word: string;
  readonly before: string;
  readonly after: string;
}

export type Token = WordToken | { readonly kind: 'text'; readonly text: string };

/** Glues the non-space characters next to a word («раму.», «(мама») to that word. */
export function tokenize(parts: readonly TextPart[]): Token[] {
  const tokens: Token[] = [];
  let before = '';
  parts.forEach((part, index) => {
    if (part.kind === 'word') {
      tokens.push({
        kind: 'word',
        syllables: part.syllables,
        word: part.syllables.join(''),
        before,
        after: '',
      });
      before = '';
      return;
    }
    let text = part.text;
    const previous = tokens.at(-1);
    const nextIsWord = parts[index + 1]?.kind === 'word';
    if (previous?.kind === 'word') {
      const lead = /^\S*/.exec(text)?.[0] ?? '';
      const after = nextIsWord && lead === text ? lead.replace(/[\p{Ps}\p{Pi}„]+$/u, '') : lead;
      tokens[tokens.length - 1] = { ...previous, after };
      text = text.slice(after.length);
    }
    if (nextIsWord) {
      const trail = /\S*$/.exec(text)?.[0] ?? '';
      before = trail;
      text = text.slice(0, text.length - trail.length);
    }
    if (text) tokens.push({ kind: 'text', text });
  });
  return tokens;
}

@Component({
  selector: 'app-syllables-page',
  imports: [FormsModule],
  templateUrl: './syllables-page.html',
  styleUrl: './syllables-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [UkSpeechService],
})
export class SyllablesPage {
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly voice = inject(UkSpeechService);
  private highlightTimer?: ReturnType<typeof setTimeout>;

  protected readonly styles = STYLES;
  protected readonly sizes = SIZES;
  protected readonly maxLength = MAX_TEXT_LENGTH;
  protected readonly options = signal(this.load());
  protected readonly tokens = computed(() => tokenize(splitText(this.options().text)));
  protected readonly voiceUnavailable = computed(
    () => this.voice.usingDevice() && this.voice.unavailable() && !this.voice.searching(),
  );
  /** The word and, for a syllable tap, the syllable selected for playback. */
  protected readonly active = signal<{ token: number; syllable: number | null } | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.highlightTimer));
  }

  protected update(changes: Partial<SyllableOptions>) {
    this.options.update((current) => ({ ...current, ...changes }));
    if ('text' in changes) this.stop();
    try {
      this.window?.localStorage.setItem(SYLLABLES_KEY, JSON.stringify(this.options()));
    } catch {
      // Reading still works when browser storage is unavailable.
    }
  }

  protected isActive(token: number, syllable: number): boolean {
    const active = this.active();
    return active?.token === token && (active.syllable === null || active.syllable === syllable);
  }

  /** Speaks a syllable (or a whole word when `syllable` is null) in lower case. */
  protected say(text: string, token: number, syllable: number | null) {
    this.voice.speak(text.toLowerCase());
    this.active.set({ token, syllable });
    clearTimeout(this.highlightTimer);
    this.highlightTimer = setTimeout(() => this.active.set(null), HIGHLIGHT_MS);
  }

  protected print() {
    this.stop();
    this.window?.print();
  }

  private stop() {
    this.voice.stop();
    clearTimeout(this.highlightTimer);
    this.active.set(null);
  }

  private load(): SyllableOptions {
    try {
      return parseOptions(this.window?.localStorage.getItem(SYLLABLES_KEY) ?? null);
    } catch {
      return { ...DEFAULT_OPTIONS };
    }
  }
}
