import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultNumberShapeSettings } from '../../core/number-shapes';
import { FeedbackSoundService } from '../../core/services/feedback-sound.service';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { NumberShapePlay } from './number-shape-play';
import type { NumberShapeTask } from './number-shape-tasks';

describe('NumberShapePlay', () => {
  const enabled = signal(true);
  const cues = {
    enabled,
    right: vi.fn(),
    again: vi.fn(),
    done: vi.fn(),
    sample: vi.fn(),
    stop: vi.fn(),
    prime: vi.fn(),
    setEnabled: vi.fn((value: boolean) => enabled.set(value)),
  };
  const mute = signal(false);
  const voice = {
    speak: vi.fn(),
    stop: vi.fn(),
    phase: signal('idle'),
    silent: (texts: string[]) => (mute() ? texts : []),
  };

  beforeEach(() => {
    enabled.set(true);
    mute.set(false);
    [cues.right, cues.again, cues.done, cues.sample, cues.setEnabled].forEach((cue) =>
      cue.mockClear(),
    );
    TestBed.configureTestingModule({
      imports: [NumberShapePlay],
      providers: [{ provide: FeedbackSoundService, useValue: cues }],
    }).overrideComponent(NumberShapePlay, {
      set: { providers: [{ provide: UkSpeechService, useValue: voice }] },
    });
  });

  function start(tasks: NumberShapeTask[], few = 0) {
    const fixture = TestBed.createComponent(NumberShapePlay);
    fixture.componentRef.setInput('tasks', tasks);
    fixture.componentRef.setInput('settings', defaultNumberShapeSettings());
    fixture.componentRef.setInput('max', 10);
    fixture.componentRef.setInput('choices', few);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const choices = () =>
      Array.from(root.querySelectorAll<HTMLButtonElement>('.choices button')).filter(
        (button) => !button.closest('.problem'),
      );
    const click = (button: HTMLElement) => {
      button.click();
      fixture.detectChanges();
    };
    const byText = (text: string) =>
      choices().find((button) => button.querySelector('.number-value')?.textContent === text)!;
    return { fixture, root, choices, click, byText };
  }

  const number: NumberShapeTask = { kind: 'number', a: 3, answer: 3 };
  const find: NumberShapeTask = { kind: 'find', a: 4, answer: 4 };
  const compare: NumberShapeTask = { kind: 'compare', a: 2, b: 5, answer: 'lt' };

  it('says so when nothing can read the task aloud', () => {
    const { root, fixture } = start([number]);
    expect(root.textContent).not.toContain('Без звуку');
    mute.set(true);
    fixture.detectChanges();
    expect(root.querySelector('header [role="status"]')?.textContent).toContain('Без звуку');
  });

  it('marks a wrong number, keeps it until the next tap, and plays the soft try cue', () => {
    const { click, byText, root } = start([number]);
    click(byText('7'));
    expect(cues.again).toHaveBeenCalledTimes(1);
    expect(cues.right).not.toHaveBeenCalled();
    expect(byText('7').classList).toContain('missed');
    expect(byText('7').querySelector('.badge--try')?.textContent).toBe('↻');
    expect(byText('7').getAttribute('aria-label')).toBe('7, спробуй ще раз');
    expect(root.textContent).toContain('Спробуй ще раз.');
    // A different wrong tap moves the mark.
    click(byText('9'));
    expect(byText('7').classList).not.toContain('missed');
    expect(byText('7').getAttribute('aria-label')).toBeNull();
    expect(byText('9').classList).toContain('missed');
    expect(root.querySelectorAll('.missed')).toHaveLength(1);
  });

  it('marks the right number green with a ✓ and stars, and the buttons are locked', () => {
    const { click, byText, root } = start([number, find]);
    click(byText('7'));
    click(byText('3'));
    expect(cues.right).toHaveBeenCalledTimes(1);
    expect(byText('3').classList).toContain('right');
    expect(byText('3').querySelector('.badge--right')?.textContent).toBe('✓');
    expect(byText('3').querySelector('app-feedback-burst')).toBeTruthy();
    expect(byText('3').getAttribute('aria-label')).toBe('3, правильно');
    expect(byText('7').classList).not.toContain('missed');
    expect(root.textContent).toContain('Правильно!');
    expect(byText('7').disabled).toBe(true);
  });

  it('shows every answer by default, and two or three near ones when asked', () => {
    const names = (task: NumberShapeTask, few?: number) =>
      start([task], few)
        .choices()
        .map((b) => b.getAttribute('aria-label') ?? b.querySelector('.number-value')!.textContent!);
    expect(names(number)).toHaveLength(21);
    expect(names(find)).toHaveLength(10);
    expect(names(compare)).toHaveLength(3);
    // A plate always has a hole, so 0 is not offered next to 1.
    expect(names({ kind: 'number', a: 1, answer: 1 }, 2)).toEqual(['1', '2']);
    expect(['2', '4']).toContain(names(number, 2).find((name) => name !== '3'));
    expect(names({ kind: 'add', a: 10, b: 10, answer: 20 }, 3)).toEqual(['18', '19', '20']);
    const pieces = names(find, 3);
    expect(pieces).toHaveLength(3);
    expect(pieces).toContain('Фігура 4');
    const signs = names(compare, 2);
    expect(signs).toHaveLength(2);
    expect(signs).toContain('менше');
    expect(names(compare, 3)).toHaveLength(3);
  });

  it('marks piece tiles the same way', () => {
    const { click, choices, root } = start([find]);
    const wrong = choices().find((b) => b.getAttribute('aria-label') === 'Фігура 2')!;
    click(wrong);
    expect(wrong.classList).toContain('missed');
    expect(wrong.getAttribute('aria-label')).toBe('Фігура 2, спробуй ще раз');
    expect(wrong.querySelector('.badge--try')).toBeTruthy();
    const right = choices().find((b) => b.getAttribute('aria-label') === 'Фігура 4')!;
    click(right);
    expect(right.classList).toContain('right');
    expect(right.getAttribute('aria-label')).toBe('Фігура 4, правильно');
    expect(root.querySelectorAll('.missed')).toHaveLength(0);
  });

  it('marks sign tiles the same way', () => {
    const { click, choices } = start([compare]);
    const wrong = choices().find((b) => b.getAttribute('aria-label') === 'дорівнює')!;
    click(wrong);
    expect(wrong.classList).toContain('missed');
    expect(wrong.getAttribute('aria-label')).toBe('дорівнює, спробуй ще раз');
    const right = choices().find((b) => b.getAttribute('aria-label')?.startsWith('менше'))!;
    click(right);
    expect(right.classList).toContain('right');
    expect(right.getAttribute('aria-label')).toBe('менше, правильно');
  });

  it('finishing the last task plays the finish cue and shows stars by «Готово!»', () => {
    const { click, byText, root, fixture } = start([number]);
    click(byText('3'));
    expect(cues.done).not.toHaveBeenCalled();
    click(root.querySelector<HTMLButtonElement>('.feedback button')!);
    expect(cues.done).toHaveBeenCalledTimes(1);
    expect(root.querySelector('h1')!.textContent).toContain('Готово!');
    expect(root.querySelector('h1 app-feedback-burst')).toBeTruthy();
    expect(fixture.componentInstance['step']()).toBe(1);
  });

  it('has a sound button with a pressed state; it plays a sample when switched on', () => {
    const { click, root } = start([number]);
    const toggle = Array.from(root.querySelectorAll('button')).find((b) =>
      /Звук/.test(b.getAttribute('aria-label') ?? b.textContent!),
    ) as HTMLButtonElement;
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    click(toggle);
    expect(cues.setEnabled).toHaveBeenCalledTimes(1);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(cues.sample).not.toHaveBeenCalled();
    click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(cues.sample).toHaveBeenCalledTimes(1);
  });
});
