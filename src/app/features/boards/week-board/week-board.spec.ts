import { TestBed } from '@angular/core/testing';
import type { Board } from '../../../core/models';
import { buildBoardsPrintPages } from '../print-layout';
import { WeekBoard } from './week-board';

function week(): Board {
  return {
    id: 'w',
    title: 'Тиждень',
    type: 'week',
    createdAt: 1,
    updatedAt: 1,
    style: {
      fontFamily: 'Nunito',
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'asTyped',
      boardColor: '#ffffff',
      highContrast: false,
    },
    days: [
      { count: 1 },
      { count: 2, note: 'Взяти воду' },
      { count: 0 },
      { count: 0 },
      { count: 0 },
    ],
    items: ['А', 'Б', 'В'].map((label) => ({ label, symbolId: label, done: false })),
  };
}

function show(day: number, days = 7) {
  const board = week();
  board.days = [...board.days!, ...Array.from({ length: days - 5 }, () => ({ count: 0 }))];
  const fixture = TestBed.createComponent(WeekBoard);
  fixture.componentRef.setInput('board', board);
  fixture.componentRef.setInput('mode', 'show');
  fixture.componentRef.setInput('day', day);
  fixture.detectChanges();
  return fixture;
}

describe('WeekBoard', () => {
  it('asks for the recording of a card by its place in the whole week', () => {
    const fixture = show(1);
    const board = week();
    board.items[2].recordingId = 'clip';
    fixture.componentRef.setInput('board', board);
    fixture.detectChanges();
    const hear = vi.fn();
    const toggle = vi.fn();
    fixture.componentInstance.hear.subscribe(hear);
    fixture.componentInstance.toggleDone.subscribe(toggle);
    const listen = fixture.nativeElement.querySelectorAll('.step-listen');
    expect(listen).toHaveLength(1);
    listen[0].click();
    expect(hear).toHaveBeenCalledExactlyOnceWith(2);
    expect(toggle).not.toHaveBeenCalled();
  });

  it('highlights the current date and emits the day before its local picker index', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 14, 23, 59, 59));
      const fixture = TestBed.createComponent(WeekBoard);
      fixture.componentRef.setInput('board', week());
      fixture.detectChanges();
      const root: HTMLElement = fixture.nativeElement;
      expect(root.querySelector('[aria-current]')?.getAttribute('aria-label')).toContain(
        'Понеділок, 1 картка',
      );
      vi.advanceTimersByTime(1000);
      fixture.detectChanges();
      expect(root.querySelector('[aria-current]')?.getAttribute('aria-label')).toContain(
        'Вівторок, 2 картки',
      );
      const picked = vi.fn();
      fixture.componentInstance.itemPick.subscribe((i) =>
        picked(fixture.componentInstance.day(), i),
      );
      root.querySelectorAll<HTMLButtonElement>('.symbol-card')[2].click();
      expect(picked).toHaveBeenCalledWith(1, 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows only one day, maps taps to stored indices and distinguishes a swipe from a scroll', () => {
    const fixture = TestBed.createComponent(WeekBoard);
    fixture.componentRef.setInput('board', week());
    fixture.componentRef.setInput('day', 1);
    fixture.componentRef.setInput('mode', 'show');
    const toggled = vi.fn();
    fixture.componentInstance.toggleDone.subscribe(toggled);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain('Взяти воду');
    const cards = root.querySelectorAll<HTMLButtonElement>('.symbol-card');
    expect(cards).toHaveLength(2);
    cards[0].click();
    expect(toggled).toHaveBeenCalledWith(1);
    const swipe = (x: number, y: number) => {
      root.dispatchEvent(
        Object.assign(new Event('touchstart'), { touches: [{ clientX: 120, clientY: 80 }] }),
      );
      root.dispatchEvent(
        Object.assign(new Event('touchend'), { changedTouches: [{ clientX: x, clientY: y }] }),
      );
      fixture.detectChanges();
    };
    swipe(40, 200);
    expect(fixture.componentInstance.day()).toBe(1);
    swipe(40, 85);
    expect(root.textContent).toContain('Середа');
    expect(root.querySelector('.symbol-card')).toBeNull();
  });

  describe('midnight rollover in show mode', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('moves a board that was on the opening day to the new day', () => {
      vi.setSystemTime(new Date(2026, 11, 14, 23, 59, 59)); // Monday
      const fixture = show(0);
      vi.advanceTimersByTime(1000);
      expect(fixture.componentInstance.day()).toBe(1);
      vi.advanceTimersByTime(24 * 3600 * 1000);
      expect(fixture.componentInstance.day()).toBe(2);
    });

    it('leaves a board alone when someone is viewing another day', () => {
      vi.setSystemTime(new Date(2026, 11, 14, 23, 59, 59));
      const fixture = show(3);
      vi.advanceTimersByTime(1000);
      fixture.detectChanges();
      expect(fixture.componentInstance.day()).toBe(3);
      expect(fixture.nativeElement.querySelector('.day-nav').textContent).toContain('Четвер');
    });

    it('does not move the day while editing', () => {
      vi.setSystemTime(new Date(2026, 11, 14, 23, 59, 59));
      const fixture = show(0);
      fixture.componentRef.setInput('mode', 'edit');
      fixture.detectChanges();
      vi.advanceTimersByTime(1000);
      expect(fixture.componentInstance.day()).toBe(0);
    });

    it('opens a weekday-only board on Monday after the weekend begins', () => {
      vi.setSystemTime(new Date(2026, 11, 18, 23, 59, 59)); // Friday
      const fixture = show(4, 5);
      vi.advanceTimersByTime(1000); // Saturday: opening day is Monday
      expect(fixture.componentInstance.day()).toBe(0);
    });

    it('catches up when the page becomes visible after the timers paused', () => {
      vi.setSystemTime(new Date(2026, 11, 14, 9));
      const fixture = show(0);
      const state = vi.spyOn(document, 'visibilityState', 'get');
      // The device slept through two midnights without firing the timer.
      vi.setSystemTime(new Date(2026, 11, 16, 8));
      state.mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(fixture.componentInstance.day()).toBe(0);
      state.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(fixture.componentInstance.day()).toBe(2);
      // The timer was re-armed for the next midnight from the new time.
      vi.advanceTimersByTime(16 * 3600 * 1000);
      expect(fixture.componentInstance.day()).toBe(3);
    });
  });

  it('keeps keyboard focus on the day buttons when the focused card goes away', () => {
    const fixture = show(1);
    const root: HTMLElement = fixture.nativeElement;
    const button = (name: string) =>
      root.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
    const card = root.querySelector<HTMLButtonElement>('button.symbol-card')!;
    card.focus();
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(root.querySelector('button.symbol-card')).toBeNull();
    expect(document.activeElement).toBe(button('Наступний день'));
    button('Попередній день').focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();
    expect(document.activeElement).toBe(button('Попередній день'));
    expect(fixture.componentInstance.day()).toBe(1);
  });

  describe('words only', () => {
    const words = (mode: string, change: (board: Board) => void = () => undefined) => {
      const board = week();
      board.style.wordsOnly = true;
      change(board);
      const fixture = TestBed.createComponent(WeekBoard);
      fixture.componentRef.setInput('board', board);
      fixture.componentRef.setInput('symbolImages', { А: 'a.png', Б: 'b.png', В: 'c.png' });
      fixture.componentRef.setInput('mode', mode);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };
    const oneDay = (root: HTMLElement) => root.querySelector('.week')!.getAttribute('data-one-day');

    it('hides the pictures in the editor, for a day and on paper', () => {
      for (const mode of ['edit', 'show', 'print']) {
        const root = words(mode);
        expect(root.querySelector('img'), mode).toBeNull();
        expect(root.textContent, mode).toContain('А');
      }
    });

    it('keeps the picture of a card without any word', () => {
      for (const mode of ['edit', 'show', 'print']) {
        const root = words(mode, (board) => delete board.items[0].label);
        expect(root.querySelector('img')?.getAttribute('src'), mode).toBe('a.png');
      }
    });

    it('prints a cancelled lesson crossed out, with its word', () => {
      const root = words('print', (board) => (board.items[0].cancelled = true));
      expect(root.querySelector('.word.cancelled')?.textContent).toBe('А');
      expect(root.querySelector('.cancel-word')?.textContent).toBe('Скасовано');
    });

    it('cuts a very long cancelled text before it reaches «Скасовано»', () => {
      const lines = (cancelled: true | undefined) => {
        const root = words('print', (board) => {
          board.items[0].label = 'піти з мамою до лікаря '.repeat(20);
          board.items[0].cancelled = cancelled;
        });
        const word = root.querySelector<HTMLElement>('.word')!;
        return Number(word.style.getPropertyValue('--lines'));
      };
      expect(lines(true)).toBeGreaterThan(1);
      expect(lines(true)).toBeLessThan(lines(undefined));
    });

    it('shows one day at a time only where a long word would break in its column', () => {
      expect(oneDay(words('edit'))).toBeNull();
      const long = (board: Board) => (board.items[2].label = 'ПРИРОДОЗНАВСТВО'.repeat(2));
      expect(oneDay(words('edit', long))).toBe('always');
      expect(
        oneDay(words('edit', (board) => (long(board), (board.style.wordsOnly = undefined)))),
      ).toBeNull();
    });
  });

  it('uses a single dedicated sheet even when the received style specifies a strip', () => {
    const board = week();
    board.style.printFormat = 'workbook';
    board.style.paperSize = 'a5';
    expect(buildBoardsPrintPages([board]).map((page) => page.kind)).toEqual(['week']);
  });
});
