import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Board } from '../../../core/models';
import { BoardStyleControls } from './board-style-controls';

function makeBoard(type: Board['type'] = 'firstThen'): Board {
  return {
    id: 'b-1',
    type,
    title: 'Тестова дошка',
    items: [
      { symbolId: 'arasaac:1', heading: 'Спочатку', color: '#d64545', done: false },
      { symbolId: 'arasaac:2', heading: 'Потім', color: '#2f8f5b', done: false },
    ],
    style: {
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'upper',
      fontFamily: "'Nunito', sans-serif",
      boardColor: '#eef5fc',
      highContrast: false,
      orientation: 'vertical',
      showDoneColumn: false,
      tokenCount: 5,
      tokenShape: 'star',
    },
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('BoardStyleControls', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BoardStyleControls],
    }).compileComponents();
  });

  it('emits an immutable updated board on style and count changes', () => {
    const fixture = TestBed.createComponent(BoardStyleControls);
    const initial = makeBoard('firstThen');
    const emitted: Board[] = [];
    fixture.componentInstance.boardChange.subscribe((b) => emitted.push(b));
    fixture.componentRef.setInput('board', initial);
    fixture.detectChanges();

    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ) as HTMLButtonElement[];

    const threeStepsBtn = buttons.find((b) => b.textContent?.includes('3 кроки'));
    threeStepsBtn?.click();
    expect(emitted.length).toBe(1);
    expect(emitted[0]).not.toBe(initial);
    expect(emitted[0].items.length).toBe(3);
    expect(initial.items.length).toBe(2);

    const hcSwitch = fixture.nativeElement.querySelector(
      'button[role="switch"][aria-labelledby="hc-toggle-label"]',
    ) as HTMLButtonElement;
    hcSwitch.click();
    expect(emitted[1].style.highContrast).toBe(true);
    expect(initial.style.highContrast).toBe(false);
  });

  it('shows schedule-specific and token-specific controls conditionally', () => {
    const fixture = TestBed.createComponent(BoardStyleControls);
    const onChange = vi.fn();
    fixture.componentInstance.boardChange.subscribe(onChange);

    fixture.componentRef.setInput('board', makeBoard('schedule'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Орієнтація розкладу');
    expect(fixture.nativeElement.textContent).toContain('Готово');
    expect(fixture.nativeElement.textContent).toContain('Зараз і далі');

    const nowNextBtn = Array.from(fixture.nativeElement.querySelectorAll('button.seg-btn')).find(
      (b) => (b as HTMLElement).textContent?.trim() === 'Зараз і далі',
    ) as HTMLButtonElement;
    nowNextBtn.click();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].style.showMode).toBe('nowNext');

    const stepBtn = Array.from(fixture.nativeElement.querySelectorAll('button.seg-btn')).find(
      (b) => (b as HTMLElement).textContent?.trim() === 'По одному кроку',
    ) as HTMLButtonElement;
    expect(stepBtn.getAttribute('aria-pressed')).toBe('false');
    stepBtn.click();
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1][0].style.showMode).toBe('step');
    onChange.mockClear();

    fixture.componentRef.setInput('board', makeBoard('token'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Форма жетона');
    const tenBtn = Array.from(fixture.nativeElement.querySelectorAll('button.seg-btn')).find(
      (b) => (b as HTMLElement).textContent?.trim() === '10',
    ) as HTMLButtonElement;
    tenBtn.click();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].style.tokenCount).toBe(10);
    expect(onChange.mock.calls[0][0].items.length).toBe(10);
  });

  it('reflects current font and token symbol selects on mount/remount and stores bare font names', () => {
    const board = makeBoard('token');
    board.style.fontFamily = 'Andika';
    board.style.tokenShape = 'arasaac:2462';

    const fixture = TestBed.createComponent(BoardStyleControls);
    const emitted: Board[] = [];
    fixture.componentInstance.boardChange.subscribe((b) => emitted.push(b));
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('availableTokenSymbols', [
      { id: 'arasaac:2752', label: 'Зірочка' },
      { id: 'arasaac:2462', label: 'Яблуко' },
    ]);
    fixture.detectChanges();

    const fontSelect = fixture.nativeElement.querySelector(
      '#board-font-select',
    ) as HTMLSelectElement;
    const tokenSelect = fixture.nativeElement.querySelector(
      '#token-symbol-select',
    ) as HTMLSelectElement;
    expect(fontSelect.value).toBe('Andika');
    expect(tokenSelect.value).toBe('arasaac:2462');

    // Legacy font stack value still normalises to bare 'Andika'.
    const legacyBoard = makeBoard('firstThen');
    legacyBoard.style.fontFamily = "'Andika', sans-serif";
    fixture.componentRef.setInput('board', legacyBoard);
    fixture.detectChanges();
    expect(fontSelect.value).toBe('Andika');

    fontSelect.value = 'Nunito';
    fontSelect.dispatchEvent(new Event('change'));
    expect(emitted[0].style.fontFamily).toBe('Nunito');
  });
});
