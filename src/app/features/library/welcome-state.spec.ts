import { beforeEach, describe, expect, it } from 'vitest';
import {
  isWelcomeDismissed,
  persistWelcomeDismissed,
  shouldShowWelcome,
  WELCOME_DISMISSED_KEY,
} from './welcome-state';

describe('welcome-state', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shows the welcome only when boards are loaded, empty, and not dismissed', () => {
    expect(shouldShowWelcome(undefined, false)).toBe(false);
    expect(shouldShowWelcome([], false)).toBe(true);
    expect(shouldShowWelcome([{ id: '1' }], false)).toBe(false);
    expect(shouldShowWelcome([], true)).toBe(false);
    expect(shouldShowWelcome([{ id: '1' }], true)).toBe(false);
  });

  it('persists dismissal in localStorage', () => {
    expect(isWelcomeDismissed()).toBe(false);
    persistWelcomeDismissed();
    expect(localStorage.getItem(WELCOME_DISMISSED_KEY)).toBe('1');
    expect(isWelcomeDismissed()).toBe(true);
  });

  it('handles unavailable or throwing storage without crashing', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(isWelcomeDismissed(broken)).toBe(false);
    expect(() => persistWelcomeDismissed(broken)).not.toThrow();
  });
});
