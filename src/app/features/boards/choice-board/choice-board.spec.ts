import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Board } from '../../../core/models';
import { ChoiceBoard } from './choice-board';

function makeChoiceBoard(count: number): Board {
  return {
    id: 'ch-1',
    type: 'choice',
    title: 'Дошка вибору',
    header: 'Я хочу...',
    items: Array.from({ length: count }, (_, i) => ({
      symbolId: `sym:${i}`,
      done: false,
    })),
    style: {
      symbolSize: 'L',
      labelPosition: 'below',
      letterCase: 'upper',
      fontFamily: "'Nunito', sans-serif",
      boardColor: '#f5effb',
      highContrast: false,
    },
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('ChoiceBoard', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ChoiceBoard],
    }).compileComponents();
  });

  it('renders header and correct number of option slots', () => {
    const fixture = TestBed.createComponent(ChoiceBoard);
    fixture.componentRef.setInput('board', makeChoiceBoard(4));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.choice-header')?.textContent?.trim()).toBe('Я хочу...');
    expect(el.querySelectorAll('app-symbol-card').length).toBe(4);
  });

  it('emits toggleDone in show mode and itemPick in edit mode', () => {
    const fixture = TestBed.createComponent(ChoiceBoard);
    const onPick = vi.fn();
    const onToggle = vi.fn();
    fixture.componentInstance.itemPick.subscribe(onPick);
    fixture.componentInstance.toggleDone.subscribe(onToggle);
    fixture.componentRef.setInput('board', makeChoiceBoard(3));
    fixture.componentRef.setInput('mode', 'edit');
    fixture.detectChanges();

    const editBtns = fixture.nativeElement.querySelectorAll('button.symbol-card');
    (editBtns[0] as HTMLButtonElement).click();
    expect(onPick).toHaveBeenCalledWith(0);

    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();
    const showBtns = fixture.nativeElement.querySelectorAll('button.symbol-card');
    (showBtns[2] as HTMLButtonElement).click();
    expect(onToggle).toHaveBeenCalledWith(2);
  });

  it('dims unselected options and renders "Я обрав(ла): ..." confirmation in show mode', () => {
    const board = makeChoiceBoard(3);
    board.items[1].done = true;

    const fixture = TestBed.createComponent(ChoiceBoard);
    const toggled: number[] = [];
    fixture.componentInstance.toggleDone.subscribe((idx) => toggled.push(idx));
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('symbolLabels', {
      'sym:0': 'Вода',
      'sym:1': 'Яблуко',
      'sym:2': 'Пазл',
    });
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.choice-confirmation-text')?.textContent?.trim()).toBe(
      'Я обрав(ла): Яблуко',
    );
    const cells = el.querySelectorAll('.choice-cell');
    expect(cells[0].classList.contains('is-dimmed')).toBe(true);
    expect(cells[1].classList.contains('is-chosen')).toBe(true);
    expect(cells[2].classList.contains('is-dimmed')).toBe(true);

    // Tapping a different option deselects the old one (1) and selects the new one (0).
    const btns = el.querySelectorAll('button.symbol-card');
    (btns[0] as HTMLButtonElement).click();
    expect(toggled).toEqual([1, 0]);
  });
});
