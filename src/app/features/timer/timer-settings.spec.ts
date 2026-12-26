import { findPin } from '../../data/vocabulary-pins';
import { describe, expect, it, vi } from 'vitest';
import { VOCABULARY_UK } from '../../data/vocabulary-uk';
import {
  buildThenOptions,
  clampSeconds,
  DEFAULT_TIMER_SETTINGS,
  loadTimerSettings,
  MAX_SECONDS,
  MIN_SECONDS,
  parseTimerSettings,
  pictogramUrl,
  POPULAR_THEN_OPTIONS,
  saveTimerSettings,
  searchThenOptions,
  THEN_RESULT_LIMIT,
  TIMER_STORAGE_KEY,
} from './timer-settings';

describe('timer settings', () => {
  it('starts with digits hidden and the end sound on', () => {
    expect(DEFAULT_TIMER_SETTINGS.showDigits).toBe(false);
    expect(DEFAULT_TIMER_SETTINGS.sound).toBe(true);
    expect(DEFAULT_TIMER_SETTINGS.then).toBeNull();
  });

  it('clamps the duration', () => {
    expect(clampSeconds(0)).toBe(MIN_SECONDS);
    expect(clampSeconds(10 ** 9)).toBe(MAX_SECONDS);
    expect(clampSeconds(Number.NaN)).toBe(DEFAULT_TIMER_SETTINGS.durationSec);
    expect(clampSeconds(90.4)).toBe(90);
  });

  it('round-trips through storage', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    };
    const settings = {
      mode: 'count' as const,
      pieces: 3 as const,
      durationSec: 180,
      color: 'blue' as const,
      then: { arasaacId: 123, label: 'обід' },
      showDigits: true,
      sound: false,
    };
    saveTimerSettings(settings, storage);
    expect(data.has(TIMER_STORAGE_KEY)).toBe(true);
    expect(loadTimerSettings(storage)).toEqual(settings);
  });

  it('survives blocked, empty and corrupted storage', () => {
    const blocked = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(loadTimerSettings(blocked)).toEqual(DEFAULT_TIMER_SETTINGS);
    expect(() => saveTimerSettings(DEFAULT_TIMER_SETTINGS, blocked)).not.toThrow();
    expect(loadTimerSettings(null)).toEqual(DEFAULT_TIMER_SETTINGS);
    expect(loadTimerSettings({ getItem: () => '{not json' })).toEqual(DEFAULT_TIMER_SETTINGS);
    expect(loadTimerSettings({ getItem: () => null })).toEqual(DEFAULT_TIMER_SETTINGS);
  });

  it('replaces invalid stored fields with defaults', () => {
    expect(
      parseTimerSettings({
        mode: 'race',
        pieces: 4,
        durationSec: 'lots',
        color: 'pink',
        then: { arasaacId: -1, label: '' },
        showDigits: 'yes',
        sound: 1,
      }),
    ).toEqual(DEFAULT_TIMER_SETTINGS);
    expect(parseTimerSettings({ durationSec: 99999 }).durationSec).toBe(MAX_SECONDS);
    expect(parseTimerSettings('nope')).toEqual(DEFAULT_TIMER_SETTINGS);
  });

  it('builds the ARASAAC 500px URL', () => {
    expect(pictogramUrl(6061)).toBe('https://static.arasaac.org/pictograms/6061/6061_500.png');
  });
});

describe('«Що потім?» options', () => {
  const THEN_OPTIONS = buildThenOptions(VOCABULARY_UK);

  it('offers popular choices before anything is typed, all with pictograms', () => {
    const options = searchThenOptions('  ', []);
    expect(options).toBe(POPULAR_THEN_OPTIONS);
    expect(options.length).toBeGreaterThanOrEqual(12);
    expect(options.every((o) => o.arasaacId > 0)).toBe(true);
    expect(options.map((o) => o.label)).toContain('обід');
  });

  it('shows the popular choices with the pictures of the dictionary', () => {
    for (const { label, arasaacId } of POPULAR_THEN_OPTIONS)
      expect(findPin(label)?.arasaacId, label).toBe(arasaacId);
  });

  it('finds words by prefix first, then by contents, and by alias', () => {
    const results = searchThenOptions('пит', THEN_OPTIONS);
    expect(results.map((o) => o.label)).toContain('пити');
    expect(results.length).toBeLessThanOrEqual(THEN_RESULT_LIMIT);
    const labels = searchThenOptions('ОБІД', THEN_OPTIONS).map((o) => o.label);
    expect(labels[0]).toBe('обід');
    expect(searchThenOptions('zzzzzz', THEN_OPTIONS)).toEqual([]);
  });

  it('keeps the search from logging errors', () => {
    const spy = vi.spyOn(console, 'error');
    searchThenOptions('їсти', THEN_OPTIONS);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
