import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHOW_EXIT_HOLD_MS, ShowBoard } from './show-board';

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

  it('requires a 1s long-press or double-tap to exit and shows hint on single tap', async () => {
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
    expect(doc.activeElement).toBe(exitBtn);

    // Single quick tap must NOT exit and must reveal the Ukrainian hint.
    exitBtn.click();
    fixture.detectChanges();
    expect(onExit).not.toHaveBeenCalled();
    const hint = fixture.nativeElement.querySelector('.exit-hint') as HTMLElement;
    expect(hint.textContent?.trim()).toBe('Утримуйте, щоб вийти');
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

  it('respects prefers-reduced-motion on the show stage', () => {
    const doc = TestBed.inject(DOCUMENT);
    const win = doc.defaultView!;
    const originalMatchMedia = win.matchMedia;
    Object.defineProperty(win, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    });

    try {
      const fixture = TestBed.createComponent(ShowBoard);
      fixture.detectChanges();
      const stage = fixture.nativeElement.querySelector('.show-stage') as HTMLElement;
      expect(stage.classList.contains('is-reduced-motion')).toBe(true);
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
