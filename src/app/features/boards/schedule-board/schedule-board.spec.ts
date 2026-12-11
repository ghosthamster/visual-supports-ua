import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Board } from '../../../core/models';
import { ScheduleBoard } from './schedule-board';

function makeScheduleBoard(count: number, overrides: Partial<Board['style']> = {}): Board {
  return {
    id: 'sched-1',
    type: 'schedule',
    title: 'Розклад',
    items: Array.from({ length: count }, (_, i) => ({
      symbolId: `sym:${i}`,
      done: i === 0,
    })),
    style: {
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'upper',
      fontFamily: "'Nunito', sans-serif",
      boardColor: '#edf7f1',
      highContrast: false,
      orientation: 'vertical',
      showDoneColumn: true,
      ...overrides,
    },
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('ScheduleBoard', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ScheduleBoard],
    }).compileComponents();
  });

  it('renders correct number of slots and optional done column', () => {
    const fixture = TestBed.createComponent(ScheduleBoard);
    fixture.componentRef.setInput('board', makeScheduleBoard(6));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('app-symbol-card').length).toBe(6);
    expect(el.querySelectorAll('.done-slot').length).toBe(6);
    expect(el.textContent).toContain('Готово');
  });

  it('renders horizontal pocket and print cut dividers between items', () => {
    const fixture = TestBed.createComponent(ScheduleBoard);
    fixture.componentRef.setInput(
      'board',
      makeScheduleBoard(4, { orientation: 'horizontal', showDoneColumn: true }),
    );
    fixture.componentRef.setInput('mode', 'print');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.done-pocket')).toBeTruthy();
    expect(el.querySelectorAll('.cut-divider').length).toBe(3);
  });

  it('emits toggleDone when tapping a step in show mode', () => {
    const fixture = TestBed.createComponent(ScheduleBoard);
    const onToggle = vi.fn();
    fixture.componentInstance.toggleDone.subscribe(onToggle);
    fixture.componentRef.setInput('board', makeScheduleBoard(3));
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    const buttons = fixture.nativeElement.querySelectorAll('button.symbol-card');
    (buttons[2] as HTMLButtonElement).click();
    expect(onToggle).toHaveBeenCalledWith(2);
  });

  it('excludes empty slots from activation and progress count in show mode', () => {
    const board = makeScheduleBoard(3);
    board.items[1] = { symbolId: null, done: true };
    board.items[2] = { symbolId: null, done: false };

    const fixture = TestBed.createComponent(ScheduleBoard);
    const onToggle = vi.fn();
    fixture.componentInstance.toggleDone.subscribe(onToggle);
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Only 1 filled slot (index 0, done: true) -> progress must be 1 / 1, not 2 / 3.
    expect(el.querySelector('.progress-badge')?.textContent?.trim()).toBe('Готово: 1 / 1');
    // Only 1 interactive symbol card button and 1 done-column button (for filled slot 0).
    expect(el.querySelectorAll('button.symbol-card').length).toBe(1);
    expect(el.querySelectorAll('button.done-slot-btn').length).toBe(1);
  });

  it('supports "nowNext" focus mode and celebrates when all steps are completed', () => {
    const board = makeScheduleBoard(4, { showMode: 'nowNext' });
    // item 0 is done, item 1 is current ("Зараз"), item 2 is next ("Далі"), item 3 is upcoming.
    const fixture = TestBed.createComponent(ScheduleBoard);
    const toggled: number[] = [];
    fixture.componentInstance.toggleDone.subscribe((idx) => toggled.push(idx));
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('symbolLabels', {
      'sym:0': 'Читати',
      'sym:1': 'Малювати',
      'sym:2': 'Туалет',
      'sym:3': 'Їсти',
    });
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.now-next-stage')).toBeTruthy();
    expect(el.querySelector('.now-next-slot--now')?.textContent).toContain('Зараз');
    expect(el.querySelector('.now-next-slot--now')?.textContent).toContain('МАЛЮВАТИ');
    expect(el.querySelector('.now-next-slot--next')?.textContent).toContain('Далі');
    expect(el.querySelector('.now-next-slot--next')?.textContent).toContain('ТУАЛЕТ');

    // Tapping the current "Зараз" card emits toggleDone(1).
    const nowCardBtn = el.querySelector('.now-next-slot--now button.symbol-card') as HTMLButtonElement;
    nowCardBtn.click();
    expect(toggled).toEqual([1]);

    // When all filled items are done, calm celebration overlay appears and resets via toggleDone.
    const finishedBoard: Board = {
      ...board,
      items: board.items.map((item) => ({ ...item, done: true })),
    };
    fixture.componentRef.setInput('board', finishedBoard);
    fixture.detectChanges();

    const celebration = el.querySelector('.celebration-overlay') as HTMLElement;
    expect(celebration).toBeTruthy();
    expect(celebration.textContent).toContain('Усе зроблено! Молодець!');

    toggled.length = 0;
    (celebration.querySelector('.celebration-reset-btn') as HTMLButtonElement).click();
    expect(toggled).toEqual([0, 1, 2, 3]);
  });
});
