import { dropTarget } from './drop-target';

describe('dropTarget', () => {
  let host: HTMLElement;
  const box = (left: number, top: number, width: number, height: number, attr?: string) => {
    const el = document.createElement('div');
    if (attr) el.setAttribute('data-bin', attr);
    el.getBoundingClientRect = () => new DOMRect(left, top, width, height);
    host.append(el);
    return el;
  };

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

  it('uses the target under the pointer first', () => {
    box(0, 300, 100, 100, '0');
    box(200, 300, 100, 100, '1');
    const card = box(0, 260, 100, 100);
    expect(dropTarget(document, card, { clientX: 250, clientY: 350 }, 'data-bin')).toBe(1);
  });

  it('counts a drop where the card covers a target but the pointer is outside it', () => {
    box(0, 300, 100, 100, '0');
    box(200, 300, 100, 100, '1');
    // Grabbed near its top edge: the pointer is above the bins, the card covers bin 1.
    const card = box(190, 250, 100, 120);
    expect(dropTarget(document, card, { clientX: 240, clientY: 260 }, 'data-bin')).toBe(1);
  });

  it('picks the target the card overlaps most', () => {
    box(0, 300, 100, 100, '0');
    box(100, 300, 100, 100, '1');
    const card = box(70, 310, 100, 80);
    expect(dropTarget(document, card, { clientX: 120, clientY: 10 }, 'data-bin')).toBe(1);
  });

  it('ignores a small graze and a drop far away', () => {
    box(0, 300, 100, 100, '0');
    const graze = box(90, 200, 100, 105);
    expect(dropTarget(document, graze, { clientX: 140, clientY: 210 }, 'data-bin')).toBeNull();
    const far = box(400, 0, 50, 50);
    expect(dropTarget(document, far, { clientX: 420, clientY: 20 }, 'data-bin')).toBeNull();
    expect(dropTarget(document, undefined, { clientX: 420, clientY: 20 }, 'data-bin')).toBeNull();
  });
});
