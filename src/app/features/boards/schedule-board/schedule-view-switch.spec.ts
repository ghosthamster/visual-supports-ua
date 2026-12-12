import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ScheduleShowMode } from '../../../core/models';
import { ScheduleViewSwitch } from './schedule-view-switch';

describe('ScheduleViewSwitch', () => {
  let fixture: ComponentFixture<ScheduleViewSwitch>;
  let el: HTMLElement;
  let chosen: ScheduleShowMode[];

  const trigger = () => el.querySelector<HTMLButtonElement>('.trigger')!;
  const options = () => Array.from(el.querySelectorAll<HTMLButtonElement>('.panel .option'));
  const open = () => {
    trigger().click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ScheduleViewSwitch] });
    fixture = TestBed.createComponent(ScheduleViewSwitch);
    el = fixture.nativeElement;
    chosen = [];
    fixture.componentInstance.modeChange.subscribe((m) => chosen.push(m));
    fixture.componentRef.setInput('current', 'step');
    fixture.detectChanges();
  });

  it('is one round button that names the current view and keeps the list closed', () => {
    expect(trigger().getAttribute('aria-label')).toBe('Вигляд розкладу: По одному кроку');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('.panel')).toBeNull();
  });

  it('lists the three views, marking the current one', () => {
    open();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(options().map((b) => b.textContent?.trim())).toEqual([
      'Усі кроки',
      'Зараз і далі',
      'По одному кроку',
    ]);
    expect(options().map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'true',
    ]);
  });

  it('emits the chosen view and closes the list, returning focus to the button', () => {
    open();
    options()[1].click();
    fixture.detectChanges();
    expect(chosen).toEqual(['nowNext']);
    expect(el.querySelector('.panel')).toBeNull();
  });

  it('does not emit when the current view is chosen again', () => {
    open();
    options()[2].click();
    fixture.detectChanges();
    expect(chosen).toEqual([]);
    expect(el.querySelector('.panel')).toBeNull();
  });

  it('closes with Escape without letting show mode exit, and with a tap outside', () => {
    open();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    options()[0].dispatchEvent(escape);
    fixture.detectChanges();
    expect(escape.defaultPrevented).toBe(true);
    expect(el.querySelector('.panel')).toBeNull();

    // Escape with the list closed is left to show mode (it exits).
    const second = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    trigger().dispatchEvent(second);
    expect(second.defaultPrevented).toBe(false);

    open();
    el.querySelector('.panel')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('.panel')).not.toBeNull();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('.panel')).toBeNull();
  });

  it('closes with Escape pressed anywhere, even when focus left the panel', () => {
    open();
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    let reached = false;
    const spy = () => (reached = true);
    document.addEventListener('keydown', spy);
    try {
      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      outside.dispatchEvent(escape);
      fixture.detectChanges();
      expect(escape.defaultPrevented).toBe(true);
      // Nothing after the switch (such as the dialog's own handling) sees this Escape.
      expect(reached).toBe(false);
      expect(el.querySelector('.panel')).toBeNull();
      expect(document.activeElement).toBe(trigger());
    } finally {
      document.removeEventListener('keydown', spy);
      outside.remove();
    }

    // Closed again: Escape passes straight through to show mode.
    const again = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(again);
    expect(again.defaultPrevented).toBe(false);
  });

  it('points aria-controls at the list only while it exists', () => {
    expect(trigger().hasAttribute('aria-controls')).toBe(false);
    open();
    const id = trigger().getAttribute('aria-controls');
    expect(id).toBeTruthy();
    expect(el.querySelector(`#${id}`)).toBe(el.querySelector('.panel'));
    trigger().click();
    fixture.detectChanges();
    expect(trigger().hasAttribute('aria-controls')).toBe(false);
  });

  it('returns focus to the button after a choice', () => {
    open();
    options()[1].click();
    expect(document.activeElement).toBe(trigger());
  });
});
