import { dropTarget } from './drop-target';

describe('dropTarget', () => {
  let host: HTMLElement;
  const bin = (left: number, top: number, width: number, height: number) => {
    const el = document.createElement('div');
    el.setAttribute('data-bin', String(host.childElementCount));
    el.getBoundingClientRect = () => new DOMRect(left, top, width, height);
    host.append(el);
  };

  // The card starts at (0, 0). Its DOM box has not moved since the grab.
  const drag = (width: number, height: number, x: number, y: number) => ({
    pointer: 1,
    box: new DOMRect(0, 0, width, height),
    x,
    y,
  });

  const original = document.elementsFromPoint;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    // The test DOM has no layout: hit-test the stubbed boxes the way a browser would.
    document.elementsFromPoint = (x: number, y: number) =>
      [...host.children].filter((el) => {
        const r = el.getBoundingClientRect();
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      });
  });
  afterEach(() => {
    host.remove();
    document.elementsFromPoint = original;
  });

  it('prefers the pointer even when most of the card covers another target', () => {
    bin(0, 300, 100, 100);
    bin(110, 300, 100, 100);
    const card = drag(100, 100, 95, 50);
    expect(dropTarget(document, card, { clientX: 115, clientY: 350 }, 'data-bin')).toBe(1);
  });

  it('uses the latest pointer position even before a frame renders', () => {
    bin(0, 300, 100, 100);
    bin(200, 300, 100, 100);
    const card = drag(100, 120, 50, 10);
    expect(dropTarget(document, card, { clientX: 50, clientY: 260 }, 'data-bin')).toBe(0);
    expect(dropTarget(document, card, { clientX: 240, clientY: 260 }, 'data-bin')).toBe(1);
    expect(dropTarget(document, card, { clientX: 420, clientY: 20 }, 'data-bin')).toBeNull();
  });

  it('picks the largest overlap and leaves an even split undecided', () => {
    bin(0, 300, 100, 100);
    bin(110, 300, 100, 100);
    const card = drag(100, 100, 50, 5);
    expect(dropTarget(document, card, { clientX: 120, clientY: 295 }, 'data-bin')).toBe(1);
    expect(dropTarget(document, card, { clientX: 105, clientY: 295 }, 'data-bin')).toBeNull();
  });

  it('compares covered area across differently sized bins', () => {
    bin(0, 300, 50, 100);
    bin(60, 300, 100, 100);
    // The card covers 40 of 50 pixels on the left and 50 of 100 on the right.
    const card = drag(100, 100, 50, 5);
    expect(dropTarget(document, card, { clientX: 60, clientY: 295 }, 'data-bin')).toBe(1);
  });

  it('requires at least a quarter of the smaller box in either direction', () => {
    bin(0, 300, 100, 100);
    const small = drag(80, 80, 40, 5);
    expect(dropTarget(document, small, { clientX: 50, clientY: 244 }, 'data-bin')).toBeNull();
    expect(dropTarget(document, small, { clientX: 50, clientY: 245 }, 'data-bin')).toBe(0);
    const large = drag(150, 150, 75, 5);
    expect(dropTarget(document, large, { clientX: 50, clientY: 179 }, 'data-bin')).toBeNull();
    expect(dropTarget(document, large, { clientX: 50, clientY: 180 }, 'data-bin')).toBe(0);
  });
});
