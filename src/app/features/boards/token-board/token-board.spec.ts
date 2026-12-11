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
});
