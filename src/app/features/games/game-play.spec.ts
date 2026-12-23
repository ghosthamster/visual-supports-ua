import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedbackSoundService } from '../../core/services/feedback-sound.service';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { vocabularyPicture } from '../activities/activity-config';
import { DEFAULT_CONFIG, type Game } from './game-config';
import { GamePlay } from './game-play';
import { SHOW_WHERE } from './show-prompt';

const pools = [
  { name: 'Їжа', pictures: ['яблуко', 'банан'] },
  { name: 'Іграшки', pictures: ['кубики', 'пазл'] },
].map(({ name, pictures }) => ({
  name,
  pictures: pictures.map((label) => vocabularyPicture('word:' + label)!),
}));

describe('GamePlay', () => {
  const speak = vi.fn();
  const stop = vi.fn();
  const phase = signal<'idle' | 'starting' | 'sounding'>('idle');
  const silentWords = signal<string[]>([]);
  const silent = (texts: string[]) => texts.filter((text) => silentWords().includes(text));
  const enabled = signal(true);
  const cues = {
    enabled,
    right: vi.fn(),
    again: vi.fn(),
    done: vi.fn(),
    sample: vi.fn(),
    stop: vi.fn(),
    prime: vi.fn(),
    setEnabled: vi.fn((value: boolean) => enabled.set(value)),
  };
  beforeEach(() => {
    speak.mockReset();
    stop.mockReset();
    phase.set('idle');
    silentWords.set([]);
    enabled.set(true);
    [cues.right, cues.again, cues.done, cues.sample, cues.setEnabled].forEach((cue) =>
      cue.mockClear(),
    );
    TestBed.configureTestingModule({
      imports: [GamePlay],
      providers: [{ provide: FeedbackSoundService, useValue: cues }],
    }).overrideComponent(GamePlay, {
      set: { providers: [{ provide: UkSpeechService, useValue: { speak, stop, phase, silent } }] },
    });
  });

  function start(game: Game, speech = false, initialPools = pools) {
    const fixture = TestBed.createComponent(GamePlay);
    fixture.componentRef.setInput('config', {
      ...DEFAULT_CONFIG,
      game,
      speech,
      counts: { ...DEFAULT_CONFIG.counts, pairs: 2, show: 2 },
    });
    fixture.componentRef.setInput('pools', initialPools);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const buttons = (selector: string) =>
      Array.from(root.querySelectorAll<HTMLButtonElement>(selector));
    const click = (button: HTMLButtonElement) => {
      button.click();
      fixture.detectChanges();
    };
    return { fixture, root, buttons, click, cards: buttons('.card') };
  }

  it('keeps memory labels hidden until flipped and leaves each matched pair face up', () => {
    const { buttons, click, cards } = start('pairs', true);
    expect(buttons('.back')).toHaveLength(4);
    expect(cards[0].getAttribute('aria-label')).toBe('Картка 1');
    for (let i = 1; i < 4; i++) {
      click(cards[0]);
      expect(speak).toHaveBeenLastCalledWith(cards[0].getAttribute('aria-label'));
      click(cards[i]);
      if (buttons('.found').length) break;
      expect(buttons('.retry')).toHaveLength(1);
    }
    expect(buttons('.found')).toHaveLength(2);
    buttons('.back').forEach(click);
    expect(buttons('.found')).toHaveLength(4);
  });

  it('allows retries and highlights only the outsider', () => {
    const { click, cards, root, buttons } = start('odd');
    const odd = cards.find((button) => /кубики|пазл/.test(button.textContent!))!;
    click(cards.find((button) => button !== odd)!);
    expect(root.textContent).toContain('Спробуй ще раз');
    click(odd);
    expect(buttons('.found')).toEqual([odd]);
    expect(speak).not.toHaveBeenCalled();
  });

  it('can replay with a larger sorting deal after starting at the minimum', () => {
    const small = pools.map((pool) => ({ ...pool, pictures: pool.pictures.slice(0, 1) }));
    const { fixture } = start('sort', false, small);
    const game = fixture.componentInstance;
    const first = game['round']();
    expect(first.cards).toHaveLength(2);
    fixture.componentRef.setInput('pools', pools);
    fixture.detectChanges();
    expect(game['round']()).toBe(first);
    game['restart']();
    expect(game['round']().cards).toHaveLength(4);
  });

  it('keeps the selected card after a wrong bin and allows a second tap', () => {
    const { click, buttons, root } = start('sort');
    const [card] = buttons('.movable');
    const bins = buttons('.bin');
    const index = /яблуко|банан/.test(card.textContent!) ? 0 : 1;
    const word = card.textContent;
    click(bins[index]);
    expect(card.textContent).toBe(word);
    click(card);
    click(bins[1 - index]);
    expect(root.textContent).toContain('Спробуй ще раз');
    expect(card.getAttribute('aria-pressed')).toBe('true');
    click(bins[index]);
    expect(card.textContent).not.toBe(word);
    expect(card.getAttribute('aria-pressed')).toBe('false');
  });

  it('speaks the visible prompt initially and on repeat, independently of tap speech', () => {
    const { root, cards, click, buttons } = start('show');
    const prompt = root.querySelector('h1')!.textContent!;
    expect(prompt).toMatch(/^Покажи, де (яблуко|банан)$/);
    const word = prompt.replace('Покажи, де ', '');
    // The prompt and the word are separate dictionary voice files; the device reads the full text.
    const request = { text: prompt, segments: ['Покажи, де', word] };
    expect(speak).toHaveBeenCalledWith(request);
    click(buttons('header button')[0]);
    expect(speak).toHaveBeenNthCalledWith(2, request);
    click(cards.find((card) => prompt.includes(card.textContent!.trim()))!);
    expect(speak).toHaveBeenCalledTimes(2);
    expect(root.textContent).toContain('Готово!');
  });

  it('plays the cue only after the spoken word, and cuts a prompt short for an answer', () => {
    const { click, cards, fixture } = start('odd', true);
    speak.mockImplementation(() => phase.set('sounding'));
    click(cards.find((button) => /кубики|пазл/.test(button.textContent!))!);
    expect(speak).toHaveBeenCalledOnce();
    expect(cues.done).not.toHaveBeenCalled();
    phase.set('idle');
    fixture.detectChanges();
    expect(cues.done).toHaveBeenCalledOnce();

    stop.mockImplementation(() => phase.set('idle'));
    const show = start('show');
    expect(phase()).toBe('sounding');
    cues.done.mockClear();
    show.click(show.cards[show.fixture.componentInstance['round']().answer!]);
    expect(stop).toHaveBeenCalled();
    expect(cues.done).toHaveBeenCalledOnce();
  });

  it('names an action after a colon, on screen and aloud', () => {
    const actions = ['читати', 'писати'].map((word) => vocabularyPicture('word:' + word)!);
    const { root } = start('show', false, [{ name: 'Школа', pictures: actions }]);
    const prompt = root.querySelector('h1')!.textContent!;
    expect(prompt).toMatch(/^Покажи: (читати|писати)$/);
    expect(speak).toHaveBeenCalledWith({
      text: prompt,
      segments: ['Покажи', prompt.replace('Покажи: ', '')],
    });
  });

  it('announces each attempt even when the same wrong card is chosen twice', () => {
    const { click, cards, root } = start('odd');
    const wrong = cards.find((button) => /яблуко|банан/.test(button.textContent!))!;
    const live = root.querySelector('.feedback [aria-live="polite"]')!;
    const name = wrong.getAttribute('aria-label');
    click(wrong);
    const first = live.textContent;
    expect(first).toContain(name + ' — спробуй ще раз');
    click(wrong);
    expect(live.textContent).not.toBe(first);
    expect(live.textContent).toContain('спробуй ще раз');
  });

  it('announces memory flips and clears the retry when mismatched cards close', () => {
    vi.useFakeTimers();
    try {
      const { click, cards, root, buttons, fixture } = start('pairs');
      const live = root.querySelector('.feedback [aria-live="polite"]')!;
      const deal = fixture.componentInstance['round']().cards;
      const other = deal.findIndex((card) => card.id !== deal[0].id);
      click(cards[0]);
      expect(live.textContent).toBe('Відкрито: ' + deal[0].labelUk);
      click(cards[other]);
      expect(live.textContent).toContain('Відкрито: ' + deal[other].labelUk);
      expect(root.textContent).toContain('Спробуй ще раз');
      vi.advanceTimersByTime(1400);
      fixture.detectChanges();
      expect(buttons('.back')).toHaveLength(4);
      expect(root.querySelector('.feedback')!.textContent!.trim()).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('names what has no sound, only in games that speak', () => {
    const { root, fixture } = start('show');
    expect(root.textContent).not.toContain('Без звуку');
    silentWords.set([SHOW_WHERE]);
    fixture.detectChanges();
    expect(root.textContent).toContain('Без звуку: «' + SHOW_WHERE + '»');
    const labels = pools.flatMap((pool) => pool.pictures.map((picture) => picture.labelUk));
    silentWords.set(labels);
    expect(start('pairs').root.textContent).not.toContain('Без звуку');
    expect(start('pairs', true).root.textContent).toContain('Без звуку');
  });

  it('ignores a Safari mouse click after a drop, then accepts the next tap', () => {
    const { fixture, buttons } = start('sort', true);
    const [card] = buttons('.movable');
    const bin = buttons('.bin')[/яблуко|банан/.test(card.textContent!) ? 0 : 1];
    const first = card.textContent;
    card.setPointerCapture = vi.fn();
    const hitTest = vi.fn().mockReturnValue([bin]);
    const pointer = (type: string, clientX = 0) =>
      card.dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, clientX }));
    const click = () => card.dispatchEvent(new MouseEvent('click', { detail: 1 }));
    const original = document.elementsFromPoint;
    try {
      document.elementsFromPoint = hitTest;
      pointer('pointerdown');
      pointer('pointermove', 20);
      pointer('pointerup', 20);
      pointer('lostpointercapture');
      click();
      fixture.detectChanges();
      expect(card.textContent).not.toBe(first);
      expect(card.getAttribute('aria-pressed')).toBe('false');
      expect(speak).toHaveBeenCalledOnce();
      pointer('pointerdown');
      pointer('pointerup');
      click();
      fixture.detectChanges();
      expect(card.getAttribute('aria-pressed')).toBe('true');
    } finally {
      document.elementsFromPoint = original;
    }
  });

  it('uses the pen release position when the last move was over another bin', () => {
    const { buttons, fixture } = start('sort');
    const [card] = buttons('.movable');
    const bins = buttons('.bin');
    const index = /яблуко|банан/.test(card.textContent!) ? 0 : 1;
    const first = card.textContent;
    card.setPointerCapture = vi.fn();
    card.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
    bins[index].getBoundingClientRect = () => new DOMRect(200, 300, 100, 100);
    bins[1 - index].getBoundingClientRect = () => new DOMRect(0, 300, 100, 100);
    const pen = { pointerType: 'pen', pointerId: 2, isPrimary: true };
    card.dispatchEvent(new PointerEvent('pointerdown', { ...pen, clientX: 50, clientY: 5 }));
    card.dispatchEvent(new PointerEvent('pointermove', { ...pen, clientX: 50, clientY: 290 }));
    card.dispatchEvent(new PointerEvent('pointerup', { ...pen, clientX: 250, clientY: 290 }));
    fixture.detectChanges();
    expect(card.textContent).not.toBe(first);
    expect(buttons('.drop-target')).toHaveLength(0);
  });

  it('accepts assistive clicks after cancelling a drag and after restarting mid-drag', () => {
    const { buttons, fixture } = start('sort', true);
    const card = buttons('.movable')[0];
    card.setPointerCapture = vi.fn();
    for (const cancel of ['pointercancel', 'lostpointercapture', 'restart']) {
      card.dispatchEvent(new PointerEvent('pointerdown', { isPrimary: true, pointerId: 1 }));
      card.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 20 }));
      fixture.detectChanges();
      expect(card.style.transform).not.toBe('');
      if (cancel !== 'restart') {
        // Losing a second finger's implicit capture must leave the first finger's drag intact.
        card.dispatchEvent(new PointerEvent(cancel, { pointerId: 2, pointerType: 'touch' }));
        fixture.detectChanges();
        expect(card.style.transform).not.toBe('');
        card.dispatchEvent(new PointerEvent(cancel, { pointerId: 1 }));
      } else fixture.componentInstance['restart']();
      fixture.detectChanges();
      expect(card.style.transform).toBe('');
      speak.mockClear();
      card.dispatchEvent(new MouseEvent('click', { detail: 1 }));
      fixture.detectChanges();
      expect(speak).toHaveBeenCalledOnce();
      expect(card.getAttribute('aria-pressed')).toBe('true');
    }
  });
  describe('feedback marks and sounds', () => {
    const name = (button: HTMLButtonElement) => button.getAttribute('aria-label')!;

    it('show: a wrong card stays marked after the wiggle ends, until the next tap', () => {
      const { click, cards, fixture, root } = start('show');
      const answer = fixture.componentInstance['round']().answer!;
      const wrong = cards[1 - answer];
      click(wrong);
      expect(cues.again).toHaveBeenCalledTimes(1);
      expect(wrong.classList).toContain('missed');
      expect(wrong.classList).toContain('retry');
      expect(wrong.querySelector('.badge--try')?.textContent).toBe('↻');
      expect(name(wrong)).toMatch(/, спробуй ще раз$/);
      // The badge has an animation of its own; its end does not cut the wiggle short.
      wrong.querySelector('.badge')!.dispatchEvent(new Event('animationend', { bubbles: true }));
      fixture.detectChanges();
      expect(wrong.classList).toContain('retry');
      wrong.dispatchEvent(new Event('animationend'));
      fixture.detectChanges();
      expect(wrong.classList).not.toContain('retry');
      expect(wrong.classList).toContain('missed');
      expect(wrong.querySelector('.badge--try')).toBeTruthy();
      expect(root.textContent).toContain('Спробуй ще раз');
      // A second wrong tap says so again, and the right card ends the try.
      click(wrong);
      expect(cues.again).toHaveBeenCalledTimes(2);
      click(cards[answer]);
      expect(wrong.classList).not.toContain('missed');
      expect(cues.right).not.toHaveBeenCalled();
      expect(cues.done).toHaveBeenCalledTimes(1);
    });

    it('show: the right card gets a ✓, a burst of stars and the finish cue; no sad cue', () => {
      const { click, cards, fixture, root } = start('show');
      const right = cards[fixture.componentInstance['round']().answer!];
      click(right);
      expect(right.classList).toContain('found');
      expect(right.classList).toContain('fresh');
      expect(right.querySelector('.badge--right')?.textContent).toBe('✓');
      expect(right.querySelector('app-feedback-burst')).toBeTruthy();
      expect(name(right)).toMatch(/, правильно$/);
      expect(root.querySelector('.feedback app-feedback-burst')).toBeTruthy();
      expect(cues.again).not.toHaveBeenCalled();
      expect(cues.done).toHaveBeenCalledTimes(1);
    });

    it('pairs: both mismatched cards stay marked until they flip back, then the marks go', () => {
      vi.useFakeTimers();
      try {
        const { click, cards, fixture, buttons, root } = start('pairs');
        const deal = fixture.componentInstance['round']().cards;
        const other = deal.findIndex((card) => card.id !== deal[0].id);
        click(cards[0]);
        click(cards[other]);
        expect(cues.again).toHaveBeenCalledTimes(1);
        expect(buttons('.missed')).toEqual([cards[0], cards[other]]);
        expect(buttons('.badge--try')).toHaveLength(2);
        cards[other].dispatchEvent(new Event('animationend'));
        fixture.detectChanges();
        expect(buttons('.missed')).toHaveLength(2);
        vi.advanceTimersByTime(1500);
        fixture.detectChanges();
        expect(buttons('.missed')).toHaveLength(0);
        expect(root.querySelector('.badge--try')).toBeNull();
        // A matching pair: right cue, ✓ on both, stars only on the pair just found.
        const twin = deal.findIndex((card, i) => i !== 0 && card.id === deal[0].id);
        click(cards[0]);
        click(cards[twin]);
        expect(cues.right).toHaveBeenCalledTimes(1);
        expect(buttons('.badge--right')).toHaveLength(2);
        expect(buttons('.fresh')).toEqual([cards[0], cards[twin]]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('sort: a wrong bin is marked and stays so; the right bin keeps a ✓ until the next card', () => {
      const { click, buttons, root } = start('sort');
      const [card] = buttons('.movable');
      const bins = buttons('.bin');
      const index = /яблуко|банан/.test(card.textContent!) ? 0 : 1;
      click(card);
      click(bins[1 - index]);
      expect(cues.again).toHaveBeenCalledTimes(1);
      expect(bins[1 - index].classList).toContain('missed');
      expect(bins[1 - index].querySelector('.badge--try')).toBeTruthy();
      expect(name(bins[1 - index])).toMatch(/, спробуй ще раз$/);
      bins[1 - index].dispatchEvent(new Event('animationend'));
      expect(bins[1 - index].classList).toContain('missed');
      click(bins[index]);
      expect(bins[1 - index].classList).not.toContain('missed');
      expect(bins[index].classList).toContain('right');
      expect(bins[index].querySelector('.badge--right')).toBeTruthy();
      expect(bins[index].querySelector('app-feedback-burst')).toBeTruthy();
      expect(name(bins[index])).toMatch(/, правильно$/);
      expect(cues.right).toHaveBeenCalledTimes(1);
      // Choosing the next card ends the mark.
      click(buttons('.movable')[0]);
      expect(root.querySelector('.bin.right')).toBeNull();
    });

    it('sort: placing the last card plays the finish cue instead of the right cue', () => {
      const { click, buttons, fixture } = start('sort');
      const game = fixture.componentInstance;
      const cardsInDeal = game['round']().cards;
      for (const dealt of cardsInDeal) {
        click(buttons('.movable')[0]);
        const bin = game['round']().bins!.findIndex((item) => item.cards.includes(dealt));
        click(buttons('.bin')[bin]);
      }
      expect(cues.right).toHaveBeenCalledTimes(cardsInDeal.length - 1);
      expect(cues.done).toHaveBeenCalledTimes(1);
    });

    it('restarting clears every mark', () => {
      const { click, cards, fixture, buttons } = start('show');
      click(cards[1 - fixture.componentInstance['round']().answer!]);
      fixture.componentInstance['restart']();
      fixture.detectChanges();
      expect(buttons('.missed')).toHaveLength(0);
      expect(buttons('.badge')).toHaveLength(0);
    });

    it('the corner button switches the sounds, and a sample plays when it comes on', () => {
      const { root, fixture } = start('show');
      const toggle = root.querySelector<HTMLButtonElement>('.corner-btn--sound')!;
      expect(toggle.getAttribute('aria-pressed')).toBe('true');
      expect(toggle.getAttribute('aria-label')).toBe('Звукові сигнали');
      toggle.click();
      fixture.detectChanges();
      expect(cues.setEnabled).toHaveBeenLastCalledWith(false);
      expect(cues.sample).not.toHaveBeenCalled();
      expect(toggle.getAttribute('aria-pressed')).toBe('false');
      expect(toggle.getAttribute('aria-label')).toBe('Звукові сигнали');
      toggle.click();
      expect(cues.setEnabled).toHaveBeenLastCalledWith(true);
      expect(cues.sample).toHaveBeenCalledTimes(1);
    });
  });
});
