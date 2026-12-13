import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { vocabularyPicture } from '../activities/activity-config';
import { DEFAULT_CONFIG, type Game } from './game-config';
import { GamePlay } from './game-play';

const pools = [
  { name: 'Їжа', pictures: ['яблуко', 'банан'] },
  { name: 'Іграшки', pictures: ['кубики', 'пазл'] },
].map(({ name, pictures }) => ({
  name,
  pictures: pictures.map((label) => vocabularyPicture('word:' + label)!),
}));

describe('GamePlay', () => {
  const speak = vi.fn();
  const unavailable = signal(false);
  beforeEach(() => {
    speak.mockReset();
    unavailable.set(false);
    TestBed.configureTestingModule({ imports: [GamePlay] }).overrideComponent(GamePlay, {
      set: { providers: [{ provide: UkSpeechService, useValue: { speak, unavailable } }] },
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

  it('announces each attempt even when the same wrong card is chosen twice', () => {
    const { click, cards, root } = start('odd');
    const wrong = cards.find((button) => /яблуко|банан/.test(button.textContent!))!;
    const live = root.querySelector('.feedback [aria-live="polite"]')!;
    click(wrong);
    const first = live.textContent;
    expect(first).toContain(wrong.getAttribute('aria-label') + ' — спробуй ще раз');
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

  it('shows the unavailable voice note only for games requesting speech', () => {
    unavailable.set(true);
    expect(start('pairs').root.textContent).not.toContain('без звуку');
    expect(start('pairs', true).root.textContent).toContain('без звуку');
    const { root, fixture } = start('show');
    expect(root.textContent).toContain('без звуку');
    unavailable.set(false);
    fixture.detectChanges();
    expect(root.textContent).not.toContain('без звуку');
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
});
