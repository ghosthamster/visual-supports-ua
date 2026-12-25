import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Board } from '../../../core/models';
import { ScheduleBoard } from './schedule-board';

function makeScheduleBoard(count: number, overrides: Partial<Board['style']> = {}): Board {
  return {
    id: 'sched-1',
    type: 'schedule',
    title: 'Розклад',
    items: Array.from({ length: count }, (_, i) => ({
      symbolId: `sym:${i}`,
      done: i === 0,
    })),
    style: {
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'upper',
      fontFamily: "'Nunito', sans-serif",
      boardColor: '#edf7f1',
      highContrast: false,
      orientation: 'vertical',
      showDoneColumn: true,
      ...overrides,
    },
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('ScheduleBoard', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ScheduleBoard],
    }).compileComponents();
  });

  it('renders correct number of slots and optional done column', () => {
    const fixture = TestBed.createComponent(ScheduleBoard);
    fixture.componentRef.setInput('board', makeScheduleBoard(6));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('app-symbol-card').length).toBe(6);
    expect(el.querySelectorAll('.done-slot').length).toBe(6);
    expect(el.textContent).toContain('Готово');
  });

  it('renders horizontal pocket and print cut dividers between items', () => {
    const fixture = TestBed.createComponent(ScheduleBoard);
    fixture.componentRef.setInput(
      'board',
      makeScheduleBoard(4, { orientation: 'horizontal', showDoneColumn: true }),
    );
    fixture.componentRef.setInput('mode', 'print');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.done-pocket')).toBeTruthy();
    expect(el.querySelectorAll('.cut-divider').length).toBe(3);
  });

  it('gives only a recorded step a listen button in the full list, which does not tick it', () => {
    for (const orientation of ['vertical', 'horizontal'] as const) {
      const board = makeScheduleBoard(3, { orientation });
      const fixture = TestBed.createComponent(ScheduleBoard);
      const el = fixture.nativeElement as HTMLElement;
      const hear = vi.fn();
      const toggle = vi.fn();
      fixture.componentInstance.hear.subscribe(hear);
      fixture.componentInstance.toggleDone.subscribe(toggle);
      fixture.componentRef.setInput('mode', 'show');
      fixture.componentRef.setInput('board', board);
      fixture.detectChanges();
      expect(el.querySelector('.step-listen, .has-voice')).toBeNull();

      board.items[1].recordingId = 'clip';
      board.items[1].label = 'Їмо';
      fixture.componentRef.setInput('board', { ...board });
      fixture.detectChanges();
      const listen = el.querySelectorAll<HTMLButtonElement>('.step-listen');
      expect(listen).toHaveLength(1);
      expect(listen[0].getAttribute('aria-label')).toBe('Прослухати: Їмо');
      expect(hear).not.toHaveBeenCalled();
      listen[0].click();
      expect(hear).toHaveBeenCalledExactlyOnceWith(1);
      expect(toggle).not.toHaveBeenCalled();

      for (const mode of ['edit', 'print']) {
        fixture.componentRef.setInput('mode', mode);
        fixture.detectChanges();
        expect(el.querySelector('.step-listen, .has-voice')).toBeNull();
      }
    }
  });

  it('emits toggleDone when tapping a step in show mode', () => {
    const fixture = TestBed.createComponent(ScheduleBoard);
    const onToggle = vi.fn();
    fixture.componentInstance.toggleDone.subscribe(onToggle);
    fixture.componentRef.setInput('board', makeScheduleBoard(3));
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    const buttons = fixture.nativeElement.querySelectorAll('button.symbol-card');
    (buttons[2] as HTMLButtonElement).click();
    expect(onToggle).toHaveBeenCalledWith(2);
  });

  it('excludes empty slots from activation and numbers filled steps sequentially without gaps', () => {
    const board = makeScheduleBoard(4);
    board.items[0] = { symbolId: null, done: false };
    board.items[1] = { symbolId: 'sym:1', done: false };
    board.items[2] = { symbolId: null, done: true };
    board.items[3] = { symbolId: 'sym:3', done: false };

    const fixture = TestBed.createComponent(ScheduleBoard);
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.progress-badge')?.textContent?.trim()).toBe('Готово: 0 / 2');
    expect(el.querySelectorAll('button.symbol-card').length).toBe(2);
    expect(el.querySelectorAll('button.done-slot-btn').length).toBe(2);

    // Vertical show mode step numbers must be 1, 2 (not 2, 4).
    const verticalNums = Array.from(el.querySelectorAll('.step-index')).map((n) =>
      n.textContent?.trim(),
    );
    expect(verticalNums).toEqual(['1', '2']);

    // Horizontal show mode step numbers must also be 1, 2.
    fixture.componentRef.setInput('board', {
      ...board,
      style: { ...board.style, orientation: 'horizontal' },
    });
    fixture.detectChanges();
    const horizNums = Array.from(el.querySelectorAll('.step-index')).map((n) =>
      n.textContent?.trim(),
    );
    expect(horizNums).toEqual(['1', '2']);

    // nowNext strip step numbers must also be 1, 2.
    fixture.componentRef.setInput('board', {
      ...board,
      style: { ...board.style, showMode: 'nowNext' },
    });
    fixture.detectChanges();
    const stripNums = Array.from(el.querySelectorAll('.strip-dot-marker')).map((n) =>
      n.textContent?.trim(),
    );
    expect(stripNums).toEqual(['1', '2']);
  });

  it('numbers only the steps to do in the editor and in print, as on the screen of the child', () => {
    const board = makeScheduleBoard(5);
    board.items[0] = { symbolId: null, done: false };
    board.items[2] = { ...board.items[2], cancelled: true };
    const fixture = TestBed.createComponent(ScheduleBoard);
    for (const mode of ['edit', 'print'] as const) {
      for (const orientation of ['vertical', 'horizontal'] as const) {
        fixture.componentRef.setInput('mode', mode);
        fixture.componentRef.setInput('board', {
          ...board,
          style: { ...board.style, orientation },
        });
        fixture.detectChanges();
        const numbers = [...fixture.nativeElement.querySelectorAll('.step-index')];
        expect(numbers.map((n) => n.textContent.trim())).toEqual(['', '1', '–', '2', '3']);
        expect(numbers.map((n) => n.classList.contains('is-blank'))).toEqual([
          true,
          false,
          false,
          false,
          false,
        ]);
      }
    }
  });

  it('supports "nowNext" focus mode, celebrates on transition, and emits single resetAll', () => {
    const board = makeScheduleBoard(4, { showMode: 'nowNext' });
    // item 0 is done, item 1 is current ("Зараз"), item 2 is next ("Далі"), item 3 is upcoming.
    const fixture = TestBed.createComponent(ScheduleBoard);
    const toggled: number[] = [];
    const onResetAll = vi.fn();
    fixture.componentInstance.toggleDone.subscribe((idx) => toggled.push(idx));
    fixture.componentInstance.resetAll.subscribe(onResetAll);
    fixture.componentRef.setInput('board', board);
    fixture.componentRef.setInput('symbolLabels', {
      'sym:0': 'Читати',
      'sym:1': 'Малювати',
      'sym:2': 'Туалет',
      'sym:3': 'Їсти',
    });
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.now-next-stage')).toBeTruthy();
    expect(el.querySelector('.now-next-slot--now')?.textContent).toContain('Зараз');
    expect(el.querySelector('.now-next-slot--now')?.textContent).toContain('МАЛЮВАТИ');
    expect(el.querySelector('.now-next-slot--next')?.textContent).toContain('Далі');
    expect(el.querySelector('.now-next-slot--next')?.textContent).toContain('ТУАЛЕТ');

    // Tapping the current "Зараз" card emits toggleDone(1).
    const nowCardBtn = el.querySelector(
      '.now-next-slot--now button.symbol-card',
    ) as HTMLButtonElement;
    nowCardBtn.click();
    expect(toggled).toEqual([1]);

    // When all filled items become done, celebration overlay appears and resets via single resetAll.
    const finishedBoard: Board = {
      ...board,
      items: board.items.map((item) => ({ ...item, done: true })),
    };
    fixture.componentRef.setInput('board', finishedBoard);
    fixture.detectChanges();

    const celebration = el.querySelector('.celebration-overlay') as HTMLElement;
    expect(celebration).toBeTruthy();
    expect(celebration.textContent).toContain('Усе зроблено! Молодець!');

    toggled.length = 0;
    (celebration.querySelector('.celebration-reset-btn') as HTMLButtonElement).click();
    expect(onResetAll).toHaveBeenCalledTimes(1);
    expect(toggled).toEqual([]);
  });

  it('shows the child nothing for an empty nowNext schedule and avoids celebration on already-complete open', () => {
    const emptyBoard = makeScheduleBoard(3, { showMode: 'nowNext' });
    emptyBoard.items = emptyBoard.items.map(() => ({ symbolId: null, done: false }));

    const fixture = TestBed.createComponent(ScheduleBoard);
    fixture.componentRef.setInput('board', emptyBoard);
    fixture.componentRef.setInput('mode', 'show');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-schedule-now-next')!.textContent!.trim()).toBe('');

    // Opening a different already-complete schedule must NOT show celebration overlay, only reset button.
    const alreadyDone: Board = {
      ...makeScheduleBoard(2, { showMode: 'nowNext' }),
      id: 'sched-done',
      items: [
        { symbolId: 'sym:0', done: true },
        { symbolId: 'sym:1', done: true },
      ],
    };
    const onResetAll = vi.fn();
    fixture.componentInstance.resetAll.subscribe(onResetAll);
    fixture.componentRef.setInput('board', alreadyDone);
    fixture.detectChanges();

    expect(el.querySelector('.celebration-overlay')).toBeNull();
    const resetBtn = el.querySelector('.board-finished-btn') as HTMLButtonElement;
    expect(resetBtn).toBeTruthy();
    resetBtn.click();
    expect(onResetAll).toHaveBeenCalledTimes(1);
  });

  describe('«По одному кроку»', () => {
    function open(overrides: Partial<Board['style']> = {}, count = 3) {
      const fixture = TestBed.createComponent(ScheduleBoard);
      const toggled: number[] = [];
      fixture.componentInstance.toggleDone.subscribe((i) => toggled.push(i));
      const board = makeScheduleBoard(count, { showMode: 'step', ...overrides });
      board.items[0].done = false;
      fixture.componentRef.setInput('board', board);
      fixture.componentRef.setInput('mode', 'show');
      fixture.detectChanges();
      return { fixture, toggled, el: fixture.nativeElement as HTMLElement };
    }

    it('shows one step at a time with its progress, and no ticking by tapping the card', () => {
      const { el, toggled } = open();
      expect(el.querySelector('app-schedule-step-mode')).toBeTruthy();
      expect(el.querySelector('.now-next-stage')).toBeNull();
      expect(el.querySelector('.step-progress-label')?.textContent?.trim()).toBe('Крок 1 з 3');
      expect(el.querySelectorAll('app-symbol-card')).toHaveLength(1);
      expect(el.querySelector('.progress-badge')).toBeNull();
      expect(el.querySelector('.board-finished-bar')).toBeNull();
      expect(toggled).toEqual([]);
    });

    it('«Готово, далі» ticks the step through the usual toggleDone output', () => {
      const { el, toggled } = open();
      const next = Array.from(el.querySelectorAll<HTMLButtonElement>('button.step-btn')).find((b) =>
        b.textContent?.includes('Готово, далі'),
      )!;
      next.click();
      expect(toggled).toEqual([0]);
    });

    it('is ignored outside show mode, where the full schedule is drawn', () => {
      const fixture = TestBed.createComponent(ScheduleBoard);
      fixture.componentRef.setInput('board', makeScheduleBoard(3, { showMode: 'step' }));
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('app-schedule-step-mode')).toBeNull();
      expect(el.querySelectorAll('app-symbol-card')).toHaveLength(3);
    });

    it('celebrates when the last step is done, reusing the shared overlay', () => {
      const { fixture, el } = open({}, 2);
      const board = fixture.componentInstance['board']();
      fixture.componentRef.setInput('board', {
        ...board,
        items: board.items.map((item) => ({ ...item, done: true })),
      });
      fixture.detectChanges();
      expect(el.querySelector('.celebration-overlay')?.textContent).toContain(
        'Усе зроблено! Молодець!',
      );
    });
  });

  describe('with a changed plan', () => {
    function show(style: Partial<Board['style']>, items?: Board['items']) {
      const fixture = TestBed.createComponent(ScheduleBoard);
      const board = makeScheduleBoard(4, style);
      board.items = items ?? [
        { symbolId: 'a', done: true },
        { symbolId: 'b', done: false, cancelled: true },
        { symbolId: 'c', done: false, replaces: true },
        { symbolId: 'd', done: false },
      ];
      fixture.componentRef.setInput('board', board);
      fixture.componentRef.setInput('symbolLabels', {
        a: 'Коло',
        b: 'Прогулянка',
        c: 'Кіно',
        d: 'Обід',
      });
      fixture.componentRef.setInput('mode', 'show');
      const toggled: number[] = [];
      fixture.componentInstance.toggleDone.subscribe((index) => toggled.push(index));
      fixture.detectChanges();
      return { el: fixture.nativeElement as HTMLElement, toggled };
    }
    const names = (el: HTMLElement) =>
      [...el.querySelectorAll('button.symbol-card')].map((b) => b.getAttribute('aria-label'));

    it.each(['vertical', 'horizontal'] as const)(
      'crosses the step out in the %s list, without a button',
      (orientation) => {
        const { el, toggled } = show({ orientation });
        expect(el.querySelectorAll('app-symbol-card').length).toBe(4);
        expect(el.querySelectorAll('app-cancel-mark').length).toBe(1);
        expect(
          el.querySelector('.is-cancelled')?.closest('li')?.textContent?.toUpperCase(),
        ).toContain('СКАСОВАНО');
        expect(names(el).length).toBe(3);
        expect(names(el)[1]).toContain('Замість «Прогулянка» буде «Кіно»');
        expect(el.querySelector('.progress-badge')?.textContent).toContain('1 / 3');
        const buttons = [...el.querySelectorAll<HTMLButtonElement>('.done-slot-btn')];
        expect(buttons.length).toBe(orientation === 'vertical' ? 3 : 0);
        el.querySelectorAll<HTMLElement>('.symbol-card.is-cancelled')[0].click();
        expect(toggled).toEqual([]);
      },
    );

    it('skips it in «Зараз і далі», and says what is instead of what', () => {
      const { el } = show({ showMode: 'nowNext' });
      expect(names(el).length).toBe(2);
      expect(names(el)[0]).toMatch(/^Кіно,/);
      expect(names(el)[1]).toContain('Обід');
      expect(el.querySelector('app-plan-change-note')?.textContent).toContain(
        'Замість «Прогулянка» буде «Кіно»',
      );
      expect(el.querySelector('.strip-dot.is-cancelled')?.textContent).toContain('Скасовано');
    });

    it('says in «Зараз і далі» once for each of two replaced steps', () => {
      const { el } = show({ showMode: 'nowNext' }, [
        { symbolId: 'b', done: false, cancelled: true },
        { symbolId: 'c', done: false, replaces: true },
        { symbolId: 'a', done: false, cancelled: true },
        { symbolId: 'd', done: false, replaces: true },
      ]);
      expect(el.querySelectorAll('app-plan-change-note').length).toBe(1);
      expect(names(el)[0]).toMatch(/^Кіно,/);
      expect(names(el)[1]).toMatch(/^Замість «Коло» буде «Обід»/);
    });

    it('skips it in «По одному кроку», and tells of it before the next step', () => {
      const { el } = show({ showMode: 'step' });
      expect(el.querySelector('.step-progress-label')?.textContent).toContain(
        'Крок 2 з 3: Замість «Прогулянка» буде «Кіно»',
      );
      expect(el.querySelectorAll('app-plan-change-note').length).toBe(1);
      const last = show({ showMode: 'step' }, [
        { symbolId: 'a', done: true },
        { symbolId: 'd', done: false },
        { symbolId: 'b', done: false, cancelled: true },
      ]).el;
      expect(last.querySelector('app-plan-change-note')?.textContent).toContain(
        'Скасовано: Прогулянка',
      );
    });

    it.each(['all', 'nowNext', 'step'] as const)(
      'does not celebrate when the last open step is cancelled (%s), only when it is done',
      (showMode) => {
        const fixture = TestBed.createComponent(ScheduleBoard);
        const board = makeScheduleBoard(2, { showMode });
        const set = (...items: Board['items']) => {
          fixture.componentRef.setInput('board', { ...board, items });
          fixture.detectChanges();
          fixture.detectChanges();
        };
        const party = () => fixture.nativeElement.querySelector('app-board-celebration');
        fixture.componentRef.setInput('mode', 'show');
        const [a, b] = [
          { symbolId: 'a', done: true },
          { symbolId: 'b', done: false },
        ];
        set(a, b);
        set(a, { ...b, cancelled: true });
        expect(party()).toBeNull();
        expect(fixture.nativeElement.textContent).toContain('Ще раз');
        set(a, b);
        set(a, { ...b, done: true });
        expect(party()).not.toBeNull();
      },
    );

    it('shows the list when every step is cancelled', () => {
      const { el } = show({ showMode: 'nowNext' }, [
        { symbolId: 'a', done: false, cancelled: true },
        { symbolId: 'b', done: false, cancelled: true },
      ]);
      expect(el.querySelectorAll('app-cancel-mark').length).toBe(2);
      expect(el.querySelector('.progress-badge')).toBeNull();
      expect(el.querySelector('app-board-celebration')).toBeNull();
    });
  });
});
