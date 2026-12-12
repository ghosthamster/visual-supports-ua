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

describe('WeekBoard', () => {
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

  it('uses a single dedicated sheet even when the received style specifies a strip', () => {
    const board = week();
    board.style.printFormat = 'workbook';
    board.style.paperSize = 'a5';
    expect(buildBoardsPrintPages([board]).map((page) => page.kind)).toEqual(['week']);
  });
});
