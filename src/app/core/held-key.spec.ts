import { ignoreHeldKeys } from './held-key';

describe('ignoreHeldKeys', () => {
  let doc: Document;

  beforeEach(() => {
    doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML = `
      <button id="adult"></button><textarea></textarea>
      <div data-one-press>
        <button id="card"></button><button id="exit" data-holdable></button>
      </div>`;
    ignoreHeldKeys(doc);
  });

  /** False when the browser would not press the control. */
  const key = (selector: string, repeat: boolean, name = 'Enter') =>
    doc
      .querySelector(selector)!
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: name, repeat, bubbles: true, cancelable: true }),
      );

  it('lets a card in a child’s view be pressed once, and again by a new press', () => {
    expect(key('#card', false)).toBe(true);
    expect(key('#card', true)).toBe(false);
    expect(key('#card', true)).toBe(false);
    expect(key('#card', false)).toBe(true);
  });

  it('keeps holding a key as a way out for the adult', () => {
    key('#exit', false);
    expect(key('#exit', true)).toBe(true);
  });

  it('does not press what got the focus while the key was down', () => {
    key('#card', false);
    expect(key('#exit', true)).toBe(false);
    expect(key('#adult', true)).toBe(false);
    expect(key('textarea', true)).toBe(false);
  });

  it('leaves the pages of the adult and other keys alone', () => {
    key('#adult', false);
    expect(key('#adult', true)).toBe(true);
    key('textarea', false);
    expect(key('textarea', true)).toBe(true);
    expect(key('#card', true, 'ArrowDown')).toBe(true);
  });
});
