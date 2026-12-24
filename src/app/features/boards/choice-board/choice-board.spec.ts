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

  it('emits itemPick in edit mode and choiceSelect in show mode', () => {
    const fixture = TestBed.createComponent(ChoiceBoard);
    const onPick = vi.fn();
    const onSelect = vi.fn();
    fixture.componentInstance.itemPick.subscribe(onPick);
    fixture.componentInstance.choiceSelect.subscribe(onSelect);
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
    expect(onSelect).toHaveBeenCalledWith(2);
  });

  it('dims unselected options, shows confirmation, and writes switch/reset in a single emission', () => {
    const board = makeChoiceBoard(3);
    board.items[1].done = true;

    const fixture = TestBed.createComponent(ChoiceBoard);
    const selected: (number | null)[] = [];
    const onResetAll = vi.fn();
    const onToggle = vi.fn();
    fixture.componentInstance.choiceSelect.subscribe((idx) => selected.push(idx));
    fixture.componentInstance.resetAll.subscribe(onResetAll);
    fixture.componentInstance.toggleDone.subscribe(onToggle);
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
      'Мій вибір: Яблуко',
    );
    const cells = el.querySelectorAll('.choice-cell');
    expect(cells[0].classList.contains('is-dimmed')).toBe(true);
    expect(cells[1].classList.contains('is-chosen')).toBe(true);
    expect(cells[2].classList.contains('is-dimmed')).toBe(true);

    const btns = el.querySelectorAll('button.symbol-card');
    // A choice, not a step to tick off.
    expect(btns[0].getAttribute('aria-label')).toBe('Вода, натисніть, щоб вибрати');
    expect(btns[1].getAttribute('aria-label')).toBe(
      'Яблуко, обрано, натисніть, щоб скасувати вибір',
    );

    // Tapping a different option emits a single choiceSelect(0).
    (btns[0] as HTMLButtonElement).click();
    expect(selected).toEqual([0]);
    expect(onToggle).not.toHaveBeenCalled();

    // Tapping the already-chosen option deselects via choiceSelect(null).
    (btns[1] as HTMLButtonElement).click();
    expect(selected).toEqual([0, null]);

    // Tapping «Обрати інше» emits single resetAll.
    (el.querySelector('.choice-reset-btn') as HTMLButtonElement).click();
    expect(onResetAll).toHaveBeenCalledTimes(1);
  });
});
