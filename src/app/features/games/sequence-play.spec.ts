import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { vocabularyPicture } from '../activities/activity-config';
import { BUILTIN_SEQUENCES } from '../activities/sequences';
import { DEFAULT_CONFIG, type GameConfig, playableSequences, sequenceKeys } from './game-config';
import { SequencePlay } from './sequence-play';

const records = new Map(sequenceKeys(DEFAULT_CONFIG).map((key) => [key, vocabularyPicture(key)!]));
const wash = BUILTIN_SEQUENCES.find((sequence) => sequence.id === 'wash-hands')!;
const morning = BUILTIN_SEQUENCES.find((sequence) => sequence.id === 'morning')!;

describe('SequencePlay', () => {
  const speak = vi.fn();
  const unavailable = signal(false);
  beforeEach(() => {
    speak.mockReset();
    unavailable.set(false);
    TestBed.configureTestingModule({ imports: [SequencePlay] }).overrideComponent(SequencePlay, {
      set: { providers: [{ provide: UkSpeechService, useValue: { speak, unavailable } }] },
    });
  });

  function start(
    changes: {
      errorless?: boolean;
      speech?: boolean;
      labels?: boolean;
      steps?: number;
      ids?: string[];
    } = {},
  ) {
    const { errorless = true, speech = false, labels = true, steps = 0, ids = [wash.id] } = changes;
    const config: GameConfig = {
      ...DEFAULT_CONFIG,
      game: 'sequence',
      speech,
      labels,
      counts: { ...DEFAULT_CONFIG.counts, sequence: steps },
      sequence: { all: false, ids, errorless },
    };
    const fixture = TestBed.createComponent(SequencePlay);
    fixture.componentRef.setInput('config', config);
    fixture.componentRef.setInput('sequences', playableSequences(config, records));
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
    // The caption differs from the dictionary word: the word is passed for its voice file.
    expect(speak).toHaveBeenCalledExactlyOnceWith({
      text: 'відкрити кран',
      segments: ['відкривати кран'],
    });
  });

  it('speaks a plain string when the caption is the dictionary word, and nothing when speech is off', () => {
    const spoken = start({ speech: true, ids: [morning.id] });
    spoken.click(spoken.card(0));
    spoken.click(spoken.slots()[0]);
    expect(speak).toHaveBeenCalledExactlyOnceWith('прокинутися');
    speak.mockReset();
    const quiet = start();
    quiet.click(quiet.card(0));
    quiet.click(quiet.slots()[0]);
    expect(speak).not.toHaveBeenCalled();
  });

  it('shows «без звуку» only when speech is on and the voice is unavailable', () => {
    unavailable.set(true);
    expect(start().text()).not.toContain('без звуку');
    expect(start({ speech: true }).text()).toContain('без звуку');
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
    expect(speak).not.toHaveBeenCalled();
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
    expect(status()).toBe('Картку знято');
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
    expect(focused()).toBe(button('Ще раз'));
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
      expect(status()).toBe('готово!');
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
      expect(speak).toHaveBeenCalledExactlyOnceWith({
        text: 'відкрити кран',
        segments: ['відкривати кран'],
      });
    });
  });
});
