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
  beforeEach(() => {
    speak.mockReset();
    TestBed.configureTestingModule({ imports: [GamePlay] }).overrideComponent(GamePlay, {
      set: { providers: [{ provide: UkSpeechService, useValue: { speak } }] },
    });
  });

  function start(game: Game, speech = false) {
    const fixture = TestBed.createComponent(GamePlay);
    fixture.componentRef.setInput('config', {
      ...DEFAULT_CONFIG,
      game,
      speech,
      counts: { ...DEFAULT_CONFIG.counts, pairs: 2, show: 2 },
    });
    fixture.componentRef.setInput('pools', pools);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const buttons = (selector: string) =>
      Array.from(root.querySelectorAll<HTMLButtonElement>(selector));
    const click = (button: HTMLButtonElement) => {
      button.click();
      fixture.detectChanges();
    };
    return { root, buttons, click, cards: buttons('.card') };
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
    expect(speak).toHaveBeenCalledWith(prompt);
    click(buttons('header button')[0]);
    expect(speak).toHaveBeenNthCalledWith(2, prompt);
    click(cards.find((card) => prompt.includes(card.textContent!.trim()))!);
    expect(speak).toHaveBeenCalledTimes(2);
    expect(root.textContent).toContain('Готово!');
  });
});
