import { APP_LOCAL_STORAGE_KEYS } from './app-storage';
import { computed, DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';

export type ResolvedTheme = 'day' | 'night' | 'calm' | 'contrast';
export type ThemePreference = 'auto' | ResolvedTheme;

export interface ThemeOption {
  readonly id: ThemePreference;
  readonly labelUk: string;
  readonly shortDescriptionUk: string;
}

export const THEME_STORAGE_KEY = APP_LOCAL_STORAGE_KEYS.theme;

export const VALID_THEME_PREFERENCES: readonly ThemePreference[] = [
  'auto',
  'day',
  'night',
  'calm',
  'contrast',
] as const;

export const THEME_META_COLORS: Readonly<Record<ResolvedTheme, string>> = {
  day: '#ffffff',
  night: '#1e2532',
  calm: '#f5f7f3',
  contrast: '#000000',
};

export const THEME_OPTIONS: readonly ThemeOption[] = [
  {
    id: 'auto',
    labelUk: 'Авто',
    shortDescriptionUk: 'Слідує налаштуванню системи (День або Ніч)',
  },
  {
    id: 'day',
    labelUk: 'День',
    shortDescriptionUk: 'Тепла світла палітра для денного класу',
  },
  {
    id: 'night',
    labelUk: 'Ніч',
    shortDescriptionUk: 'Темна палітра без відблисків для приглушеного світла',
  },
  {
    id: 'calm',
    labelUk: 'Спокійна',
    shortDescriptionUk: 'М’які приглушені пастелі зі зниженим сенсорним навантаженням',
  },
  {
    id: 'contrast',
    labelUk: 'Контраст',
    shortDescriptionUk: 'Високий контраст AAA (CVI / слабкий зір): чорний, жовтий, товсті рамки',
  },
] as const;

const VALID_PREFERENCES = new Set<ThemePreference>(VALID_THEME_PREFERENCES);

function isThemePreference(value: string | null): value is ThemePreference {
  return value !== null && VALID_PREFERENCES.has(value as ThemePreference);
}

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  private readonly prefersDark = signal<boolean>(this.readPrefersDark());
  private readonly currentTheme = signal<ThemePreference>(this.readStoredTheme());

  /** User-selected theme preference (including 'auto'). */
  readonly theme = this.currentTheme.asReadonly();

  /** Concrete theme currently applied to the document. */
  readonly resolvedTheme = computed<ResolvedTheme>(() => {
    const pref = this.currentTheme();
    if (pref === 'auto') {
      return this.prefersDark() ? 'night' : 'day';
    }
    return pref;
  });

  /** Available theme options in display order. */
  readonly options = THEME_OPTIONS;

  constructor() {
    this.applyToDocument();
    this.listenToSystemColorScheme();
    this.listenToStorageSync();
  }

  /** Set and persist the user's theme preference. */
  setTheme(preference: ThemePreference): void {
    if (!VALID_PREFERENCES.has(preference)) {
      return;
    }
    this.currentTheme.set(preference);
    this.writeStoredTheme(preference);
    this.applyToDocument();
  }

  private applyToDocument(): void {
    const root = this.document?.documentElement;
    if (!root) {
      return;
    }
    const resolved = this.resolvedTheme();
    root.setAttribute('data-theme', resolved);
    root.setAttribute('data-theme-preference', this.currentTheme());
    this.updateThemeColorMeta(resolved);
  }

  private updateThemeColorMeta(resolved: ResolvedTheme): void {
    const head = this.document?.head;
    if (!head) {
      return;
    }
    let meta = head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) {
      meta = this.document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      head.appendChild(meta);
    }
    meta.setAttribute('content', THEME_META_COLORS[resolved]);
  }

  private readStoredTheme(): ThemePreference {
    try {
      const storage = this.document?.defaultView?.localStorage;
      const stored = storage?.getItem(THEME_STORAGE_KEY) ?? null;
      return isThemePreference(stored) ? stored : 'auto';
    } catch {
      return 'auto';
    }
  }

  private writeStoredTheme(preference: ThemePreference): void {
    try {
      this.document?.defaultView?.localStorage?.setItem(THEME_STORAGE_KEY, preference);
    } catch {
      // Storage may be unavailable in private browsing or restricted embeds.
    }
  }

  private getDarkMediaQuery(): MediaQueryList | null {
    const win = this.document?.defaultView;
    if (!win || typeof win.matchMedia !== 'function') {
      return null;
    }
    return win.matchMedia('(prefers-color-scheme: dark)');
  }

  private readPrefersDark(): boolean {
    return this.getDarkMediaQuery()?.matches ?? false;
  }

  private listenToSystemColorScheme(): void {
    const mediaQuery = this.getDarkMediaQuery();
    if (!mediaQuery) {
      return;
    }

    const onChange = (event: MediaQueryListEvent): void => {
      this.prefersDark.set(event.matches);
      this.applyToDocument();
    };

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', onChange);
      this.destroyRef.onDestroy(() => mediaQuery.removeEventListener('change', onChange));
    } else if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(onChange);
      this.destroyRef.onDestroy(() => mediaQuery.removeListener(onChange));
    }
  }

  private listenToStorageSync(): void {
    const win = this.document?.defaultView;
    if (!win || typeof win.addEventListener !== 'function') {
      return;
    }

    const onStorage = (event: StorageEvent): void => {
      if (event.key !== null && event.key !== THEME_STORAGE_KEY) {
        return;
      }
      const next: ThemePreference = isThemePreference(event.newValue) ? event.newValue : 'auto';
      if (next !== this.currentTheme()) {
        this.currentTheme.set(next);
        this.applyToDocument();
      }
    };

    win.addEventListener('storage', onStorage);
    this.destroyRef.onDestroy(() => win.removeEventListener('storage', onStorage));
  }
}
