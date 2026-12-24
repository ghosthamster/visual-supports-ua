import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { defaultNumberShapeSettings } from '../../core/number-shapes';
import { NumberShapeProblem } from './number-shape-problem';
import type { NumberShapeTask } from './number-shape-tasks';

describe('NumberShapeProblem', () => {
  const plates = (task: NumberShapeTask, labels: boolean, online: boolean) => {
    const fixture = TestBed.createComponent(NumberShapeProblem);
    fixture.componentRef.setInput('task', task);
    fixture.componentRef.setInput('colors', defaultNumberShapeSettings().colors);
    fixture.componentRef.setInput('labels', labels);
    fixture.componentRef.setInput('online', online);
    fixture.detectChanges();
    const texts = (fixture.nativeElement as HTMLElement).querySelectorAll('svg text');
    return Array.from(texts, (text) => text.textContent!.trim());
  };

  it.each([true, false])(
    'never prints the answer on the plate of «Яке число?» (online %s)',
    (on) => {
      expect(plates({ kind: 'number', a: 7, answer: 7 }, true, on)).toEqual([]);
      // The other tasks still show the numbers when the teacher asks for them, and only then.
      const add: NumberShapeTask = { kind: 'add', a: 2, b: 5, answer: 7 };
      expect(plates(add, true, on)).toEqual(['2', '5']);
      expect(plates(add, false, on)).toEqual([]);
      expect(plates({ kind: 'compose', a: 2, b: 5, target: 7, answer: 5 }, true, on)).toEqual([
        '2',
      ]);
    },
  );

  it('does not say the answer of «Яке число?», but names the plates of the other tasks', () => {
    const names = (task: NumberShapeTask) => {
      const fixture = TestBed.createComponent(NumberShapeProblem);
      fixture.componentRef.setInput('task', task);
      fixture.componentRef.setInput('colors', defaultNumberShapeSettings().colors);
      fixture.detectChanges();
      const plates = (fixture.nativeElement as HTMLElement).querySelectorAll('svg[role="img"]');
      return Array.from(plates, (plate) => plate.getAttribute('aria-label'));
    };
    expect(names({ kind: 'number', a: 7, answer: 7 })).toEqual(['Фігура з отворами, полічи їх']);
    expect(names({ kind: 'add', a: 2, b: 5, answer: 7 })).toEqual(['Фігура 2', 'Фігура 5']);
  });
});
