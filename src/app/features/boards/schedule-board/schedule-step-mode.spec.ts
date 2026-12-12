import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { BoardStyle } from '../../../core/models';
import { ScheduleStep } from './schedule-now-next';
import { ScheduleStepMode } from './schedule-step-mode';

const STYLE: BoardStyle = {
  symbolSize: 'M',
  labelPosition: 'below',
  letterCase: 'upper',
  fontFamily: 'Nunito',
  boardColor: '#ffffff',
  highContrast: false,
};

function makeSteps(done: boolean[]): ScheduleStep[] {
  return done.map((isDone, i) => ({
    index: i,
    filledNumber: i + 1,
    item: { symbolId: `sym:${i}`, done: isDone },
    imageUrl: null,
    label: `Крок ${i + 1}`,
    isEmpty: false,
    status: isDone ? 'done' : 'upcoming',
  }));
}

describe('ScheduleStepMode', () => {
  let fixture: ComponentFixture<ScheduleStepMode>;
  let el: HTMLElement;
  let toggled: number[];
  let resets: number;

  /** Stands in for the schedule board: a toggle marks the step done, a reset clears all. */
  function setup(done: boolean[]) {
    fixture = TestBed.createComponent(ScheduleStepMode);
    el = fixture.nativeElement;
    toggled = [];
    resets = 0;
    let state = done;
    const push = () => {
      fixture.componentRef.setInput('filledSteps', makeSteps(state));
      fixture.componentRef.setInput('allDone', state.length > 0 && state.every(Boolean));
      fixture.detectChanges();
    };
    fixture.componentInstance.toggleDone.subscribe((index) => {
      toggled.push(index);
      state = state.map((d, i) => (i === index ? !d : d));
      push();
    });
    fixture.componentInstance.resetAll.subscribe(() => {
      resets++;
      state = state.map(() => false);
      push();
    });
    fixture.componentRef.setInput('style', STYLE);
    fixture.componentRef.setInput('cardSize', 'M');
    push();
  }

  const progress = () => el.querySelector('.step-progress-label')?.textContent?.trim();
  const label = () => el.querySelector('.card-label')?.textContent?.trim();
  const button = (text: string) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('button.step-btn')).find(
      (b) => b.textContent?.trim() === text,
    )!;
  const key = (k: string, target: EventTarget = document.body) => {
    const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ScheduleStepMode] });
  });

  it('shows one big card with «Крок 1 з 3» and a dot per step', () => {
    setup([false, false, false]);
    expect(progress()).toBe('Крок 1 з 3');
    expect(el.querySelectorAll('app-symbol-card')).toHaveLength(1);
    expect(label()).toBe('КРОК 1');
    expect(el.querySelectorAll('.step-dot')).toHaveLength(3);
    expect(el.querySelector('.step-dot.is-current')).toBe(el.querySelectorAll('.step-dot')[0]);
    // The card is not a button: only the two big buttons act.
    expect(el.querySelector('button.symbol-card')).toBeNull();
    expect(button('Назад').disabled).toBe(true);
    expect(button('Готово, далі').disabled).toBe(false);
  });

  it('«Готово, далі» marks the step done and moves on; «Назад» goes back without undoing', () => {
    setup([false, false, false]);
    button('Готово, далі').click();
    fixture.detectChanges();
    expect(toggled).toEqual([0]);
    expect(progress()).toBe('Крок 2 з 3');
    expect(label()).toBe('КРОК 2');
    expect(el.querySelectorAll('.step-dot.is-done')).toHaveLength(1);

    button('Назад').click();
    fixture.detectChanges();
    expect(progress()).toBe('Крок 1 з 3');
    expect(toggled).toEqual([0]);
    expect(el.querySelector('.is-done')).not.toBeNull();

    // Going on over a step that is already done does not toggle it back.
    button('Готово, далі').click();
    fixture.detectChanges();
    expect(toggled).toEqual([0]);
    expect(progress()).toBe('Крок 2 з 3');
  });

  it('resumes at the first step that is not done', () => {
    setup([true, true, false, false]);
    expect(progress()).toBe('Крок 3 з 4');
    expect(label()).toBe('КРОК 3');
    expect(button('Назад').disabled).toBe(false);
  });

  it('ends on a finish screen once the last step is done, and «Ще раз» starts over', () => {
    setup([true, false]);
    expect(progress()).toBe('Крок 2 з 2');
    button('Готово, далі').click();
    fixture.detectChanges();
    expect(toggled).toEqual([1]);
    expect(el.querySelector('.step-finish')?.textContent).toContain('Усі кроки виконано');
    expect(el.querySelector('app-symbol-card')).toBeNull();

    button('Назад').click();
    fixture.detectChanges();
    expect(progress()).toBe('Крок 2 з 2');
    button('Готово, далі').click();
    fixture.detectChanges();
    expect(el.querySelector('.step-finish')).not.toBeNull();

    button('Ще раз').click();
    fixture.detectChanges();
    expect(resets).toBe(1);
    expect(progress()).toBe('Крок 1 з 2');
    expect(el.querySelector('.step-finish')).toBeNull();
  });

  it('opens an already finished schedule on the finish screen', () => {
    setup([true, true]);
    expect(el.querySelector('.step-finish')).not.toBeNull();
    expect(button('Ще раз')).toBeDefined();
  });

  it('goes back to the first step when the done marks are reset from outside', () => {
    setup([false, false, false]);
    button('Готово, далі').click();
    button('Готово, далі').click();
    fixture.detectChanges();
    expect(progress()).toBe('Крок 3 з 3');
    fixture.componentRef.setInput('filledSteps', makeSteps([false, false, false]));
    fixture.componentRef.setInput('allDone', false);
    fixture.detectChanges();
    expect(progress()).toBe('Крок 1 з 3');
  });

  it('shows a friendly message when the schedule has no steps', () => {
    setup([]);
    expect(el.querySelector('.step-empty')?.textContent).toContain('У розкладі ще немає кроків');
    expect(el.querySelector('button.step-btn')).toBeNull();
  });

  describe('keyboard', () => {
    it('Space, Enter and → go on; ← goes back', () => {
      setup([false, false, false, false]);
      expect(key('ArrowRight').defaultPrevented).toBe(true);
      expect(progress()).toBe('Крок 2 з 4');
      key(' ');
      expect(progress()).toBe('Крок 3 з 4');
      key('Enter');
      expect(progress()).toBe('Крок 4 з 4');
      expect(toggled).toEqual([0, 1, 2]);
      key('ArrowLeft');
      expect(progress()).toBe('Крок 3 з 4');
      expect(toggled).toEqual([0, 1, 2]);
    });

    it('does not run away on a held key and ignores other keys', () => {
      setup([false, false, false]);
      const held = new KeyboardEvent('keydown', {
        key: 'Enter',
        repeat: true,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(held);
      fixture.detectChanges();
      expect(held.defaultPrevented).toBe(true);
      expect(progress()).toBe('Крок 1 з 3');
      expect(key('a').defaultPrevented).toBe(false);
      expect(key('Escape').defaultPrevented).toBe(false);
      expect(progress()).toBe('Крок 1 з 3');
    });

    it('leaves Space and Enter to a focused button, but arrows still move', () => {
      setup([false, false, false]);
      const back = button('Назад');
      expect(key('Enter', back).defaultPrevented).toBe(false);
      expect(progress()).toBe('Крок 1 з 3');
      expect(key('ArrowRight', back).defaultPrevented).toBe(true);
      expect(progress()).toBe('Крок 2 з 3');
    });

    it('ignores keys typed into a field and keys while the celebration is up', () => {
      setup([false, false, false]);
      const input = document.createElement('input');
      document.body.append(input);
      expect(key('ArrowRight', input).defaultPrevented).toBe(false);
      input.remove();
      expect(progress()).toBe('Крок 1 з 3');

      fixture.componentRef.setInput('showCelebration', true);
      fixture.detectChanges();
      expect(key('ArrowRight').defaultPrevented).toBe(false);
      expect(progress()).toBe('Крок 1 з 3');
    });

    it('goes back from the finish screen', () => {
      setup([true, true]);
      key('ArrowLeft');
      expect(progress()).toBe('Крок 2 з 2');
    });
  });

  it('puts focus on «Готово, далі» so Space and Enter go on', async () => {
    vi.useFakeTimers();
    try {
      setup([false, false]);
      TestBed.flushEffects?.();
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(5);
      expect(document.activeElement).toBe(button('Готово, далі'));
    } finally {
      vi.useRealTimers();
    }
  });
});
