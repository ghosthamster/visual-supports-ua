import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Board } from '../../../core/models';
import { TokenBoard } from './token-board';

function makeTokenBoard(tokenCount: number, tokenShape = 'star'): Board {
  return {
    id: 'tok-1',
    type: 'token',
    title: 'Жетонна дошка',
    header: 'Я працюю на…',
    reward: { symbolId: 'arasaac:28099', done: false },
    items: Array.from({ length: tokenCount }, (_, i) => ({
      symbolId: null,
      done: i < 2,
    })),
    style: {
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'upper',
      fontFamily: "'Nunito', sans-serif",
      boardColor: '#fdf6e7',
      highContrast: false,
      tokenCount,
      tokenShape,
    },
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('TokenBoard', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TokenBoard],
    }).compileComponents();
  });

  it('renders reward slot and N Velcro token slots', () => {
    const fixture = TestBed.createComponent(TokenBoard);
    fixture.componentRef.setInput('board', makeTokenBoard(5));
    fixture.componentRef.setInput('symbolImages', {
      'arasaac:28099': 'https://example.test/tablet.png',
    });
    fixture.componentRef.setInput('symbolLabels', { 'arasaac:28099': 'Планшет' });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.reward-heading')?.textContent?.trim()).toBe('Я працюю на…');
    expect(el.querySelectorAll('.token-slot').length).toBe(5);
    expect(el.querySelector('.token-cutout-sheet')).toBeNull();
  });

  it('emits toggleDone in show mode when tapping a token slot', () => {
    const fixture = TestBed.createComponent(TokenBoard);
    const onToggle = vi.fn();
    fixture.componentInstance.toggleDone.subscribe(onToggle);
    fixture.componentRef.setInput('board', makeTokenBoard(3, 'smiley'));
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    const slots = fixture.nativeElement.querySelectorAll('button.token-slot');
    expect(slots.length).toBe(3);
    (slots[2] as HTMLButtonElement).click();
    expect(onToggle).toHaveBeenCalledWith(2);
  });

  it('adds a second A4 cutout token sheet in print mode', () => {
    const fixture = TestBed.createComponent(TokenBoard);
    fixture.componentRef.setInput('board', makeTokenBoard(10, 'arasaac:2752'));
    fixture.componentRef.setInput('symbolImages', {
      'arasaac:2752': 'https://example.test/star.png',
    });
    fixture.componentRef.setInput('mode', 'print');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const sheet = el.querySelector('.token-cutout-sheet');
    expect(sheet).toBeTruthy();
    expect(sheet?.querySelectorAll('.cutout-cell').length).toBe(10);
    expect(sheet?.querySelectorAll('img.token-img').length).toBe(10);
  });

  it('shows a star for an earned token whose own picture does not load', () => {
    const fixture = TestBed.createComponent(TokenBoard);
    fixture.componentRef.setInput('board', makeTokenBoard(3, 'arasaac:2752'));
    fixture.componentRef.setInput('symbolImages', { 'arasaac:2752': 'https://example.test/a.png' });
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const shown = () =>
      ['img.token-img', '.token-svg--star'].map((s) => el.querySelectorAll(s).length);
    expect(shown()).toEqual([2, 0]);
    el.querySelector('img.token-img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(shown()).toEqual([0, 2]);
    window.dispatchEvent(new Event('online'));
    fixture.detectChanges();
    expect(shown()).toEqual([2, 0]);
  });

  it('toggles earned preview on slot click in edit mode instead of picking symbols', () => {
    const fixture = TestBed.createComponent(TokenBoard);
    const onToggle = vi.fn();
    fixture.componentInstance.toggleDone.subscribe(onToggle);
    fixture.componentRef.setInput('board', makeTokenBoard(5, 'star'));
    fixture.componentRef.setInput('mode', 'edit');
    fixture.detectChanges();

    const slots = fixture.nativeElement.querySelectorAll('button.token-slot');
    (slots[3] as HTMLButtonElement).click();
    expect(onToggle).toHaveBeenCalledWith(3);
  });

  it('triggers celebration screen on false->true transition with reward, static stars under reduced motion, and single resetAll', () => {
    const win = window;
    const originalMatchMedia = win.matchMedia;
    Object.defineProperty(win, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    });

    try {
      const board = makeTokenBoard(3, 'star');
      const fixture = TestBed.createComponent(TokenBoard);
      const onToggle = vi.fn();
      const onResetAll = vi.fn();
      fixture.componentInstance.toggleDone.subscribe(onToggle);
      fixture.componentInstance.resetAll.subscribe(onResetAll);
      fixture.componentRef.setInput('board', board);
      fixture.componentRef.setInput('symbolImages', {
        'arasaac:28099': 'https://example.test/tablet.png',
      });
      fixture.componentRef.setInput('symbolLabels', { 'arasaac:28099': 'Планшет' });
      fixture.componentRef.setInput('mode', 'show');
      fixture.detectChanges();

      // 2 of 3 earned -> no celebration yet.
      expect(fixture.nativeElement.querySelector('.token-celebration')).toBeNull();

      // Award final token -> all 3 earned -> celebration screen triggers.
      const completed: Board = {
        ...board,
        items: board.items.map((item) => ({ ...item, done: true })),
      };
      fixture.componentRef.setInput('board', completed);
      fixture.detectChanges();

      const celebration = fixture.nativeElement.querySelector('.token-celebration') as HTMLElement;
      expect(celebration).toBeTruthy();
      expect(celebration.classList.contains('is-reduced-motion')).toBe(true);
      expect(celebration.textContent).toContain('Молодець!');
      expect(celebration.textContent).toContain('ПЛАНШЕТ');
      expect(celebration.querySelectorAll('.celebration-star').length).toBe(3);

      // Clicking "Ще раз" emits a single resetAll.
      const resetBtn = celebration.querySelector('.celebration-reset-btn') as HTMLButtonElement;
      expect(resetBtn.textContent?.trim()).toBe('Ще раз');
      resetBtn.click();
      expect(onResetAll).toHaveBeenCalledTimes(1);
      expect(onToggle).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(win, 'matchMedia', {
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });

  it('does not show celebration when opening an already-earned token board and offers inline reset', () => {
    const board = makeTokenBoard(3, 'star');
    board.items.forEach((item) => (item.done = true));

    const fixture = TestBed.createComponent(TokenBoard);
    const onResetAll = vi.fn();
    fixture.componentInstance.resetAll.subscribe(onResetAll);
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.token-celebration')).toBeNull();
    const resetBtn = fixture.nativeElement.querySelector(
      '.board-finished-btn',
    ) as HTMLButtonElement;
    expect(resetBtn).toBeTruthy();
    resetBtn.click();
    expect(onResetAll).toHaveBeenCalledTimes(1);
  });
});
