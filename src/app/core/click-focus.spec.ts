import { focusClickedControls } from './click-focus';

describe('focusClickedControls', () => {
  let root: HTMLElement;
  const find = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  /** A click as Safari makes it: nothing moves the focus. */
  const click = (target: Element, press: MouseEventInit = {}) => {
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, ...press });
    target.dispatchEvent(down);
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };

  beforeAll(() => focusClickedControls(document));
  beforeEach(() => {
    root = document.body.appendChild(document.createElement('div'));
    root.innerHTML = `<button id="a"><span>А</span></button><button id="b">Б</button>
      <input /><p>Текст</p>`;
  });
  afterEach(() => root.remove());

  it('focuses the clicked button before its own handler runs', () => {
    let opener: Element | null = null;
    find('#a').addEventListener('click', () => (opener = document.activeElement));
    click(find('#a span'));
    expect(opener).toBe(find('#a'));
  });

  it('also takes the focus over from a field, as other browsers do', () => {
    find('input').focus();
    click(find('#a'));
    expect(document.activeElement).toBe(find('#a'));
  });

  it('leaves the focus where the browser or the page put it', () => {
    find('#a').addEventListener('mousedown', () => find('input').focus());
    click(find('#a'));
    expect(document.activeElement).toBe(find('input'));

    find('#b').addEventListener('mousedown', (event) => event.preventDefault());
    click(find('#b'));
    expect(document.activeElement).toBe(find('input'));
  });

  it('ignores a click on plain text and one made by code', () => {
    click(find('p'));
    find('#a').click();
    expect(document.activeElement).toBe(document.body);
  });
});
