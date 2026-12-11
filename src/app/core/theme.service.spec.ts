import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY, ThemeService } from './theme.service';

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
  });

  it('resolves auto to night when system prefers dark', () => {
    const { service } = setup(true);
    expect(service.theme()).toBe('auto');
    expect(service.resolvedTheme()).toBe('night');
    expect(document.documentElement.getAttribute('data-theme')).toBe('night');
  });

  it('restores a persisted theme from localStorage on startup', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'calm');
    const { service } = setup(true);
    expect(service.theme()).toBe('calm');
    expect(service.resolvedTheme()).toBe('calm');
    expect(document.documentElement.getAttribute('data-theme')).toBe('calm');
  });

  it('falls back to auto when localStorage holds an invalid value', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'neon-party');
    const { service } = setup(false);
    expect(service.theme()).toBe('auto');
    expect(service.resolvedTheme()).toBe('day');
  });

  it('applies and persists each explicit theme via setTheme', () => {
    const { service } = setup(false);

    for (const theme of ['day', 'night', 'calm', 'contrast'] as const) {
      service.setTheme(theme);
      expect(service.theme()).toBe(theme);
      expect(service.resolvedTheme()).toBe(theme);
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe(theme);
      expect(document.documentElement.getAttribute('data-theme')).toBe(theme);
    }
  });

  it('updates resolvedTheme when prefers-color-scheme changes in auto mode', () => {
    const { service, mql } = setup(false);
    expect(service.resolvedTheme()).toBe('day');

    mql.emit(true);
    expect(service.resolvedTheme()).toBe('night');
    expect(document.documentElement.getAttribute('data-theme')).toBe('night');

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

  it('toggles between day and night via toggleDayNight', () => {
    const { service } = setup(false);

    service.toggleDayNight();
    expect(service.theme()).toBe('night');
    expect(service.resolvedTheme()).toBe('night');

    service.toggleDayNight();
    expect(service.theme()).toBe('day');
    expect(service.resolvedTheme()).toBe('day');

    service.setTheme('calm');
    service.toggleDayNight();
    expect(service.theme()).toBe('night');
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

  it('removes the matchMedia listener when destroyed', () => {
    const { mql } = setup(false);
    expect(mql.addEventListener).toHaveBeenCalledTimes(1);

    TestBed.resetTestingModule();
    expect(mql.removeEventListener).toHaveBeenCalledTimes(1);
  });
});
