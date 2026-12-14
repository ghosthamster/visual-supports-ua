import { afterEach, describe, expect, it } from 'vitest';
import { isRepeatClick, rememberRemovalFocus } from './removal-focus';

function page(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.append(root);
  return root;
}

const LIST = `
  <h2 id="saved" class="heading">Saved</h2>
  <div class="row"><a href="#a">A</a><button id="del-a">Delete A</button></div>
  <div class="row"><a href="#b">B</a><button id="del-b">Delete B</button></div>
  <div class="row"><a href="#c">C</a><button id="del-c">Delete C</button></div>`;

const flush = () => new Promise((resolve) => setTimeout(resolve));

describe('rememberRemovalFocus', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  async function remove(root: HTMLElement, id: string): Promise<void> {
    const button = root.querySelector<HTMLElement>(`#${id}`)!;
    button.focus();
    const restore = rememberRemovalFocus(button, '.row', '#saved');
    restore();
    button.closest('.row')!.remove();
    await flush();
  }

  it('focuses the main control of the next entry', async () => {
    const root = page(LIST);
    await remove(root, 'del-a');
    expect(document.activeElement?.textContent).toBe('B');
  });

  it('falls back to the previous entry when the last one is removed', async () => {
    const root = page(LIST);
    await remove(root, 'del-c');
    expect(document.activeElement?.textContent).toBe('B');
  });

  it('falls back to the heading (made focusable) when nothing is left', async () => {
    const root = page(
      `<h2 id="saved">Saved</h2><div class="row"><button id="only">x</button></div>`,
    );
    await remove(root, 'only');
    expect(document.activeElement?.id).toBe('saved');
    expect(document.activeElement?.getAttribute('tabindex')).toBe('-1');
  });

  it('does nothing while the row is still there (a failed delete)', async () => {
    const root = page(LIST);
    const button = root.querySelector<HTMLElement>('#del-a')!;
    button.focus();
    rememberRemovalFocus(button, '.row', '#saved')();
    await flush();
    expect(document.activeElement).toBe(button);
  });

  it('keeps a focus the user has moved elsewhere in the meantime', async () => {
    const root = page(LIST);
    const button = root.querySelector<HTMLElement>('#del-a')!;
    const restore = rememberRemovalFocus(button, '.row', '#saved');
    restore();
    root.querySelector<HTMLElement>('#del-c')!.focus();
    button.closest('.row')!.remove();
    await flush();
    expect(document.activeElement?.id).toBe('del-c');
  });
});

describe('isRepeatClick', () => {
  it('is true from the second click of a sequence only', () => {
    expect(isRepeatClick(new MouseEvent('click', { detail: 0 }))).toBe(false);
    expect(isRepeatClick(new MouseEvent('click', { detail: 1 }))).toBe(false);
    expect(isRepeatClick(new MouseEvent('click', { detail: 2 }))).toBe(true);
  });
});
