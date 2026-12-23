import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShowSoundService } from './show-sound.service';

interface FakeOscillator {
  type: string;
  frequency: { setValueAtTime: ReturnType<typeof vi.fn> };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  emitEnded: () => void;
}

interface FakeGain {
  gain: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface FakeAudioContext {
  currentTime: number;
  state: AudioContextState;
  destination: object;
  oscillators: FakeOscillator[];
  gains: FakeGain[];
  createOscillator: ReturnType<typeof vi.fn>;
  createGain: ReturnType<typeof vi.fn>;
  resume: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

function makeFakeContext(): FakeAudioContext {
  const oscillators: FakeOscillator[] = [];
  const gains: FakeGain[] = [];
  const ctx: FakeAudioContext = {
    currentTime: 10,
    state: 'running',
    destination: {},
    oscillators,
    gains,
    createOscillator: vi.fn(() => {
      const listeners = new Map<string, () => void>();
      const osc: FakeOscillator = {
        type: 'sine',
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        addEventListener: vi.fn((type: string, cb: () => void) => {
          listeners.set(type, cb);
        }),
        emitEnded: () => listeners.get('ended')?.(),
      };
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => {
      const gain: FakeGain = {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(gain);
      return gain;
    }),
    resume: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
  };
  return ctx;
}

describe('ShowSoundService', () => {
  const originalAudioContext = Object.getOwnPropertyDescriptor(window, 'AudioContext');
  let contexts: FakeAudioContext[];
  let service: ShowSoundService;

  beforeEach(() => {
    contexts = [];
    class MockAudioContext {
      constructor() {
        const ctx = makeFakeContext();
        contexts.push(ctx);
        return ctx as unknown as MockAudioContext;
      }
    }
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: MockAudioContext,
    });
    service = new ShowSoundService();
  });

  afterEach(() => {
    service.ngOnDestroy();
    if (originalAudioContext) {
      Object.defineProperty(window, 'AudioContext', originalAudioContext);
    } else {
      delete (window as unknown as Record<string, unknown>)['AudioContext'];
    }
    vi.restoreAllMocks();
  });

  it('starts muted and does not create an AudioContext or play chimes in kid show mode while off', () => {
    expect(service.enabled()).toBe(false);
    service.playStepChime();
    service.playCelebrationChime();
    service.playTimerChime();
    expect(contexts).toHaveLength(0);
  });

  it.each(['suspended', 'interrupted'])('resumes audio that is %s', (state) => {
    service.toggle();
    service.playStepChime();
    const [ctx] = contexts;
    expect(ctx.resume).not.toHaveBeenCalled();
    // Safari says `interrupted` after a call or Siri.
    ctx.state = state as AudioContextState;
    service.playStepChime();
    expect(ctx.resume).toHaveBeenCalledOnce();
  });

  it('plays overlapping step and celebration chimes in kid show mode without cancelling earlier taps', () => {
    service.toggle();
    expect(service.enabled()).toBe(true);

    service.playStepChime();
    service.playCelebrationChime();

    expect(contexts).toHaveLength(1);
    const ctx = contexts[0];
    expect(ctx.oscillators).toHaveLength(5);
    // Neither chime should cancel the previous one: each osc only has its scheduled stop(end + 0.02).
    for (const osc of ctx.oscillators) {
      expect(osc.stop).toHaveBeenCalledTimes(1);
      expect(osc.disconnect).not.toHaveBeenCalled();
    }

    // Once a note finishes naturally, its nodes disconnect cleanly.
    ctx.oscillators[0].emitEnded();
    expect(ctx.oscillators[0].disconnect).toHaveBeenCalledTimes(1);
    expect(ctx.gains[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it('stops and disconnects all scheduled timer arpeggio nodes (including the +3s repeat) on mute', () => {
    service.setEnabled(true);
    service.playTimerChime();

    const ctx = contexts[0];
    expect(ctx.oscillators).toHaveLength(8);
    expect(ctx.gains).toHaveLength(8);
    // Second arpeggio is scheduled 3s after ctx.currentTime (10s -> 13s).
    expect(ctx.oscillators[4].start).toHaveBeenCalledWith(13);

    // Muting stops and disconnects every scheduled oscillator and gain node immediately.
    service.toggle();
    expect(service.enabled()).toBe(false);
    for (let i = 0; i < 8; i++) {
      expect(ctx.oscillators[i].stop).toHaveBeenCalledTimes(2);
      expect(ctx.oscillators[i].stop).toHaveBeenLastCalledWith();
      expect(ctx.oscillators[i].disconnect).toHaveBeenCalledTimes(1);
      expect(ctx.gains[i].disconnect).toHaveBeenCalledTimes(1);
    }
  });

  it('stops and disconnects scheduled nodes on stopAll() (extension / restart) without closing the context', () => {
    service.setEnabled(true);
    service.playTimerChime();
    const ctx = contexts[0];

    service.stopAll();
    for (let i = 0; i < 8; i++) {
      expect(ctx.oscillators[i].stop).toHaveBeenLastCalledWith();
      expect(ctx.oscillators[i].disconnect).toHaveBeenCalledTimes(1);
      expect(ctx.gains[i].disconnect).toHaveBeenCalledTimes(1);
    }
    expect(ctx.close).not.toHaveBeenCalled();

    // Playing again still reuses the unlocked context.
    service.playTimerChime();
    expect(contexts).toHaveLength(1);
    expect(ctx.oscillators).toHaveLength(16);
  });

  it('stops scheduled nodes and closes the AudioContext on close(), then creates a fresh one on next unlock()', () => {
    service.setEnabled(true);
    service.unlock();
    service.playTimerChime();
    const firstCtx = contexts[0];

    service.close();
    expect(firstCtx.close).toHaveBeenCalledTimes(1);
    for (const osc of firstCtx.oscillators) {
      expect(osc.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const gain of firstCtx.gains) {
      expect(gain.disconnect).toHaveBeenCalledTimes(1);
    }

    // Starting a new run creates a fresh AudioContext.
    service.unlock();
    expect(contexts).toHaveLength(2);
  });
});
