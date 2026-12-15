import { afterEach, describe, expect, it, vi } from 'vitest';
import { RowDeleteGuard, rememberRemovalFocus, swallowClicksBriefly } from './removal-focus';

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

  it('does not focus a matching heading on a page opened while the delete was pending', () => {
    const root = page(LIST);
    const button = root.querySelector<HTMLElement>('#del-a')!;
    button.focus();
    const restore = rememberRemovalFocus(button, '.row', '#saved');

    root.remove();
    page('<h2 id="saved">Another list</h2>');
    restore();

    expect(document.activeElement).toBe(document.body);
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

describe('rememberRemovalFocus with a late list refresh', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('still moves focus when the row leaves the page after several seconds', async () => {
    vi.useFakeTimers();
    const root = page(LIST);
    const button = root.querySelector<HTMLElement>('#del-a')!;
    button.focus();
    rememberRemovalFocus(button, '.row', '#saved')();
    await vi.advanceTimersByTimeAsync(3500);
    button.closest('.row')!.remove();
    await vi.advanceTimersByTimeAsync(0);
    expect(document.activeElement?.textContent).toBe('B');
  });

  it('stops watching after about five seconds', async () => {
    vi.useFakeTimers();
    const root = page(LIST);
    const button = root.querySelector<HTMLElement>('#del-a')!;
    button.focus();
    rememberRemovalFocus(button, '.row', '#saved')();
    await vi.advanceTimersByTimeAsync(5500);
    button.closest('.row')!.remove();
    await vi.advanceTimersByTimeAsync(0);
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus alone when it was not in the row when the delete started', async () => {
    const root = page(`${LIST}<button id="elsewhere">x</button>`);
    root.querySelector<HTMLElement>('#elsewhere')!.focus();
    const trigger = root.querySelector<HTMLElement>('#del-a')!;
    const restore = rememberRemovalFocus(trigger, '.row', '#saved');
    // Focus drops to <body> for some other reason before the row goes.
    (document.activeElement as HTMLElement).blur();
    restore();
    trigger.closest('.row')!.remove();
    await flush();
    expect(document.activeElement).toBe(document.body);
  });

  it('moves focus when it was inside a confirm dialog opened from the row', async () => {
    const root = page(
      `<h2 id="saved">Saved</h2>
       <div class="row"><button id="del-a">Delete A</button>
         <dialog id="dlg"><button id="yes">Yes</button></dialog></div>
       <div class="row"><a href="#b">B</a></div>`,
    );
    const dialog = root.querySelector<HTMLDialogElement>('#dlg')!;
    dialog.setAttribute('open', '');
    root.querySelector<HTMLElement>('#yes')!.focus();
    const restore = rememberRemovalFocus(root.querySelector('#yes'), '.row', '#saved');
    dialog.removeAttribute('open');
    (document.activeElement as HTMLElement | null)?.blur();
    restore();
    root.querySelector('.row')!.remove();
    await flush();
    expect(document.activeElement?.textContent).toBe('B');
  });
});

describe('RowDeleteGuard', () => {
  it('refuses a second delete within the window whatever the click count', () => {
    let now = 1000;
    const guard = new RowDeleteGuard(350, () => now);
    expect(guard.allow()).toBe(true);
    now += 34;
    expect(guard.allow()).toBe(false);
    now += 300;
    expect(guard.allow()).toBe(false);
  });

  it('allows the next delete once the window has passed, as a second Enter would', () => {
    let now = 1000;
    const guard = new RowDeleteGuard(350, () => now);
    expect(guard.allow()).toBe(true);
    now += 400;
    expect(guard.allow()).toBe(true);
  });

  it('never blocks a keyboard activation, and a keyboard delete starts no window', () => {
    let now = 1000;
    const guard = new RowDeleteGuard(350, () => now);
    const key = () => new MouseEvent('click', { detail: 0 });
    expect(guard.allow(key())).toBe(true);
    now += 10;
    expect(guard.allow(key())).toBe(true);
    expect(guard.allow(new MouseEvent('click', { detail: 1 }))).toBe(true);
    now += 10;
    expect(guard.allow(new MouseEvent('click', { detail: 2 }))).toBe(false);
  });

  it('keeps one window per guard (per editor)', () => {
    const now = () => 1000;
    expect(new RowDeleteGuard(350, now).allow()).toBe(true);
    expect(new RowDeleteGuard(350, now).allow()).toBe(true);
  });
});

describe('swallowClicksBriefly', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  function clicks(): { button: HTMLElement; seen: number[] } {
    const root = page('<button id="b">b</button>');
    const button = root.querySelector<HTMLElement>('#b')!;
    const seen: number[] = [];
    button.addEventListener('click', (e) => seen.push((e as MouseEvent).detail));
    return { button, seen };
  }

  it('stops the rest of a double click for a moment, then lets it through', async () => {
    vi.useFakeTimers();
    const { button, seen } = clicks();
    swallowClicksBriefly();
    button.dispatchEvent(new MouseEvent('click', { detail: 2, bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(310);
    button.dispatchEvent(new MouseEvent('click', { detail: 2, bubbles: true, cancelable: true }));
    expect(seen).toEqual([2]);
  });

  it('lets a fresh, separate tap through at once', () => {
    const { button, seen } = clicks();
    swallowClicksBriefly();
    button.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, cancelable: true }));
    expect(seen).toEqual([1]);
  });

  it('replaces a shield that is still running instead of stacking another', async () => {
    const { button, seen } = clicks();
    swallowClicksBriefly(document, 60_000); // left over, on a long real timer
    vi.useFakeTimers();
    swallowClicksBriefly();
    await vi.advanceTimersByTimeAsync(310);
    button.dispatchEvent(new MouseEvent('click', { detail: 2, bubbles: true, cancelable: true }));
    expect(seen).toEqual([2]);
  });

  it('lets keyboard activations through', () => {
    const { button, seen } = clicks();
    swallowClicksBriefly();
    button.dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true, cancelable: true }));
    expect(seen).toEqual([0]);
  });
});
