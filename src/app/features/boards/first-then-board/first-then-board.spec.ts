import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Board } from '../../../core/models';
import { FirstThenBoard } from './first-then-board';

function makeFirstThenBoard(count: 2 | 3): Board {
  return {
    id: 'ft-1',
    type: 'firstThen',
    title: 'Спочатку — Потім',
    items: Array.from({ length: count }, (_, i) => ({
      symbolId: `sym:${i}`,
      done: false,
    })),
    style: {
      symbolSize: 'L',
      labelPosition: 'below',
      letterCase: 'upper',
      fontFamily: "'Nunito', sans-serif",
      boardColor: '#eef5fc',
      highContrast: false,
    },
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('FirstThenBoard', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FirstThenBoard],
    }).compileComponents();
  });

  it('renders 2 or 3 slots with default headings and arrows between', () => {
    const fixture = TestBed.createComponent(FirstThenBoard);
    fixture.componentRef.setInput('board', makeFirstThenBoard(3));
    fixture.componentRef.setInput('symbolImages', {
      'sym:0': 'https://example.test/0.png',
      'sym:1': 'https://example.test/1.png',
      'sym:2': 'https://example.test/2.png',
    });
    fixture.componentRef.setInput('symbolLabels', {
      'sym:0': 'Завдання',
      'sym:1': 'Гратися',
      'sym:2': 'Відпочинок',
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('app-symbol-card').length).toBe(3);
    expect(el.querySelectorAll('.step-arrow').length).toBe(2);
    const headings = Array.from(el.querySelectorAll('.card-heading')).map((h) =>
      h.textContent?.trim(),
    );
    expect(headings).toEqual(['СПОЧАТКУ', 'ПОТІМ', 'ПОТІМ']);
  });

  it('emits itemPick in edit mode and toggleDone in show mode', () => {
    const fixture = TestBed.createComponent(FirstThenBoard);
    const onPick = vi.fn();
    const onToggle = vi.fn();
    fixture.componentInstance.itemPick.subscribe(onPick);
    fixture.componentInstance.toggleDone.subscribe(onToggle);
    fixture.componentRef.setInput('board', makeFirstThenBoard(2));
    fixture.componentRef.setInput('symbolImages', {
      'sym:0': 'https://example.test/0.png',
      'sym:1': 'https://example.test/1.png',
    });
    fixture.componentRef.setInput('mode', 'edit');
    fixture.detectChanges();

    const editBtns = fixture.nativeElement.querySelectorAll('button.symbol-card');
    (editBtns[1] as HTMLButtonElement).click();
    expect(onPick).toHaveBeenCalledWith(1);

    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();
    const showBtns = fixture.nativeElement.querySelectorAll('button.symbol-card');
    (showBtns[0] as HTMLButtonElement).click();
    expect(onToggle).toHaveBeenCalledWith(0);
  });

  it('shows print scale-down hint in edit mode for 3 L/XL cards and renders M in print mode', () => {
    const fixture = TestBed.createComponent(FirstThenBoard);
    fixture.componentRef.setInput('board', makeFirstThenBoard(3)); // symbolSize: 'L'
    fixture.componentRef.setInput('mode', 'edit');
    fixture.detectChanges();

    const hint = fixture.nativeElement.querySelector('.print-fit-hint') as HTMLElement;
    expect(hint?.textContent).toContain('Для друку розмір зменшено до M');

    fixture.componentRef.setInput('mode', 'print');
    fixture.detectChanges();
    const cards = fixture.nativeElement.querySelectorAll('app-symbol-card');
    expect(cards.length).toBe(3);
    cards.forEach((card: Element) => {
      expect(card.classList.contains('size-m')).toBe(true);
    });
  });

  it('highlights "Потім" when "Спочатку" is done and celebrates when all steps are done', () => {
    const board = makeFirstThenBoard(2);
    board.items[0].done = true;

    const fixture = TestBed.createComponent(FirstThenBoard);
    const toggled: number[] = [];
    fixture.componentInstance.toggleDone.subscribe((idx) => toggled.push(idx));
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    const cells = fixture.nativeElement.querySelectorAll('.step-cell');
    expect(cells[0].classList.contains('is-step-done')).toBe(true);
    expect(cells[1].classList.contains('is-next-highlight')).toBe(true);
    expect(fixture.nativeElement.querySelector('.celebration-overlay')).toBeNull();

    // Mark all steps done -> celebration overlay appears with reset button.
    const allDoneBoard: Board = {
      ...board,
      items: board.items.map((item) => ({ ...item, done: true })),
    };
    fixture.componentRef.setInput('board', allDoneBoard);
    fixture.detectChanges();

    const celebration = fixture.nativeElement.querySelector('.celebration-overlay') as HTMLElement;
    expect(celebration).toBeTruthy();
    expect(celebration.textContent).toContain('Усе зроблено! Молодець!');

    const resetBtn = celebration.querySelector('.celebration-reset-btn') as HTMLButtonElement;
    resetBtn.click();
    expect(toggled).toEqual([0, 1]);
  });
});
