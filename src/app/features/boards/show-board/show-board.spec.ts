import { Component, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShowSoundService } from '../show-sound.service';
import { SHOW_EXIT_ASSISTIVE_MS, SHOW_EXIT_HOLD_MS, ShowBoard } from './show-board';

describe('ShowBoard', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ShowBoard],
    }).compileComponents();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('requires a 1s long-press or double-tap to exit, prevents contextmenu, and mentions Esc / Enter in hint', async () => {
    vi.useFakeTimers();
    const doc = TestBed.inject(DOCUMENT);
    const opener = doc.createElement('button');
    opener.textContent = 'Open';
    doc.body.appendChild(opener);
    opener.focus();

    const fixture = TestBed.createComponent(ShowBoard);
    const onExit = vi.fn();
    fixture.componentInstance.exit.subscribe(onExit);
    fixture.componentRef.setInput('title', 'Спочатку — Потім');
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('dialog.show-dialog') as HTMLDialogElement;
    expect(dialog).toBeTruthy();
    expect(dialog.hasAttribute('open')).toBe(true);

    const exitBtn = fixture.nativeElement.querySelector(
      'button.show-btn--exit',
    ) as HTMLButtonElement;
    expect(exitBtn).toBeTruthy();
    // Never on the exit: two presses of a child's switch would leave.
    expect(doc.activeElement).toBe(fixture.nativeElement.querySelector('.show-content'));

    // Long-press touch contextmenu must be prevented on corner buttons.
    const ctxEvent = new MouseEvent('contextmenu', { cancelable: true });
    exitBtn.dispatchEvent(ctxEvent);
    expect(ctxEvent.defaultPrevented).toBe(true);

    // Single quick tap must NOT exit and must reveal the Ukrainian hint including Esc / Enter.
    exitBtn.dispatchEvent(new MouseEvent('click', { detail: 1 }));
    fixture.detectChanges();
    expect(onExit).not.toHaveBeenCalled();
    const hint = fixture.nativeElement.querySelector('.exit-hint') as HTMLElement;
    expect(hint.textContent?.trim()).toContain('Утримуйте, щоб вийти');
    expect(hint.textContent).toContain('Esc');
    expect(hint.textContent).toContain('Enter');
    expect(hint.classList.contains('is-visible')).toBe(true);

    // Short press (< 1s) cancelled on pointerup must NOT exit.
    exitBtn.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(600);
    exitBtn.dispatchEvent(new Event('pointerup'));
    vi.advanceTimersByTime(600);
    fixture.detectChanges();
    expect(onExit).not.toHaveBeenCalled();

    // Holding for 1s MUST exit and restore focus to opener.
    exitBtn.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(SHOW_EXIT_HOLD_MS);
    await Promise.resolve();
    fixture.detectChanges();
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(doc.activeElement).toBe(opener);

    opener.remove();
  });

  it('keeps the dialog open on exit when closeOnExit is false, so a cancelled navigation is not blank', async () => {
    const fixture = TestBed.createComponent(ShowBoard);
    const onExit = vi.fn();
    fixture.componentInstance.exit.subscribe(onExit);
    fixture.componentRef.setInput('closeOnExit', false);
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('dialog.show-dialog') as HTMLDialogElement;
    const exitBtn = fixture.nativeElement.querySelector(
      'button.show-btn--exit',
    ) as HTMLButtonElement;
    exitBtn.click();
    exitBtn.click();
    await fixture.whenStable();
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(dialog.hasAttribute('open')).toBe(true);
    fixture.destroy();
    expect(dialog.hasAttribute('open')).toBe(false);
  });

  it('exits on double-tap within 450ms and keeps soft sound OFF by default', async () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(ShowBoard);
    const onExit = vi.fn();
    fixture.componentInstance.exit.subscribe(onExit);
    fixture.detectChanges();

    const soundBtn = fixture.nativeElement.querySelector(
      'button.corner-btn--sound',
    ) as HTMLButtonElement;
    expect(soundBtn).toBeTruthy();
    expect(soundBtn.getAttribute('aria-pressed')).toBe('false');

    soundBtn.click();
    fixture.detectChanges();
    expect(soundBtn.getAttribute('aria-pressed')).toBe('true');

    const exitBtn = fixture.nativeElement.querySelector(
      'button.show-btn--exit',
    ) as HTMLButtonElement;
    exitBtn.click();
    vi.advanceTimersByTime(200);
    exitBtn.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(onExit).toHaveBeenCalledTimes(1);
  });

  describe('without holding', () => {
    function setup() {
      vi.useFakeTimers();
      const fixture = TestBed.createComponent(ShowBoard);
      const onExit = vi.fn();
      fixture.componentInstance.exit.subscribe(onExit);
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      const button = root.querySelector<HTMLButtonElement>('.show-btn--exit')!;
      const hint = () => {
        fixture.detectChanges();
        return root.querySelector('.exit-hint')!.textContent!.trim();
      };
      const finger = () => button.dispatchEvent(new MouseEvent('click', { detail: 1 }));
      return { button, finger, hint, onExit };
    }

    it('a key, a switch or a screen reader leaves with a second press within 8 s', () => {
      const { button, hint, onExit } = setup();
      button.click();
      expect(hint()).toBe('Натисніть ще раз, щоб вийти');
      vi.advanceTimersByTime(SHOW_EXIT_ASSISTIVE_MS + 1);
      expect(hint()).toContain('Утримуйте, щоб вийти');
      button.click();
      expect(onExit).not.toHaveBeenCalled();
      // Some screen readers send a pointer press before the click.
      vi.advanceTimersByTime(3000);
      button.dispatchEvent(new Event('pointerdown'));
      button.dispatchEvent(new Event('pointerup'));
      button.click();
      expect(onExit).toHaveBeenCalledTimes(1);
    });

    it('slow taps of a finger never leave, not even after a key press', () => {
      const { button, finger, onExit } = setup();
      button.click();
      vi.advanceTimersByTime(1200);
      finger();
      vi.advanceTimersByTime(1200);
      finger();
      expect(onExit).not.toHaveBeenCalled();
    });
  });

  it('hides the corner sound button when the host owns the sound setting', () => {
    const fixture = TestBed.createComponent(ShowBoard);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button.corner-btn--sound')).toBeTruthy();
    fixture.componentRef.setInput('soundToggle', false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button.corner-btn--sound')).toBeNull();
  });

  it('lets a host own the feedback sounds: its state, its label, its change event', () => {
    const fixture = TestBed.createComponent(ShowBoard);
    const changes: boolean[] = [];
    fixture.componentInstance.cuesEnabledChange.subscribe((value) => changes.push(value));
    fixture.componentRef.setInput('cuesEnabled', true);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('button.corner-btn--sound') as HTMLElement;
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Звукові сигнали');
    button.click();
    expect(changes).toEqual([false]);
    // The board's own chime is untouched.
    expect(fixture.componentInstance['sound'].enabled()).toBe(false);
    fixture.componentRef.setInput('cuesEnabled', false);
    fixture.detectChanges();
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('Звукові сигнали');
  });

  it('reuses a parent ShowSoundService when provided instead of shadowing it', () => {
    @Component({
      selector: 'app-test-sound-child',
      template: '',
    })
    class ChildProbe {
      readonly sound = inject(ShowSoundService);
    }

    @Component({
      imports: [ShowBoard, ChildProbe],
      providers: [ShowSoundService],
      template: `
        @if (open) {
          <app-show-board [soundToggle]="false">
            <app-test-sound-child />
          </app-show-board>
        }
      `,
    })
    class HostWithSound {
      open = true;
      readonly sound = inject(ShowSoundService);
    }

    const destroySpy = vi.spyOn(ShowSoundService.prototype, 'ngOnDestroy');
    const fixture = TestBed.createComponent(HostWithSound);
    fixture.componentInstance.sound.setEnabled(true);
    fixture.detectChanges();

    const child = fixture.debugElement.children[0].children[0].componentInstance as ChildProbe;
    expect(child.sound).toBe(fixture.componentInstance.sound);
    expect(child.sound.enabled()).toBe(true);

    // Unmounting ShowBoard must not destroy the host-owned service.
    fixture.componentInstance.open = false;
    fixture.detectChanges();
    expect(destroySpy).not.toHaveBeenCalled();

    // Destroying the host destroys its provided service once.
    fixture.destroy();
    expect(destroySpy).toHaveBeenCalledTimes(1);
    destroySpy.mockRestore();
  });

  it('guards corner reset button with the same 1s long-press or double-tap', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(ShowBoard);
    const onReset = vi.fn();
    fixture.componentInstance.resetBoard.subscribe(onReset);
    fixture.componentRef.setInput('showReset', true);
    fixture.detectChanges();

    const resetBtn = fixture.nativeElement.querySelector(
      'button.corner-btn--reset',
    ) as HTMLButtonElement;
    expect(resetBtn).toBeTruthy();

    // Single tap does not reset and shows hint.
    resetBtn.click();
    fixture.detectChanges();
    expect(onReset).not.toHaveBeenCalled();
    expect(
      fixture.nativeElement.querySelector('.reset-hint')?.classList.contains('is-visible'),
    ).toBe(true);

    // 1s long-press resets once.
    resetBtn.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(SHOW_EXIT_HOLD_MS);
    fixture.detectChanges();
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  describe('stale hold-completion marker', () => {
    function setup() {
      vi.useFakeTimers();
      const fixture = TestBed.createComponent(ShowBoard);
      const onReset = vi.fn();
      fixture.componentInstance.resetBoard.subscribe(onReset);
      fixture.componentRef.setInput('showReset', true);
      fixture.detectChanges();
      const resetBtn = fixture.nativeElement.querySelector(
        'button.corner-btn--reset',
      ) as HTMLButtonElement;
      // Complete a 1s hold; the reset action fires once.
      resetBtn.dispatchEvent(new Event('pointerdown'));
      vi.advanceTimersByTime(SHOW_EXIT_HOLD_MS);
      expect(onReset).toHaveBeenCalledTimes(1);
      return { fixture, resetBtn, onReset };
    }

    it('accepts a keyboard double activation on a new reset button after a hold', () => {
      const { fixture, onReset } = setup();
      fixture.componentRef.setInput('showReset', false);
      fixture.detectChanges();
      fixture.componentRef.setInput('showReset', true);
      fixture.detectChanges();
      const next = fixture.nativeElement.querySelector('.corner-btn--reset') as HTMLButtonElement;
      next.click();
      next.click();
      expect(onReset).toHaveBeenCalledTimes(2);
    });

    it('swallows the click that trails a completed hold', () => {
      const { resetBtn, onReset } = setup();
      resetBtn.dispatchEvent(new Event('pointerup'));
      resetBtn.click(); // swallowed
      resetBtn.click(); // first real tap: only primes the double-tap
      expect(onReset).toHaveBeenCalledTimes(1);
    });

    it('does not swallow the next tap after the finger leaves the button while still held', () => {
      const { resetBtn, onReset } = setup();
      resetBtn.dispatchEvent(new Event('pointerleave'));
      resetBtn.dispatchEvent(new Event('pointerup'));
      resetBtn.click();
      resetBtn.click();
      expect(onReset).toHaveBeenCalledTimes(2);
    });

    it('does not swallow the next tap after pointercancel', () => {
      const { resetBtn, onReset } = setup();
      resetBtn.dispatchEvent(new Event('pointercancel'));
      resetBtn.click();
      resetBtn.click();
      expect(onReset).toHaveBeenCalledTimes(2);
    });

    it('expires the marker on a timer when no click follows pointerup', () => {
      const { resetBtn, onReset } = setup();
      resetBtn.dispatchEvent(new Event('pointerup'));
      vi.advanceTimersByTime(1000);
      resetBtn.click();
      resetBtn.click();
      expect(onReset).toHaveBeenCalledTimes(2);
    });
  });

  it('cancels a pending reset if its button disappears before the hold finishes', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(ShowBoard);
    const onReset = vi.fn();
    fixture.componentInstance.resetBoard.subscribe(onReset);
    fixture.componentRef.setInput('showReset', true);
    fixture.detectChanges();
    const reset = fixture.nativeElement.querySelector('.corner-btn--reset') as HTMLButtonElement;
    reset.dispatchEvent(new Event('pointerdown'));
    // A second input clears the last selection, then makes a new one.
    fixture.componentRef.setInput('showReset', false);
    fixture.detectChanges();
    fixture.componentRef.setInput('showReset', true);
    fixture.detectChanges();
    vi.advanceTimersByTime(SHOW_EXIT_HOLD_MS);
    expect(onReset).not.toHaveBeenCalled();
  });

  it('moves focus to the start when keyboard reset fires from the reset button', () => {
    vi.useFakeTimers();
    const doc = TestBed.inject(DOCUMENT);
    const fixture = TestBed.createComponent(ShowBoard);
    fixture.componentRef.setInput('showReset', true);
    fixture.detectChanges();

    const resetBtn = fixture.nativeElement.querySelector(
      'button.corner-btn--reset',
    ) as HTMLButtonElement;
    fixture.componentInstance.resetBoard.subscribe(() => {
      // Mirrors the editor page: nothing left to reset, so the reset button unmounts.
      fixture.componentRef.setInput('showReset', false);
      fixture.detectChanges();
    });

    resetBtn.focus();
    expect(doc.activeElement).toBe(resetBtn);
    resetBtn.click();
    resetBtn.click(); // double Enter/tap
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('button.corner-btn--reset')).toBeNull();
    expect(doc.activeElement).toBe(fixture.nativeElement.querySelector('.show-content'));
  });

  describe('the place the child starts from', () => {
    @Component({
      imports: [ShowBoard],
      template: `
        <app-show-board>
          <h1>Гра</h1>
          @if (finished()) {
            <button class="again" (click)="finished.set(false)">Ще раз</button>
          } @else {
            <div data-start>
              <button aria-pressed="true">1</button><button aria-pressed="false">2</button>
            </div>
          }
        </app-show-board>
      `,
    })
    class Host {
      readonly finished = signal(false);
    }

    const open = async (finished: boolean) => {
      const fixture = TestBed.createComponent(Host);
      fixture.componentInstance.finished.set(finished);
      await fixture.whenStable();
      return fixture.nativeElement as HTMLElement;
    };

    it('is the first open card', async () => {
      await open(false);
      expect(document.activeElement?.textContent).toBe('2');
    });

    it('is the heading, not a button that starts anew or a card out of sight', async () => {
      await open(true);
      expect(document.activeElement?.localName).toBe('h1');
      vi.spyOn(HTMLButtonElement.prototype, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 5000, 10, 10),
      );
      await open(false);
      expect(document.activeElement?.localName).toBe('div');
    });

    it('gets the focus back when the pressed button goes away', async () => {
      const root = await open(true);
      const again = root.querySelector<HTMLElement>('.again')!;
      again.focus();
      again.click();
      await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('2'));
    });
  });

  it('reacts live to prefers-reduced-motion changes and gives a non-animated stepped hold cue', () => {
    vi.useFakeTimers();
    const doc = TestBed.inject(DOCUMENT);
    const win = doc.defaultView!;
    const originalMatchMedia = win.matchMedia;
    let changeHandler: ((e: MediaQueryListEvent) => void) | null = null;
    const mql = {
      matches: false,
      addEventListener: vi.fn((_ev: string, cb: (e: MediaQueryListEvent) => void) => {
        changeHandler = cb;
      }),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(win, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue(mql),
    });

    try {
      const fixture = TestBed.createComponent(ShowBoard);
      fixture.detectChanges();
      const stage = fixture.nativeElement.querySelector('.show-stage') as HTMLElement;
      expect(stage.classList.contains('is-reduced-motion')).toBe(false);

      // Live media query change flips reduced motion on.
      changeHandler!({ matches: true } as MediaQueryListEvent);
      fixture.detectChanges();
      expect(stage.classList.contains('is-reduced-motion')).toBe(true);

      // Holding exit under reduced motion updates stepped progress cue without CSS animation.
      const exitBtn = fixture.nativeElement.querySelector(
        'button.show-btn--exit',
      ) as HTMLButtonElement;
      const hint = fixture.nativeElement.querySelector('.exit-hint') as HTMLElement;
      exitBtn.dispatchEvent(new Event('pointerdown'));
      fixture.detectChanges();
      expect(hint.textContent).toContain('1/3');

      vi.advanceTimersByTime(340);
      fixture.detectChanges();
      expect(hint.textContent).toContain('2/3');

      exitBtn.dispatchEvent(new Event('pointerup'));
      fixture.destroy();
      expect(mql.removeEventListener).toHaveBeenCalled();
    } finally {
      Object.defineProperty(win, 'matchMedia', {
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });

  it('only exits fullscreen when document.fullscreenElement is its own stage element', async () => {
    const doc = TestBed.inject(DOCUMENT);
    const externalEl = doc.createElement('div');
    doc.body.appendChild(externalEl);

    const exitFullscreenSpy = vi.fn().mockResolvedValue(undefined);
    const originalFullscreenDesc = Object.getOwnPropertyDescriptor(doc, 'fullscreenElement');
    const originalExitDesc = Object.getOwnPropertyDescriptor(doc, 'exitFullscreen');

    let currentFs: Element | null = externalEl;
    Object.defineProperty(doc, 'fullscreenElement', {
      configurable: true,
      get: () => currentFs,
    });
    Object.defineProperty(doc, 'exitFullscreen', {
      configurable: true,
      value: exitFullscreenSpy,
    });

    try {
      const fixture = TestBed.createComponent(ShowBoard);
      fixture.componentRef.setInput('title', 'Дошка');
      fixture.detectChanges();

      // Double-tapping exit while an UNRELATED element is fullscreen must NOT call exitFullscreen.
      const exitBtn = fixture.nativeElement.querySelector(
        'button.show-btn--exit',
      ) as HTMLButtonElement;
      exitBtn.click();
      exitBtn.click();
      await fixture.whenStable();
      expect(exitFullscreenSpy).not.toHaveBeenCalled();

      // Destroying while an UNRELATED element is fullscreen must NOT call exitFullscreen.
      fixture.destroy();
      expect(exitFullscreenSpy).not.toHaveBeenCalled();

      // Now mount a fresh ShowBoard and make ITS OWN stage the fullscreenElement.
      const fixture2 = TestBed.createComponent(ShowBoard);
      fixture2.componentRef.setInput('title', 'Дошка 2');
      fixture2.detectChanges();
      const stageEl = fixture2.nativeElement.querySelector('.show-stage') as HTMLElement;
      currentFs = stageEl;

      const exitBtn2 = fixture2.nativeElement.querySelector(
        'button.show-btn--exit',
      ) as HTMLButtonElement;
      exitBtn2.click();
      exitBtn2.click();
      await fixture2.whenStable();
      expect(exitFullscreenSpy).toHaveBeenCalledTimes(1);

      fixture2.destroy();
    } finally {
      if (originalFullscreenDesc) {
        Object.defineProperty(doc, 'fullscreenElement', originalFullscreenDesc);
      } else {
        delete (doc as unknown as Record<string, unknown>)['fullscreenElement'];
      }
      if (originalExitDesc) {
        Object.defineProperty(doc, 'exitFullscreen', originalExitDesc);
      } else {
        delete (doc as unknown as Record<string, unknown>)['exitFullscreen'];
      }
      externalEl.remove();
    }
  });
});
