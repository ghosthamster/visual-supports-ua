import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ShowBoard } from './show-board';

describe('ShowBoard', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ShowBoard],
    }).compileComponents();
  });

  it('renders native dialog, moves initial focus inside, emits exit, and restores opener focus', async () => {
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

    exitBtn.click();
    await fixture.whenStable();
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
    (fixture.nativeElement.querySelector('button.show-btn--exit') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(dialog.hasAttribute('open')).toBe(true);
    fixture.destroy();
    expect(dialog.hasAttribute('open')).toBe(false);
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

      // Clicking exit while an UNRELATED element is fullscreen must NOT call exitFullscreen.
      const exitBtn = fixture.nativeElement.querySelector(
        'button.show-btn--exit',
      ) as HTMLButtonElement;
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
