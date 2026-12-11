import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_META_COLORS,
  THEME_STORAGE_KEY,
  ThemeService,
  VALID_THEME_PREFERENCES,
} from './theme.service';

interface MockMediaQueryList {
  matches: boolean;
  media: string;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  emit: (matches: boolean) => void;
}

function createMockMatchMedia(initialMatches: boolean): {
  mql: MockMediaQueryList;
  matchMedia: (query: string) => MediaQueryList;
} {
  let listener: ((event: MediaQueryListEvent) => void) | null = null;
  const mql: MockMediaQueryList = {
    matches: initialMatches,
    media: '(prefers-color-scheme: dark)',
    addEventListener: vi.fn((event: string, cb: (e: MediaQueryListEvent) => void) => {
      if (event === 'change') {
        listener = cb;
      }
    }),
    removeEventListener: vi.fn((event: string, cb: (e: MediaQueryListEvent) => void) => {
      if (event === 'change' && listener === cb) {
        listener = null;
      }
    }),
    emit(matches: boolean) {
      this.matches = matches;
      listener?.({ matches, media: this.media } as MediaQueryListEvent);
    },
  };

  return {
    mql,
    matchMedia: () => mql as unknown as MediaQueryList,
  };
}

describe('ThemeService', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-theme-preference');
    document.head.querySelector('meta[name="theme-color"]')?.remove();
  });

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function setup(prefersDark = false) {
    const mock = createMockMatchMedia(prefersDark);
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: mock.matchMedia,
    });

    TestBed.configureTestingModule({
      providers: [{ provide: DOCUMENT, useValue: document }],
    });
    const service = TestBed.inject(ThemeService);
    return { service, mql: mock.mql };
  }

  it('defaults to auto and resolves to day when system prefers light', () => {
    const { service } = setup(false);
    expect(service.theme()).toBe('auto');
    expect(service.resolvedTheme()).toBe('day');
    expect(document.documentElement.getAttribute('data-theme')).toBe('day');
    expect(document.documentElement.getAttribute('data-theme-preference')).toBe('auto');
    expect(document.head.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      THEME_META_COLORS.day,
    );
  });

  it('resolves auto to night when system prefers dark', () => {
    const { service } = setup(true);
    expect(service.theme()).toBe('auto');
    expect(service.resolvedTheme()).toBe('night');
    expect(document.documentElement.getAttribute('data-theme')).toBe('night');
    expect(document.head.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      THEME_META_COLORS.night,
    );
  });

  it('restores a persisted theme from localStorage on startup', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'calm');
    const { service } = setup(true);
    expect(service.theme()).toBe('calm');
    expect(service.resolvedTheme()).toBe('calm');
    expect(document.documentElement.getAttribute('data-theme')).toBe('calm');
    expect(document.head.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      THEME_META_COLORS.calm,
    );
  });

  it('falls back to auto when localStorage holds an invalid value', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'neon-party');
    const { service } = setup(false);
    expect(service.theme()).toBe('auto');
    expect(service.resolvedTheme()).toBe('day');
  });

  it('applies, persists, and updates theme-color meta for each explicit theme', () => {
    const { service } = setup(false);

    for (const theme of ['day', 'night', 'calm', 'contrast'] as const) {
      service.setTheme(theme);
      expect(service.theme()).toBe(theme);
      expect(service.resolvedTheme()).toBe(theme);
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe(theme);
      expect(document.documentElement.getAttribute('data-theme')).toBe(theme);
      expect(document.head.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
        THEME_META_COLORS[theme],
      );
    }
  });

  it('updates resolvedTheme when prefers-color-scheme changes in auto mode', () => {
    const { service, mql } = setup(false);
    expect(service.resolvedTheme()).toBe('day');

    mql.emit(true);
    expect(service.resolvedTheme()).toBe('night');
    expect(document.documentElement.getAttribute('data-theme')).toBe('night');
    expect(document.head.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      THEME_META_COLORS.night,
    );

    mql.emit(false);
    expect(service.resolvedTheme()).toBe('day');
    expect(document.documentElement.getAttribute('data-theme')).toBe('day');
  });

  it('keeps an explicit theme when prefers-color-scheme changes', () => {
    const { service, mql } = setup(false);
    service.setTheme('contrast');

    mql.emit(true);
    expect(service.resolvedTheme()).toBe('contrast');
    expect(document.documentElement.getAttribute('data-theme')).toBe('contrast');
  });

  it('syncs theme across browser tabs via the window storage event', () => {
    const { service } = setup(false);

    window.dispatchEvent(
      new StorageEvent('storage', { key: THEME_STORAGE_KEY, newValue: 'contrast' }),
    );
    expect(service.theme()).toBe('contrast');
    expect(service.resolvedTheme()).toBe('contrast');
    expect(document.documentElement.getAttribute('data-theme')).toBe('contrast');
    expect(document.head.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      THEME_META_COLORS.contrast,
    );

    window.dispatchEvent(new StorageEvent('storage', { key: 'other-key', newValue: 'day' }));
    expect(service.theme()).toBe('contrast');

    window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY, newValue: null }));
    expect(service.theme()).toBe('auto');
    expect(service.resolvedTheme()).toBe('day');
  });

  it('handles localStorage errors gracefully without throwing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Storage blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Quota exceeded');
    });

    const { service } = setup(false);
    expect(service.theme()).toBe('auto');

    expect(() => service.setTheme('contrast')).not.toThrow();
    expect(service.theme()).toBe('contrast');
    expect(document.documentElement.getAttribute('data-theme')).toBe('contrast');
  });

  it('removes matchMedia and storage listeners when destroyed', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const { mql } = setup(false);
    expect(mql.addEventListener).toHaveBeenCalledTimes(1);

    TestBed.resetTestingModule();
    expect(mql.removeEventListener).toHaveBeenCalledTimes(1);
    expect(removeSpy).toHaveBeenCalledWith('storage', expect.any(Function));
  });

  it('keeps the index.html no-flash script in sync with service constants and meta tags', async () => {
    const fsSpecifier = 'node:fs';
    const pathSpecifier = 'node:path';
    const fs = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (filePath: string, encoding: string) => string;
    };
    const path = (await import(/* @vite-ignore */ pathSpecifier)) as {
      resolve: (...segments: string[]) => string;
    };
    const html = fs.readFileSync(path.resolve('src/index.html'), 'utf8');
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain('<meta name="theme-color"');

    const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
    expect(scriptMatch).not.toBeNull();
    const inlineScript = scriptMatch?.[1] ?? '';

    expect(inlineScript).toContain(`'${THEME_STORAGE_KEY}'`);
    for (const pref of VALID_THEME_PREFERENCES) {
      expect(inlineScript).toContain(`'${pref}'`);
    }
    expect(inlineScript).toContain('data-theme');
    expect(inlineScript).toContain('data-theme-preference');
    expect(inlineScript).toContain('prefers-color-scheme: dark');

    for (const color of Object.values(THEME_META_COLORS)) {
      expect(inlineScript).toContain(color);
    }
  });
});
