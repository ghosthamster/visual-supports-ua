import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADULT_CHALLENGE_GENERATOR,
  AdultExitDialog,
  generateAdultChallenge,
} from './adult-exit-dialog';

describe('AdultExitDialog', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('generates addition challenges in a child-resistant range', () => {
    for (const r of [0, 0.25, 0.5, 0.999]) {
      const challenge = generateAdultChallenge(() => r);
      expect(challenge.a).toBeGreaterThanOrEqual(4);
      expect(challenge.a).toBeLessThanOrEqual(9);
      expect(challenge.b).toBeGreaterThanOrEqual(3);
      expect(challenge.b).toBeLessThanOrEqual(9);
      expect(challenge.answer).toBe(challenge.a + challenge.b);
    }
  });

  function setup(a = 7, b = 5) {
    TestBed.configureTestingModule({
      imports: [AdultExitDialog],
      providers: [
        { provide: ADULT_CHALLENGE_GENERATOR, useValue: () => ({ a, b, answer: a + b }) },
      ],
    });
    const fixture = TestBed.createComponent(AdultExitDialog);
    fixture.detectChanges();
    const confirmed = vi.fn();
    fixture.componentInstance.confirmed.subscribe(confirmed);
    return {
      fixture,
      dialogCmp: fixture.componentInstance,
      el: fixture.nativeElement as HTMLElement,
      confirmed,
    };
  }

  it('rejects wrong and empty answers with an accessible alert and keeps the dialog open', () => {
    const { fixture, dialogCmp, el, confirmed } = setup(7, 5);
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    try {
      dialogCmp.open(opener);
      fixture.detectChanges();

      const dialog = el.querySelector<HTMLDialogElement>('dialog')!;
      const input = el.querySelector<HTMLInputElement>('input')!;
      const form = el.querySelector<HTMLFormElement>('form')!;

      expect(dialog.open).toBe(true);
      expect(el.textContent).toContain('Вихід для дорослого');
      expect(el.textContent).toContain('Скільки буде 7 + 5?');
      expect(document.activeElement).toBe(input);

      // Wrong answer
      input.value = '11';
      input.dispatchEvent(new Event('input'));
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      fixture.detectChanges();

      expect(dialog.open).toBe(true);
      expect(confirmed).not.toHaveBeenCalled();
      expect(el.querySelector('[role="alert"]')?.textContent).toContain('Неправильна відповідь');
      expect(input.getAttribute('aria-invalid')).toBe('true');

      // Empty answer
      input.value = '   ';
      input.dispatchEvent(new Event('input'));
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      fixture.detectChanges();

      expect(dialog.open).toBe(true);
      expect(confirmed).not.toHaveBeenCalled();
    } finally {
      opener.remove();
    }
  });

  it('closes only the dialog on Escape and restores focus without exiting', () => {
    const { fixture, dialogCmp, el, confirmed } = setup(6, 4);
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    try {
      opener.focus();
      dialogCmp.open(opener);
      fixture.detectChanges();

      const dialog = el.querySelector<HTMLDialogElement>('dialog')!;
      expect(dialog.open).toBe(true);

      dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
      fixture.detectChanges();

      expect(dialog.open).toBe(false);
      expect(confirmed).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(opener);
    } finally {
      opener.remove();
    }
  });

  it('closes on «Скасувати» and emits confirmed on the right answer', () => {
    const { fixture, dialogCmp, el, confirmed } = setup(8, 7);
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    try {
      dialogCmp.open(opener);
      fixture.detectChanges();

      const dialog = el.querySelector<HTMLDialogElement>('dialog')!;
      const cancelBtn = el.querySelector<HTMLButtonElement>('.adult-gate__btn--cancel')!;
      cancelBtn.click();
      fixture.detectChanges();

      expect(dialog.open).toBe(false);
      expect(confirmed).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(opener);

      // Reopen and submit the right answer
      dialogCmp.open(opener);
      fixture.detectChanges();
      const input = el.querySelector<HTMLInputElement>('input')!;
      const form = el.querySelector<HTMLFormElement>('form')!;
      input.value = '15';
      input.dispatchEvent(new Event('input'));
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      fixture.detectChanges();

      expect(dialog.open).toBe(false);
      expect(confirmed).toHaveBeenCalledTimes(1);
    } finally {
      opener.remove();
    }
  });
});
