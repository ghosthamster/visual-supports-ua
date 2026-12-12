import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { shouldShowWelcome, WELCOME_DISMISSED_KEY, WelcomeState } from './welcome-state';

describe('welcome-state', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  it('shows the welcome only when boards are loaded, empty, and not dismissed', () => {
    expect(shouldShowWelcome(undefined, false)).toBe(false);
    expect(shouldShowWelcome([], false)).toBe(true);
    expect(shouldShowWelcome([{ id: '1' }], false)).toBe(false);
    expect(shouldShowWelcome([], true)).toBe(false);
    expect(shouldShowWelcome([{ id: '1' }], true)).toBe(false);
  });

  it('persists dismissal in localStorage', () => {
    const state = TestBed.inject(WelcomeState);
    expect(state.isDismissed()).toBe(false);
    state.dismiss();
    expect(localStorage.getItem(WELCOME_DISMISSED_KEY)).toBe('1');
    expect(state.isDismissed()).toBe(true);
  });

  it('keeps dismissal in root-scoped memory for the session when storage throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const state = TestBed.inject(WelcomeState);
    expect(state.isDismissed(broken)).toBe(false);
    expect(() => state.dismiss(broken)).not.toThrow();
    expect(state.isDismissed(broken)).toBe(true);

    // Same root-scoped singleton preserves dismissal across views in this session.
    expect(TestBed.inject(WelcomeState).isDismissed(broken)).toBe(true);
  });

  it('keeps dismissal in memory when only setItem throws (e.g. quota exceeded)', () => {
    const readOnly = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const state = TestBed.inject(WelcomeState);
    expect(state.isDismissed(readOnly)).toBe(false);
    state.dismiss(readOnly);
    expect(state.isDismissed(readOnly)).toBe(true);
  });
});
