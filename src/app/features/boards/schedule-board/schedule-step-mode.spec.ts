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
    key: i,
    filledNumber: i + 1,
    item: { symbolId: `sym:${i}`, done: isDone },
    imageUrl: null,
    label: `Крок ${i + 1}`,
    isEmpty: false,
    status: isDone ? 'done' : 'upcoming',
    instead: '',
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

  const progress = () =>
    el
      .querySelector('.step-progress-label')
      ?.textContent?.match(/^\s*Крок \d+ з \d+/)?.[0]
      .trim();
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

  it('moves one step on a double tap, and «Ще раз» under the finger waits', () => {
    vi.useFakeTimers();
    try {
      const tap = (text: string) => {
        button(text).dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
        fixture.detectChanges();
      };
      setup([false, false, false]);
      tap('Готово, далі');
      vi.advanceTimersByTime(150);
      tap('Готово, далі');
      expect(toggled).toEqual([0]);
      for (let i = 0; i < 2; i++) {
        vi.advanceTimersByTime(600);
        tap('Готово, далі');
      }
      expect(toggled).toEqual([0, 1, 2]);
      vi.advanceTimersByTime(150);
      tap('Ще раз');
      expect(resets).toBe(0);
      vi.advanceTimersByTime(600);
      tap('Ще раз');
      expect(resets).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays on its step when another tab puts a new one before it', () => {
    setup([false, false, false]);
    button('Готово, далі').click();
    fixture.detectChanges();
    expect(label()).toBe('КРОК 2');
    const [first, ...rest] = makeSteps([true, false, false]);
    const added = { ...makeSteps([true])[0], key: 9, label: 'Новий' };
    const steps = [added, first, ...rest].map((step, index) => ({ ...step, index }));
    fixture.componentRef.setInput('filledSteps', steps);
    fixture.detectChanges();
    expect(label()).toBe('КРОК 2');
    button('Готово, далі').click();
    expect(toggled).toEqual([0, 2]);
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
    fixture.detectChanges();
    expect(progress()).toBe('Крок 1 з 3');
  });

  it('shows the child nothing when the schedule has no steps', () => {
    setup([]);
    expect(el.textContent!.trim()).toBe('');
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

  it('announces the step text with the progress, in one live region without buttons', () => {
    setup([false, false]);
    const live = el.querySelector('.step-progress-label')!;
    expect(live.getAttribute('role')).toBe('status');
    expect(live.textContent?.replace(/\s+/g, ' ').trim()).toBe('Крок 1 з 2: Крок 1');
    expect(live.querySelector('button')).toBeNull();
    button('Готово, далі').click();
    fixture.detectChanges();
    expect(el.querySelector('.step-progress-label')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Крок 2 з 2: Крок 2',
    );
  });

  it('puts the finish status on the message only, not on the wrapper with the buttons', () => {
    setup([true, true]);
    const finish = el.querySelector('.step-finish')!;
    expect(finish.getAttribute('role')).toBeNull();
    const status = finish.querySelector('[role="status"]')!;
    expect(status.textContent).toContain('Усі кроки виконано');
    expect(status.querySelector('button')).toBeNull();
  });

  describe('out of order and changing steps', () => {
    it('finishes from the first step when every other step was already done', () => {
      setup([false, true, true, true]);
      expect(progress()).toBe('Крок 1 з 4');
      button('Готово, далі').click();
      fixture.detectChanges();
      expect(toggled).toEqual([0]);
      expect(el.querySelector('.step-finish')).not.toBeNull();
    });

    it('skips steps that are done and goes to the next open one', () => {
      setup([false, true, false, true]);
      key('ArrowRight');
      expect(progress()).toBe('Крок 3 з 4');
      key('ArrowRight');
      expect(el.querySelector('.step-finish')).not.toBeNull();
      expect(toggled).toEqual([0, 2]);
    });

    it('goes back to an earlier open step before the finish screen', () => {
      setup([true, false, false]);
      key('ArrowRight');
      expect(progress()).toBe('Крок 3 з 3');
      // The teacher leaves the open step 3 for step 2 and wants to go on again.
      key('ArrowLeft');
      key('ArrowRight');
      expect(progress()).toBe('Крок 3 з 3');
    });

    it('does not stay on the finish screen when a step is added', () => {
      setup([true, true]);
      expect(el.querySelector('.step-finish')).not.toBeNull();
      fixture.componentRef.setInput('filledSteps', makeSteps([false, true, true]));
      fixture.detectChanges();
      expect(el.querySelector('.step-finish')).toBeNull();
      expect(progress()).toBe('Крок 1 з 3');
    });

    it('stays inside the steps when steps are removed', () => {
      setup([false, false, false, false]);
      key('ArrowRight');
      key('ArrowRight');
      key('ArrowRight');
      expect(progress()).toBe('Крок 4 з 4');
      fixture.componentRef.setInput('filledSteps', makeSteps([true, true]));
      fixture.detectChanges();
      expect(el.querySelector('.step-finish')).not.toBeNull();
    });
  });

  describe('focus', () => {
    afterEach(() => vi.useRealTimers());

    async function settle() {
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(5);
      fixture.detectChanges();
    }

    it('moves focus to «Готово, далі» when «Назад» becomes disabled on the first step', async () => {
      vi.useFakeTimers();
      setup([true, false]);
      await settle();
      const back = button('Назад');
      back.focus();
      expect(document.activeElement).toBe(back);
      back.click();
      fixture.detectChanges();
      expect(progress()).toBe('Крок 1 з 2');
      expect(back.disabled).toBe(true);
      expect(document.activeElement).toBe(button('Готово, далі'));
    });

    it('takes focus from the adult’s view switch it was just chosen in', async () => {
      vi.useFakeTimers();
      const host = document.createElement('app-schedule-view-switch');
      const trigger = document.createElement('button');
      host.append(trigger);
      document.body.append(host);
      try {
        trigger.focus();
        setup([false, false]);
        await settle();
        expect(document.activeElement).toBe(button('Готово, далі'));
        // The keyboard now works on the steps.
        expect(key('ArrowRight').defaultPrevented).toBe(true);
        expect(progress()).toBe('Крок 2 з 2');
      } finally {
        host.remove();
      }
    });

    it('moves focus back to «Готово, далі» after the corner reset removed its own button', async () => {
      vi.useFakeTimers();
      setup([false, false, false]);
      await settle();
      button('Готово, далі').click();
      fixture.detectChanges();
      button('Готово, далі').click();
      fixture.detectChanges();
      expect(progress()).toBe('Крок 3 з 3');
      // The reset button in the show toolbar takes focus, then leaves with the progress.
      const reset = document.createElement('button');
      document.body.append(reset);
      reset.focus();
      reset.remove();
      fixture.componentRef.setInput('filledSteps', makeSteps([false, false, false]));
      await settle();
      expect(progress()).toBe('Крок 1 з 3');
      expect(document.activeElement).toBe(button('Готово, далі'));
    });

    it('leaves focus alone when it is on something deliberate', async () => {
      vi.useFakeTimers();
      setup([false, false]);
      await settle();
      const other = document.createElement('button');
      document.body.append(other);
      try {
        other.focus();
        button('Готово, далі').click();
        await settle();
        expect(document.activeElement).toBe(other);
      } finally {
        other.remove();
      }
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
