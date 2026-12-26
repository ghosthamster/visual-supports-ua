import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { fitPaperToScreen } from './fit-paper';

@Component({ template: '' })
class Preview {
  constructor() {
    fitPaperToScreen();
  }
}

describe('fitPaperToScreen', () => {
  const root = document.documentElement;
  const screenMm = () => root.style.getPropertyValue('--screen-mm');
  let resized: (() => void) | undefined;
  let frame: FrameRequestCallback | undefined;
  const disconnect = vi.fn();

  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe = vi.fn();
        disconnect = disconnect;
      },
    );
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frame = callback;
      return 1;
    });
    root.style.fontSize = '16px';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    root.removeAttribute('style');
  });

  it('gives the width for a sheet as a number of millimetres, and follows the screen', () => {
    const width = vi.spyOn(root, 'clientWidth', 'get').mockReturnValue(390);
    const fixture = TestBed.createComponent(Preview);
    // 390px less 40px of gutter
    expect(screenMm()).toBe('92.60');
    width.mockReturnValue(1280);
    window.dispatchEvent(new Event('resize'));
    expect(screenMm()).toBe('328.08');
    // Without a resize, as when a scroll bar comes: never in the observer's own frame.
    width.mockReturnValue(1265);
    resized!();
    expect(screenMm()).toBe('328.08');
    frame!(0);
    expect(screenMm()).toBe('324.11');
    // A page that has no layout keeps the last size.
    width.mockReturnValue(0);
    window.dispatchEvent(new Event('resize'));
    expect(screenMm()).toBe('324.11');
    fixture.destroy();
    width.mockReturnValue(390);
    window.dispatchEvent(new Event('resize'));
    expect(screenMm()).toBe('324.11');
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
