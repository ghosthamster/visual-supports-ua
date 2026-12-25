import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Board } from '../../../core/models';
import { relativeLuminance } from '../color-contrast';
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

  it('prints cards over the whole sheet, and says so in edit mode', () => {
    const fixture = TestBed.createComponent(FirstThenBoard);
    fixture.componentRef.setInput('board', makeFirstThenBoard(2));
    fixture.componentRef.setInput('mode', 'edit');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.fills-sheet')).toBeNull();
    expect(fixture.nativeElement.querySelector('.print-fit-hint').textContent).toContain(
      'займають увесь аркуш',
    );

    fixture.componentRef.setInput('mode', 'print');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.fills-sheet')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('app-symbol-card.sized-print')).toHaveLength(2);
  });

  it('shows print scale-down hint in edit mode for 3 L/XL cards and renders M in print mode', () => {
    const fixture = TestBed.createComponent(FirstThenBoard);
    const board = makeFirstThenBoard(3); // symbolSize: 'L'
    board.style.fitSheet = false;
    fixture.componentRef.setInput('board', board);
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

  it('lightens a dark custom board colour in print mode but keeps it on screen', () => {
    const board = makeFirstThenBoard(2);
    board.style.boardColor = '#222a38';
    const fixture = TestBed.createComponent(FirstThenBoard);
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();
    const boardEl = fixture.nativeElement.querySelector('.first-then-board') as HTMLElement;
    expect(boardEl.style.getPropertyValue('--board-raw-color')).toBe('#222a38');

    fixture.componentRef.setInput('mode', 'print');
    fixture.detectChanges();
    const printed = boardEl.style.getPropertyValue('--board-raw-color');
    expect(printed).not.toBe('#222a38');
    expect(relativeLuminance(printed)).toBeGreaterThan(0.7);
  });

  it('highlights "Потім", celebrates on false->true transition, focuses reset button, and emits single resetAll', () => {
    const doc = TestBed.inject(DOCUMENT);
    const board = makeFirstThenBoard(2);
    board.items[0].done = true;

    const fixture = TestBed.createComponent(FirstThenBoard);
    const onToggle = vi.fn();
    const onResetAll = vi.fn();
    fixture.componentInstance.toggleDone.subscribe(onToggle);
    fixture.componentInstance.resetAll.subscribe(onResetAll);
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    const cells = fixture.nativeElement.querySelectorAll('.step-cell');
    expect(cells[0].classList.contains('is-step-done')).toBe(true);
    expect(cells[1].classList.contains('is-next-highlight')).toBe(true);
    expect(fixture.nativeElement.querySelector('.celebration-overlay')).toBeNull();

    // Mark all steps done -> false->true transition shows celebration overlay and focuses its words.
    const allDoneBoard: Board = {
      ...board,
      items: board.items.map((item) => ({ ...item, done: true })),
    };
    fixture.componentRef.setInput('board', allDoneBoard);
    fixture.detectChanges();

    const celebration = fixture.nativeElement.querySelector('.celebration-overlay') as HTMLElement;
    expect(celebration).toBeTruthy();
    expect(celebration.getAttribute('aria-live')).toBeNull();
    const heading = celebration.querySelector('.celebration-heading') as HTMLElement;
    expect(heading.textContent?.trim()).toBe('Усе зроблено! Молодець!');

    const resetBtn = celebration.querySelector('.celebration-reset-btn') as HTMLButtonElement;
    // Not «Ще раз»: one more press of the key must not take the reward away.
    expect(doc.activeElement).toBe(heading);
    resetBtn.click();
    expect(onResetAll).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('does not show celebration when opening an already-complete board and keeps reset available', () => {
    const board = makeFirstThenBoard(2);
    board.items.forEach((item) => (item.done = true));

    const fixture = TestBed.createComponent(FirstThenBoard);
    const onResetAll = vi.fn();
    fixture.componentInstance.resetAll.subscribe(onResetAll);
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.celebration-overlay')).toBeNull();
    const resetBtn = fixture.nativeElement.querySelector(
      '.board-finished-btn',
    ) as HTMLButtonElement;
    expect(resetBtn).toBeTruthy();
    resetBtn.click();
    expect(onResetAll).toHaveBeenCalledTimes(1);
  });
});
