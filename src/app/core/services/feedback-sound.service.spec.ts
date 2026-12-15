import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AGAIN_CUE,
  DONE_CUE,
  FEEDBACK_SOUND_STORAGE_KEY,
  FeedbackSoundService,
  RIGHT_CUE,
} from './feedback-sound.service';

interface FakeOscillator {
  type: string;
  frequency: { setValueAtTime: ReturnType<typeof vi.fn> };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
}

describe('FeedbackSoundService', () => {
  const original = Object.getOwnPropertyDescriptor(window, 'AudioContext');
  let oscillators: FakeOscillator[];
  let peaks: number[];
  let contexts: number;
  let ctxState: AudioContextState;
  const resume = vi.fn(async (): Promise<void> => undefined);
  const close = vi.fn(async () => undefined);

  beforeEach(() => {
    localStorage.clear();
    oscillators = [];
    peaks = [];
    contexts = 0;
    ctxState = 'running';
    resume.mockReset();
    close.mockClear();
    class MockAudioContext {
      currentTime = 5;
      destination = {};
      resume = resume;
      close = close;
      get state() {
        return ctxState;
      }
      constructor() {
        contexts++;
      }
      createOscillator() {
        const osc: FakeOscillator = {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
          addEventListener: vi.fn(),
        };
        oscillators.push(osc);
        return osc;
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn((value: number) => peaks.push(value)),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
      }
    }
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: MockAudioContext,
    });
  });

  afterEach(() => {
    if (original) Object.defineProperty(window, 'AudioContext', original);
    else delete (window as unknown as Record<string, unknown>)['AudioContext'];
    localStorage.clear();
  });

  const create = () => TestBed.inject(FeedbackSoundService);
  const pitches = () => oscillators.map((o) => o.frequency.setValueAtTime.mock.calls[0][0]);

  it('is on by default and does not open an AudioContext until a cue plays', () => {
    expect(create().enabled()).toBe(true);
    expect(contexts).toBe(0);
  });

  it('uses the default for an unrecognized stored value', () => {
    localStorage.setItem(FEEDBACK_SOUND_STORAGE_KEY, 'damaged');
    expect(create().enabled()).toBe(true);
  });

  it('remembers the choice on this device', () => {
    create().setEnabled(false);
    expect(localStorage.getItem(FEEDBACK_SOUND_STORAGE_KEY)).toBe('off');
    TestBed.resetTestingModule();
    expect(create().enabled()).toBe(false);
    create().toggle();
    expect(localStorage.getItem(FEEDBACK_SOUND_STORAGE_KEY)).toBe('on');
    TestBed.resetTestingModule();
    expect(create().enabled()).toBe(true);
  });

  it('goes back to on after «Видалити всі дані»', () => {
    const service = create();
    service.setEnabled(false);
    localStorage.clear();
    service.reset();
    expect(service.enabled()).toBe(true);
  });

  it('plays nothing at all while switched off', () => {
    const service = create();
    service.setEnabled(false);
    service.right();
    service.again();
    service.done();
    service.sample();
    expect(contexts).toBe(0);
    expect(oscillators).toHaveLength(0);
  });

  it('cuts off scheduled notes when a new cue starts or sound is switched off', () => {
    const service = create();
    service.again();
    service.done();
    expect(oscillators.slice(0, 2).every((osc) => osc.stop.mock.calls.length === 2)).toBe(true);
    service.setEnabled(false);
    expect(oscillators.slice(2).every((osc) => osc.stop.mock.calls.length === 2)).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('right is a two-note rise, C5 then G5', () => {
    create().right();
    expect(pitches()).toEqual([523.25, 783.99]);
    expect(oscillators.every((o) => o.start.mock.calls.length === 1)).toBe(true);
  });

  it('try again is two soft notes on one pitch: no fall, no buzzer', () => {
    create().again();
    const [first, second] = pitches();
    expect(pitches()).toHaveLength(2);
    expect(second).toBeGreaterThanOrEqual(first);
    expect(second / first).toBeLessThan(1.01);
    expect(oscillators.map((o) => o.type)).toEqual(['triangle', 'triangle']);
    expect(Math.max(...AGAIN_CUE.map((n) => n.gain))).toBeLessThan(
      Math.min(...RIGHT_CUE.map((n) => n.gain)),
    );
  });

  it('done is a calm rising arpeggio of four notes', () => {
    create().done();
    const played = pitches();
    expect(played).toHaveLength(4);
    expect([...played].sort((a, b) => a - b)).toEqual(played);
    expect(oscillators.every((o) => o.type === 'sine')).toBe(true);
  });

  it('keeps every note quiet, and every cue short', () => {
    for (const cue of [RIGHT_CUE, AGAIN_CUE, DONE_CUE]) {
      expect(Math.max(...cue.map((n) => n.gain))).toBeLessThanOrEqual(0.12);
      expect(Math.max(...cue.map((n) => n.offsetSec + n.durationSec))).toBeLessThan(1.2);
    }
    for (const cue of [RIGHT_CUE, AGAIN_CUE]) {
      expect(Math.max(...cue.map((n) => n.offsetSec + n.durationSec))).toBeLessThan(0.5);
    }
    const service = create();
    service.right();
    service.again();
    service.done();
    expect(Math.max(...peaks)).toBeLessThanOrEqual(0.12);
  });

  it('reuses one AudioContext and resumes it when the browser suspended it', () => {
    const service = create();
    service.right();
    ctxState = 'suspended';
    service.again();
    expect(contexts).toBe(1);
    expect(resume).toHaveBeenCalled();
  });

  it('resumes on the first tap and only plays the latest cue when audio becomes available', async () => {
    ctxState = 'suspended';
    let resumed!: () => void;
    const pending = new Promise<void>((resolve) => (resumed = resolve));
    resume.mockReturnValue(pending);
    const service = create();
    service.again();
    service.right();
    expect(resume).toHaveBeenCalledTimes(2);
    expect(pitches()).toEqual([]);
    ctxState = 'running';
    resumed();
    await pending;
    expect(pitches()).toEqual([523.25, 783.99]);
  });

  it('does not play a pending cue after stopping and closes the context on destroy', async () => {
    ctxState = 'suspended';
    const pending = Promise.resolve();
    resume.mockReturnValue(pending);
    const service = create();
    service.again();
    service.stop();
    ctxState = 'running';
    await pending;
    expect(pitches()).toEqual([]);
    TestBed.resetTestingModule();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('stays silent, without throwing, when WebAudio is missing', () => {
    delete (window as unknown as Record<string, unknown>)['AudioContext'];
    expect(() => create().right()).not.toThrow();
  });
});
