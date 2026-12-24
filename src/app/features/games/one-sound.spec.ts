import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FeedbackSoundService } from '../../core/services/feedback-sound.service';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { OneSound, RECORDING_LIMIT_MS, WORD_LIMIT_MS, WORD_START_MS } from './one-sound';

describe('OneSound', () => {
  const phase = signal<'idle' | 'starting' | 'sounding'>('idle');
  const speech = { phase, speak: vi.fn(), stop: vi.fn() };
  const cues = {
    right: vi.fn(),
    again: vi.fn(),
    done: vi.fn(),
    sample: vi.fn(),
    prime: vi.fn(),
    stop: vi.fn(),
  };
  let sounds: OneSound;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    phase.set('idle');
    speech.speak.mockImplementation(() => phase.set('starting'));
    speech.stop.mockImplementation(() => phase.set('idle'));
    TestBed.configureTestingModule({
      providers: [
        { provide: UkSpeechService, useValue: speech },
        { provide: FeedbackSoundService, useValue: cues },
      ],
    });
    sounds = TestBed.runInInjectionContext(() => new OneSound());
    TestBed.tick();
  });
  afterEach(() => vi.useRealTimers());

  it('plays a cue at once when nothing is spoken', () => {
    sounds.cue('right');
    expect(cues.right).toHaveBeenCalledOnce();
  });

  it('holds the cue until the word ends, and readies the audio inside the tap', () => {
    sounds.speak('яблуко');
    phase.set('sounding');
    sounds.cue('done');
    expect(cues.prime).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(3000);
    TestBed.tick();
    expect(cues.done).not.toHaveBeenCalled();
    phase.set('idle');
    TestBed.tick();
    expect(cues.done).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(WORD_LIMIT_MS);
    expect(cues.done).toHaveBeenCalledOnce();
  });

  it('does not wait for a word that has no voice', () => {
    sounds.speak('ґудзик');
    sounds.cue('again');
    vi.advanceTimersByTime(WORD_START_MS - 1);
    expect(cues.again).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    // The word is given up, so it cannot start over the cue.
    expect(speech.stop).toHaveBeenCalledOnce();
    TestBed.tick();
    expect(cues.again).toHaveBeenCalledOnce();
  });

  it('does not hang on a device that never reports the end', () => {
    sounds.speak('яблуко');
    phase.set('sounding');
    sounds.cue('right');
    vi.advanceTimersByTime(WORD_LIMIT_MS - 1);
    expect(cues.right).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(speech.stop).toHaveBeenCalledOnce();
    expect(cues.right).toHaveBeenCalledOnce();
  });

  it('waits longer for a recording of the teacher, and not for the word after it', () => {
    sounds.speak({ text: 'Одягаємо синю куртку', recording: new Blob(['x']) });
    phase.set('sounding');
    sounds.cue('right');
    vi.advanceTimersByTime(RECORDING_LIMIT_MS - 1);
    expect(cues.right).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(cues.right).toHaveBeenCalledOnce();
    sounds.speak('яблуко');
    phase.set('sounding');
    sounds.cue('done');
    vi.advanceTimersByTime(WORD_LIMIT_MS);
    expect(cues.done).toHaveBeenCalledOnce();
  });

  it('drops a waiting cue and silences a playing one when a new word starts', () => {
    sounds.speak('яблуко');
    sounds.cue('right');
    cues.stop.mockClear();
    sounds.speak('груша');
    expect(cues.stop).toHaveBeenCalledOnce();
    phase.set('idle');
    TestBed.tick();
    vi.advanceTimersByTime(WORD_LIMIT_MS);
    expect(cues.right).not.toHaveBeenCalled();
  });

  it('ends the spoken task for the feedback, and everything on stop', () => {
    sounds.speak('Покажи, де яблуко');
    sounds.hush();
    sounds.cue('right');
    expect(speech.stop).toHaveBeenCalledOnce();
    expect(cues.right).toHaveBeenCalledOnce();
    sounds.speak('яблуко');
    sounds.cue('done');
    sounds.stop();
    vi.advanceTimersByTime(WORD_LIMIT_MS);
    expect(cues.done).not.toHaveBeenCalled();
  });
});
