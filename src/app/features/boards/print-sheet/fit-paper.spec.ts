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
    resized!();
    expect(screenMm()).toBe('328.08');
    // A page that has no layout keeps the last size.
    width.mockReturnValue(0);
    resized!();
    expect(screenMm()).toBe('328.08');
    fixture.destroy();
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
