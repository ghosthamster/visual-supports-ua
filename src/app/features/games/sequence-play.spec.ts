import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedbackSoundService } from '../../core/services/feedback-sound.service';
import { RecordingRepository } from '../../core/services/recording-repository';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { vocabularyPicture } from '../activities/activity-config';
import { BUILTIN_SEQUENCES } from '../activities/sequences';
import { DEFAULT_CONFIG, type GameConfig, playableSequences, sequenceKeys } from './game-config';
import type { SequenceSource } from './rounds';
import { SequencePlay } from './sequence-play';

const records = new Map(sequenceKeys(DEFAULT_CONFIG).map((key) => [key, vocabularyPicture(key)!]));
const wash = BUILTIN_SEQUENCES.find((sequence) => sequence.id === 'wash-hands')!;
const morning = BUILTIN_SEQUENCES.find((sequence) => sequence.id === 'morning')!;

describe('SequencePlay', () => {
  const speak = vi.fn();
  const stop = vi.fn();
  const phase = signal<'idle' | 'starting' | 'sounding'>('idle');
  const silentWords = signal<string[]>([]);
  const silent = (texts: string[]) => texts.filter((text) => silentWords().includes(text));
  const cues = {
    enabled: signal(true),
    right: vi.fn(),
    again: vi.fn(),
    done: vi.fn(),
    sample: vi.fn(),
    stop: vi.fn(),
    prime: vi.fn(),
    setEnabled: vi.fn(),
  };
  beforeEach(() => {
    speak.mockReset();
    stop.mockReset();
    phase.set('idle');
    silentWords.set([]);
    [cues.right, cues.again, cues.done, cues.sample, cues.setEnabled].forEach((cue) =>
      cue.mockClear(),
    );
    TestBed.configureTestingModule({
      imports: [SequencePlay],
      providers: [{ provide: FeedbackSoundService, useValue: cues }],
    }).overrideComponent(SequencePlay, {
      set: { providers: [{ provide: UkSpeechService, useValue: { speak, stop, phase, silent } }] },
    });
  });

  function start(
    changes: {
      errorless?: boolean;
      speech?: boolean;
      labels?: boolean;
      steps?: number;
      ids?: string[];
      /** The clip of the first step, as on a teacher's own schedule. */
      recordingId?: string;
    } = {},
  ) {
    const { errorless = true, speech = false, labels = true, steps = 0, ids = [wash.id] } = changes;
    const config: GameConfig = {
      ...DEFAULT_CONFIG,
      game: 'sequence',
      speech,
      labels,
      counts: { ...DEFAULT_CONFIG.counts, sequence: steps },
      sequence: { ...DEFAULT_CONFIG.sequence, all: false, ids, errorless },
    };
    const fixture = TestBed.createComponent(SequencePlay);
    fixture.componentRef.setInput('config', config);
    const { recordingId } = changes;
    const sequences = playableSequences(config, records).map((source) => ({
      ...source,
      steps: source.steps.map((step, i) => (i || !recordingId ? step : { ...step, recordingId })),
    }));
    fixture.componentRef.setInput('sequences', sequences);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const list = (selector: string) =>
      Array.from(root.querySelectorAll<HTMLButtonElement>(selector));
    const settle = () => {
      fixture.detectChanges();
      fixture.detectChanges();
    };
    const click = (button: HTMLButtonElement) => {
      button.click();
      settle();
    };
    const sequence = BUILTIN_SEQUENCES.find((item) => item.id === ids[0])!;
    return {
      fixture,
      root,
      click,
      settle,
      sequence,
      slots: () => list('.slot'),
      tray: () => list('.movable'),
      // The card of a given step, whichever place it lies in the tray.
      card: (step: number) =>
        list('.movable').find(
          (card) => card.getAttribute('aria-label') === sequence.steps[step].label,
        )!,
      text: () => root.textContent!.replace(/\s+/g, ' '),
      status: () => root.querySelector('.feedback [role=status]')!.textContent,
      button: (name: string) =>
        list('button').find((button) => button.textContent!.trim() === name),
    };
  }

  it('shows numbered empty places and shuffled cards that are never in the right order', () => {
    const { slots, tray, sequence, text } = start();
    expect(slots()).toHaveLength(sequence.steps.length);
    expect(slots().map((slot) => slot.getAttribute('aria-label'))).toEqual(
      sequence.steps.map((_, i) => 'Місце ' + (i + 1) + ', порожнє'),
    );
    expect(tray().map((card) => card.getAttribute('aria-label'))).not.toEqual(
      sequence.steps.map((step) => step.label),
    );
    expect(
      tray()
        .map((card) => card.getAttribute('aria-label'))
        .sort(),
    ).toEqual(sequence.steps.map((step) => step.label).sort());
    expect(text()).toContain('Мию руки');
  });

  it('can hide the captions and show only the first three steps', () => {
    const hidden = start({ labels: false, steps: 3 });
    expect(hidden.slots()).toHaveLength(3);
    expect(hidden.tray()).toHaveLength(3);
    expect(hidden.root.querySelectorAll('.caption')).toHaveLength(0);
    // The accessible name stays, so screen readers still announce each card.
    expect(hidden.tray().every((card) => card.getAttribute('aria-label'))).toBe(true);
  });

  it('places a card in the right place, reads it aloud and keeps the place filled', () => {
    const { card, slots, click, status, tray } = start({ speech: true });
    click(card(0));
    expect(card(0).getAttribute('aria-pressed')).toBe('true');
    click(slots()[0]);
    expect(slots()[0].getAttribute('aria-label')).toBe('1 ' + wash.steps[0].label);
    expect(slots()[0].getAttribute('aria-disabled')).toBe('true');
    expect(tray().filter((item) => item.classList.contains('gone'))).toEqual([card(0)]);
    expect(status()).toBe(wash.steps[0].label + ' — чудово!');
    // The caption itself is spoken, as the card is chosen and as it is placed: every built-in
    // caption has its own voice file.
    expect(speak.mock.calls).toEqual([['відкрити кран'], ['відкрити кран']]);
  });

  it('speaks a plain string when the caption is the dictionary word, and nothing when speech is off', () => {
    const spoken = start({ speech: true, ids: [morning.id] });
    spoken.click(spoken.card(0));
    spoken.click(spoken.slots()[0]);
    expect(speak.mock.calls).toEqual([['прокинутися'], ['прокинутися']]);
    speak.mockReset();
    const quiet = start();
    quiet.click(quiet.card(0));
    quiet.click(quiet.slots()[0]);
    expect(speak).not.toHaveBeenCalled();
  });

  it('reads a card aloud when it is chosen, not when it is put back, and not with speech off', () => {
    const loud = start({ speech: true });
    loud.click(loud.card(1));
    expect(speak).toHaveBeenCalledExactlyOnceWith('намилити руки');
    loud.click(loud.card(1));
    expect(speak).toHaveBeenCalledOnce();
    speak.mockReset();
    const quiet = start();
    quiet.click(quiet.card(1));
    expect(speak).not.toHaveBeenCalled();
  });

  it('names the captions without sound only when speech is on', () => {
    expect(start({ speech: true }).text()).not.toContain('Без звуку');
    const { fixture } = start();
    const [first] = fixture.componentInstance['round']().steps;
    silentWords.set([first.label]);
    expect(start().text()).not.toContain('Без звуку');
    expect(start({ speech: true }).text()).toContain('Без звуку: «' + first.label + '»');
  });

  it('plays the recording of a step, says the others, and calls no recorded step silent', async () => {
    const blob = new Blob(['voice']);
    vi.spyOn(TestBed.inject(RecordingRepository), 'blobs').mockResolvedValue(
      new Map([['clip', blob]]),
    );
    silentWords.set([wash.steps[0].label]);
    const { fixture, card, click, settle, text } = start({ speech: true, recordingId: 'clip' });
    await fixture.whenStable();
    settle();
    click(card(0));
    const request = speak.mock.lastCall![0];
    expect(request.text).toBe('відкрити кран');
    expect(await request.recording).toBe(blob);
    expect(text()).not.toContain('Без звуку');
    click(card(1));
    expect(speak).toHaveBeenLastCalledWith('намилити руки');
  });

  it('returns a card from a wrong place with a neutral wiggle and a polite announcement', () => {
    const { card, slots, click, status, text, fixture } = start({ speech: true });
    click(card(0));
    click(slots()[2]);
    expect(slots()[2].getAttribute('aria-label')).toBe('Місце 3, порожнє');
    expect(slots()[2].classList).toContain('retry');
    expect(card(0).classList).toContain('retry');
    expect(card(0).getAttribute('aria-pressed')).toBe('false');
    expect(card(0).classList).not.toContain('gone');
    expect(status()).toBe('Спроба 1. відкрити кран: спробуй інше місце');
    expect(text()).toContain('Спробуй ще раз');
    // Only the choosing of the card was read; a miss says nothing.
    expect(speak).toHaveBeenCalledExactlyOnceWith('відкрити кран');
    // The wiggle ends, and a second miss is counted as the next try.
    slots()[2].dispatchEvent(new Event('animationend'));
    fixture.detectChanges();
    expect(slots()[2].classList).not.toContain('retry');
    click(card(1));
    click(slots()[3]);
    expect(status()).toBe('Спроба 2. намилити руки: спробуй інше місце');
    click(card(1));
    click(slots()[1]);
    expect(slots()[1].getAttribute('aria-label')).toBe('2 намилити руки');
  });

  describe('feedback marks and sounds', () => {
    it('keeps the wrong try marked on the card and the place after the wiggle, until the next pick', () => {
      const { card, slots, click, fixture, root } = start();
      click(card(0));
      click(slots()[2]);
      expect(cues.again).toHaveBeenCalledTimes(1);
      for (const element of [slots()[2], card(0)]) {
        expect(element.classList).toContain('missed');
        expect(element.querySelector('.badge--try')?.textContent).toBe('↻');
      }
      slots()[2].dispatchEvent(new Event('animationend'));
      fixture.detectChanges();
      expect(slots()[2].classList).not.toContain('retry');
      expect(slots()[2].classList).toContain('missed');
      expect(card(0).classList).toContain('missed');
      expect(root.textContent).toContain('Спробуй ще раз');
      // The names do not change, so a screen reader still hears the card and the place as before.
      expect(card(0).getAttribute('aria-label')).toBe(wash.steps[0].label);
      click(card(1));
      expect(root.querySelector('.missed')).toBeNull();
    });

    it('marks a right place with a ✓ and stars, then plays the right cue; the last one plays the finish cue', () => {
      const { card, slots, click, root, sequence } = start();
      click(card(0));
      click(slots()[0]);
      expect(cues.right).toHaveBeenCalledTimes(1);
      expect(slots()[0].classList).toContain('right');
      expect(slots()[0].querySelector('.badge--right')?.textContent).toBe('✓');
      expect(slots()[0].querySelector('app-feedback-burst')).toBeTruthy();
      click(card(1));
      expect(root.querySelector('.badge--right')).toBeNull();
      click(slots()[1]);
      expect(slots()[0].querySelector('.badge')).toBeNull();
      for (let i = 2; i < sequence.steps.length; i++) {
        click(card(i));
        click(slots()[i]);
      }
      expect(cues.again).not.toHaveBeenCalled();
      expect(cues.right).toHaveBeenCalledTimes(sequence.steps.length - 1);
      expect(cues.done).toHaveBeenCalledTimes(1);
      expect(root.querySelector('.feedback app-feedback-burst')).toBeTruthy();
    });

    it('without errorless help, «Перевірити» marks the right places ✓ and plays the try cue', () => {
      const { card, slots, click, button, sequence } = start({ errorless: false });
      // Put the first two cards in each other's places, the rest where they belong.
      const order = sequence.steps.map((_, i) => (i === 0 ? 1 : i === 1 ? 0 : i));
      order.forEach((step, slot) => {
        click(card(step));
        click(slots()[slot]);
      });
      expect(cues.again).not.toHaveBeenCalled();
      click(button('Перевірити')!);
      expect(cues.again).toHaveBeenCalledTimes(1);
      expect(slots()[0].classList).toContain('look');
      expect(slots()[2].classList).toContain('right');
      expect(slots()[2].querySelector('.badge--right')).toBeTruthy();
      expect(slots()[2].getAttribute('aria-label')).toMatch(/, правильно$/);
      // Taking a card back for another try ends the marks.
      click(slots()[0]);
      expect(slots()[2].classList).not.toContain('right');
    });

    it('switches the sounds from the corner button', () => {
      const { root } = start();
      const toggle = root.querySelector<HTMLButtonElement>('.corner-btn--sound')!;
      expect(toggle.getAttribute('aria-pressed')).toBe('true');
      toggle.click();
      expect(cues.setEnabled).toHaveBeenCalledWith(false);
    });
  });

  it('does nothing when a place is tapped before a card is chosen', () => {
    const { slots, click, status } = start();
    click(slots()[0]);
    expect(slots()[0].getAttribute('aria-label')).toBe('Місце 1, порожнє');
    expect(status()).toBe('Спочатку обери картку');
  });

  it('lets a chosen card be put back by tapping it again', () => {
    const { card, click, status } = start();
    click(card(1));
    click(card(1));
    expect(card(1).getAttribute('aria-pressed')).toBe('false');
    expect(status()).toBe('Вибір скасовано');
  });

  it('celebrates the finished sequence and offers «Ще раз» only when one sequence is chosen', () => {
    const { card, slots, click, text, button, sequence } = start();
    sequence.steps.forEach((_, i) => {
      expect(text()).not.toContain('Готово!');
      click(card(i));
      click(slots()[i]);
    });
    expect(text()).toContain('Готово!');
    expect(slots().every((slot) => slot.classList.contains('celebrate'))).toBe(true);
    expect(button('Ще раз')).toBeDefined();
    expect(button('Наступна')).toBeUndefined();
    // Nothing more can be moved.
    click(slots()[0]);
    expect(slots()[0].getAttribute('aria-label')).toBe('1 ' + sequence.steps[0].label);
  });

  it('«Ще раз» deals the same sequence in a different order', () => {
    const { card, slots, tray, click, button, sequence } = start();
    sequence.steps.forEach((_, i) => {
      click(card(i));
      click(slots()[i]);
    });
    const before = tray().map((item) => item.getAttribute('aria-label'));
    click(button('Ще раз')!);
    const after = tray().map((item) => item.getAttribute('aria-label'));
    expect(after).not.toEqual(before);
    expect(after).not.toEqual(sequence.steps.map((step) => step.label));
    expect(slots().every((slot) => slot.getAttribute('aria-label')!.endsWith('порожнє'))).toBe(
      true,
    );
    expect(button('Ще раз')).toBeUndefined();
  });

  it('«Наступна» moves on to the next chosen sequence and wraps round', () => {
    const { fixture, root, click, button, text, settle } = start({ ids: [wash.id, morning.id] });
    const finish = () => {
      const slots = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.slot'));
      const cards = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.movable'));
      for (let i = 0; i < slots().length; i++) {
        const label = fixture.componentInstance['round']().steps[i].label;
        click(cards().find((card) => card.getAttribute('aria-label') === label)!);
        click(slots()[i]);
      }
    };
    expect(text()).toContain('Мию руки');
    finish();
    expect(button('Ще раз')).toBeDefined();
    click(button('Наступна')!);
    expect(text()).toContain('Ранок');
    expect(root.querySelectorAll('.slot')).toHaveLength(morning.steps.length);
    finish();
    click(button('Наступна')!);
    settle();
    expect(text()).toContain('Мию руки');
  });

  it('moves focus along with a keyboard-only flow', () => {
    const { fixture, card, slots, click, settle, button, sequence } = start();
    const focused = () => fixture.nativeElement.ownerDocument.activeElement;
    // click() without a pointer has detail 0, like Enter or Space.
    card(0).focus();
    click(card(0));
    expect(focused()).toBe(slots()[0]);
    click(slots()[0]);
    // Then on to the first card still in the tray.
    const next = fixture.componentInstance['trayButtons']()
      .map((ref) => ref.nativeElement)
      .find((item) => !item.classList.contains('gone'))!;
    expect(focused()).toBe(next);
    // The next card goes to the first empty place, not to the right one: no hint is given away.
    click(card(1));
    expect(focused()).toBe(slots()[1]);
    click(slots()[1]);
    click(card(2));
    click(slots()[2]);
    click(card(3));
    click(slots()[3]);
    settle();
    expect(sequence.steps).toHaveLength(4);
    // Not «Ще раз»: one more press must not start anew.
    expect(button('Ще раз')).toBeDefined();
    expect(focused().className).toBe('feedback');
  });

  describe('without errorless help', () => {
    it('accepts any place, then checks only when asked', () => {
      const { card, slots, click, button, text, status, sequence } = start({ errorless: false });
      // Reverse order: every place is wrong.
      sequence.steps.forEach((_, i) => {
        expect(button('Перевірити')).toBeUndefined();
        click(card(i));
        click(slots()[sequence.steps.length - 1 - i]);
        expect(text()).not.toContain('Спробуй ще раз');
      });
      expect(slots().some((slot) => slot.classList.contains('retry'))).toBe(false);
      expect(slots()[0].getAttribute('aria-label')).toBe('1 ' + sequence.steps[3].label);
      expect(status()).toContain('Натисни «Перевірити»');
      expect(button('Перевірити')).toBeDefined();
      click(button('Перевірити')!);
      expect(slots().filter((slot) => slot.classList.contains('look'))).toHaveLength(4);
      expect(text()).toContain('Подивись ще раз');
      expect(status()).toBe('Подивись ще раз: місця 1, 2, 3, 4');
      expect(text()).not.toContain('Готово!');
    });

    it('marks only the places that are wrong, and clears the marks on the next move', () => {
      const { card, slots, click, button, status, sequence } = start({ errorless: false });
      // Swap the last two steps.
      const order = [0, 1, 3, 2];
      order.forEach((step, slot) => {
        click(card(step));
        click(slots()[slot]);
      });
      click(button('Перевірити')!);
      expect(slots().map((slot) => slot.classList.contains('look'))).toEqual([
        false,
        false,
        true,
        true,
      ]);
      expect(slots()[2].getAttribute('aria-label')).toBe(
        '3 ' + sequence.steps[3].label + ', подивись ще раз',
      );
      expect(status()).toBe('Подивись ще раз: місця 3, 4');
      // Take a card back and move it: the highlights go away and the board is checked again.
      click(slots()[2]);
      expect(slots().some((slot) => slot.classList.contains('look'))).toBe(false);
      expect(button('Перевірити')).toBeUndefined();
      click(slots()[3]);
      click(card(2));
      click(slots()[2]);
      click(card(3));
      click(slots()[3]);
      click(button('Перевірити')!);
      expect(slots().some((slot) => slot.classList.contains('look'))).toBe(false);
      expect(button('Ще раз')).toBeDefined();
      expect(status()).toBe('Готово!');
    });

    it('swaps a card that lands on a taken place back to the tray', () => {
      const { card, slots, tray, click } = start({ errorless: false });
      click(card(0));
      click(slots()[0]);
      click(card(1));
      click(slots()[0]);
      expect(slots()[0].getAttribute('aria-label')).toBe('1 ' + wash.steps[1].label);
      expect(tray().filter((item) => item.classList.contains('gone'))).toEqual([card(1)]);
    });

    it('reads a card aloud as it is placed, without saying whether it is right', () => {
      const { card, slots, click } = start({ errorless: false, speech: true });
      click(card(0));
      click(slots()[3]);
      expect(speak.mock.calls).toEqual([['відкрити кран'], ['відкрити кран']]);
    });
  });

  describe('when the list of sequences grows during play', () => {
    const grow = (fixture: ReturnType<typeof start>['fixture'], list: SequenceSource[]) => {
      fixture.componentRef.setInput('sequences', list);
      fixture.detectChanges();
    };
    const toRound = (fixture: ReturnType<typeof start>['fixture']) =>
      fixture.componentInstance['round']().id;

    it('«Ще раз» replays the same sequence, not the one that now lies at its old position', () => {
      const { fixture, text } = start({ ids: [wash.id] });
      const [playable] = fixture.componentInstance.sequences();
      const added = { ...playable, id: 'extra', title: 'Ще одна' };
      grow(fixture, [added, playable]);
      expect(text()).toContain('Мию руки');
      fixture.componentInstance['restart']();
      fixture.detectChanges();
      expect(toRound(fixture)).toBe(wash.id);
      expect(text()).toContain('Мию руки');
      expect(text()).not.toContain('Ще одна');
    });

    it('«Наступна» moves past the sequence being played', () => {
      const { fixture, root, click, button, text, settle } = start({ ids: [wash.id, morning.id] });
      const [first, second] = fixture.componentInstance.sequences();
      grow(fixture, [{ ...second, id: 'extra', title: 'Ще одна' }, first, second]);
      expect(toRound(fixture)).toBe(first.id);
      const slots = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.slot'));
      const cards = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.movable'));
      first.steps.forEach((step, i) => {
        click(cards().find((card) => card.getAttribute('aria-label') === step.label)!);
        click(slots()[i]);
      });
      click(button('Наступна')!);
      settle();
      // Counting by position would have gone back to the first place in the list.
      expect(toRound(fixture)).toBe(second.id);
      expect(text()).toContain('Ранок');
    });

    it('stops the voice when the game is dealt again', () => {
      const { fixture, click, button, card, slots, sequence } = start({ speech: true });
      sequence.steps.forEach((_, i) => {
        click(card(i));
        click(slots()[i]);
      });
      stop.mockClear();
      click(button('Ще раз')!);
      expect(stop).toHaveBeenCalledOnce();
      expect(fixture.componentInstance['finished']()).toBe(false);
    });
  });

  describe('dragging a card', () => {
    const original = document.elementsFromPoint;
    afterEach(() => {
      document.elementsFromPoint = original;
    });

    function drag() {
      const game = start();
      const { fixture, slots, card } = game;
      const hit = vi.fn();
      document.elementsFromPoint = hit;
      const pointer = (target: HTMLElement, type: string, clientX = 0) =>
        target.dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, clientX }));
      const tap = (target: HTMLElement) =>
        target.dispatchEvent(new MouseEvent('click', { detail: 1 }));
      const prepare = (step: number) => {
        const element = card(step);
        element.setPointerCapture = vi.fn();
        return element;
      };
      // Drops a card on the given place, as a finger would, and lifts.
      const drop = (element: HTMLElement, slot: number) => {
        hit.mockReturnValue([slots()[slot]]);
        pointer(element, 'pointerdown');
        pointer(element, 'pointermove', 20);
        pointer(element, 'pointerup', 20);
        fixture.detectChanges();
      };
      return { ...game, hit, pointer, tap, prepare, drop };
    }

    it('places a dropped card, and ignores the Safari click that follows only for that card', () => {
      const { fixture, slots, card, pointer, tap, prepare, drop } = drag();
      const wrong = prepare(1);
      const other = prepare(2);
      // Dropped on the wrong place, the card goes back to the tray.
      drop(wrong, 0);
      expect(slots()[0].getAttribute('aria-label')).toBe('Місце 1, порожнє');
      pointer(wrong, 'lostpointercapture');
      tap(wrong);
      fixture.detectChanges();
      expect(wrong.getAttribute('aria-pressed')).toBe('false');
      // The ignoring was for that one card: another tap is a tap.
      tap(other);
      fixture.detectChanges();
      expect(other.getAttribute('aria-pressed')).toBe('true');
      // A new press on the first card is a real tap again.
      pointer(wrong, 'pointerdown');
      pointer(wrong, 'pointerup');
      tap(wrong);
      fixture.detectChanges();
      expect(wrong.getAttribute('aria-pressed')).toBe('true');
      expect(card(1)).toBe(wrong);
    });

    it('fills the right place with a dropped card', () => {
      const { fixture, slots, prepare, drop, tray } = drag();
      const right = prepare(0);
      drop(right, 0);
      expect(slots()[0].getAttribute('aria-label')).toBe('1 ' + wash.steps[0].label);
      expect(tray().filter((item) => item.classList.contains('gone'))).toEqual([right]);
      expect(fixture.componentInstance['selected']()).toBeNull();
    });

    it('does not let a keyboard click be swallowed by an earlier drop', () => {
      const { fixture, click, prepare, drop } = drag();
      const wrong = prepare(1);
      drop(wrong, 0);
      // A click with detail zero is from the keyboard or a screen reader.
      click(wrong);
      expect(wrong.getAttribute('aria-pressed')).toBe('true');
      expect(fixture.componentInstance['selected']()).toBe(1);
    });

    it('goes on when the browser refuses pointer capture', () => {
      const { slots, prepare, drop, fixture } = drag();
      const right = prepare(0);
      right.setPointerCapture = vi.fn(() => {
        throw new DOMException('The pointer is gone', 'NotFoundError');
      });
      drop(right, 0);
      expect(slots()[0].getAttribute('aria-label')).toBe('1 ' + wash.steps[0].label);
      expect(fixture.componentInstance['dragging']()).toBeNull();
    });

    it('accepts clicks after a drag is cancelled, loses capture, or the game restarts mid-drag', () => {
      const { fixture, pointer, tap, prepare } = drag();
      const card = prepare(1);
      for (const end of ['pointercancel', 'lostpointercapture', 'restart']) {
        pointer(card, 'pointerdown');
        pointer(card, 'pointermove', 20);
        fixture.detectChanges();
        expect(card.style.transform).not.toBe('');
        if (end === 'restart') fixture.componentInstance['restart']();
        else pointer(card, end);
        fixture.detectChanges();
        expect(card.style.transform).toBe('');
        expect(fixture.componentInstance['dragging']()).toBeNull();
        // A moved card stays chosen after a cancel, but a restart clears the choice.
        const chosen = end !== 'restart';
        expect(card.getAttribute('aria-pressed')).toBe(String(chosen));
        // The next click is a tap that counts, not one swallowed after the drag.
        tap(card);
        fixture.detectChanges();
        expect(card.getAttribute('aria-pressed')).toBe(String(!chosen));
        if (!chosen) tap(card);
        fixture.detectChanges();
      }
    });
  });

  it('accepts free steps in any order, step by step and with «Перевірити»', () => {
    const order = [0, 3, 1, 2, 4];
    for (const errorless of [true, false]) {
      cues.again.mockClear();
      const { card, slots, click, text, button } = start({ errorless, ids: ['pack-backpack'] });
      order.forEach((step, slot) => {
        click(card(step));
        click(slots()[slot]);
      });
      if (!errorless) click(button('Перевірити')!);
      expect(text()).toContain('Готово!');
      expect(cues.again).not.toHaveBeenCalled();
      expect(slots()[1].getAttribute('aria-label')).toContain('покласти пенал');
    }
  });

  it('still returns a free step from a place outside its group', () => {
    const { card, slots, click, text } = start({ ids: ['pack-backpack'] });
    click(card(1));
    click(slots()[4]);
    expect(slots()[4].getAttribute('aria-label')).toBe('Місце 5, порожнє');
    expect(text()).toContain('Спробуй ще раз');
  });
});
