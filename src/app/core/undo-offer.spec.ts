import { Component, inject } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { announceDataCleared } from './data-cleared';
import { rememberRemovalFocus } from './removal-focus';
import { RemovalStatus } from './services/removal-status';
import { STORAGE_FULL_MESSAGE } from './storage-errors';
import { UndoOffer } from './undo-offer';

@Component({
  imports: [UndoOffer],
  template: `<app-undo-offer thing="історію" heading="list" />
    <h2 id="list">Збережені</h2>`,
})
class Host {
  readonly status = inject(RemovalStatus);
}

describe('UndoOffer', () => {
  let fixture: ComponentFixture<Host>;
  const el = () => fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el().querySelectorAll('button')].find((item) => item.textContent.includes(text));
  const line = () => el().querySelector('[role="status"]')!.textContent;
  const offer = async (undo: () => Promise<boolean>) => {
    const { status } = fixture.componentInstance;
    status.announce('Історію «А» видалено.', status.owner(), undo);
    await vi.waitFor(() => expect(status.message()).not.toBe(''));
    await fixture.whenStable();
  };
  const smallScreen = (matches: boolean) =>
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches })),
    );

  beforeEach(async () => {
    smallScreen(false);
    fixture = TestBed.createComponent(Host);
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
  });
  afterEach(() => {
    fixture.destroy();
    vi.unstubAllGlobals();
  });

  it('has a live region before there is anything to say, and no button', () => {
    expect(line()).toBe('');
    expect(el().querySelector('button')).toBeNull();
  });

  it('brings the item back once, says so and goes on from the list', async () => {
    let finish!: (restored: boolean) => void;
    const undo = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    await offer(undo);
    button('Повернути історію')!.click();
    button('Повернути історію')!.click();
    await fixture.whenStable();
    // «Сховати» waits too: it could not stop the item from coming back.
    button('Сховати')!.click();
    expect(undo).toHaveBeenCalledOnce();
    finish(true);
    await vi.waitFor(() => expect(line()).toBe('Історію повернуто.'));
    expect(el().querySelector('button')).toBeNull();
    expect(document.activeElement?.id).toBe('list');
  });

  it('says why it failed, and keeps the offer and the focus', async () => {
    const undo = vi
      .fn<() => Promise<boolean>>()
      .mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'))
      .mockRejectedValueOnce(new TypeError('odd'))
      .mockResolvedValue(true);
    await offer(undo);
    const alert = () => el().querySelector('[role="alert"]')?.textContent;
    button('Повернути')!.focus();
    button('Повернути')!.click();
    await vi.waitFor(() => expect(alert()).toBe(STORAGE_FULL_MESSAGE));
    expect(document.activeElement).toBe(button('Повернути'));
    button('Повернути')!.click();
    await vi.waitFor(() => expect(alert()).toBe('Не вдалося повернути історію. Спробуйте ще раз.'));
    button('Повернути')!.click();
    await vi.waitFor(() => expect(line()).toBe('Історію повернуто.'));
    expect(alert()).toBeUndefined();
  });

  it('«Сховати» ends the offer and the message', async () => {
    const undo = vi.fn(async () => true);
    await offer(undo);
    button('Сховати')!.click();
    await fixture.whenStable();
    expect(el().querySelector('button')).toBeNull();
    expect(line()).toBe('');
    expect(undo).not.toHaveBeenCalled();
    expect(document.activeElement?.id).toBe('list');
  });

  it('keeps the focus when a search hides the list', async () => {
    await offer(async () => true);
    el().querySelector('#list')!.remove();
    button('Повернути')!.click();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(el().querySelector('[role="status"]')),
    );
  });

  it('forgets the item when all data is deleted, and when the page is left', async () => {
    const { status } = fixture.componentInstance;
    await offer(async () => true);
    announceDataCleared();
    await vi.waitFor(() => expect(status.undo()).toBeUndefined());
    await fixture.whenStable();
    expect(el().querySelector('button')).toBeNull();
    expect(line()).toBe('');

    await offer(async () => true);
    fixture.destroy();
    expect(status.undo()).toBeUndefined();
    expect(status.message()).toBe('');
  });

  it('on a wide screen moves the page when it hides the control that gets the focus', async () => {
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    await offer(async () => true);
    const list = el().querySelector<HTMLElement>('#list')!;
    list.tabIndex = -1;
    const before = document.createElement('button');
    el().prepend(before);
    const rect = (top: number, bottom: number) => () => ({ top, bottom }) as DOMRect;
    el().querySelector('.status-line')!.getBoundingClientRect = rect(100, 200);
    const focusAt = (top: number) => {
      before.focus();
      list.getBoundingClientRect = rect(top, top + 40);
      list.focus();
    };
    focusAt(220);
    expect(scrollBy).not.toHaveBeenCalled();
    focusAt(150);
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith(0, -62);
    // Above the offer it is under the page's header.
    focusAt(20);
    expect(scrollBy).toHaveBeenLastCalledWith(0, -192);
    // Back in the browser's window: the same control again, and the teacher had scrolled away.
    list.blur();
    list.focus();
    expect(scrollBy).toHaveBeenCalledTimes(2);
    // A press focuses too: the page must stay still under the finger.
    document.dispatchEvent(new Event('pointerdown'));
    focusAt(150);
    expect(scrollBy).toHaveBeenCalledTimes(2);
  });

  describe('the place in the list', () => {
    const row = (name: string) => {
      const item = document.createElement('div');
      item.className = 'row';
      item.innerHTML = `<button id="${name}">${name}</button>`;
      return item;
    };
    let list: HTMLElement;
    const get = (id: string) => el().querySelector<HTMLElement>('#' + id);
    /** Deletes «b» of a, b, c as a card does, on a small screen. */
    async function removeB(undo: () => Promise<boolean | string>, listIsLate = false) {
      smallScreen(true);
      vi.stubGlobal('scrollBy', vi.fn());
      list = document.createElement('div');
      list.append(row('a'), row('b'), row('c'));
      el().append(list);
      get('b')!.focus();
      const restoreFocus = rememberRemovalFocus(get('b'), '.row', '#list');
      const goes = get('b')!.parentElement!;
      if (!listIsLate) goes.remove();
      restoreFocus();
      const { status } = fixture.componentInstance;
      status.announce('Видалено.', status.owner(), undo);
      await vi.waitFor(() => expect(document.activeElement).toBe(button('Повернути')));
      goes.remove();
    }

    it('«Сховати» goes back to it', async () => {
      await removeB(async () => true);
      const focus = vi.spyOn(get('c')!, 'focus');
      button('Сховати')!.click();
      expect(document.activeElement?.id).toBe('c');
      // The page stays where it is.
      expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    });

    it('«Сховати» finds it also when the list showed the delete later than the offer', async () => {
      await removeB(async () => true, true);
      button('Сховати')!.click();
      expect(document.activeElement?.id).toBe('c');
    });

    it('goes to the item that came back, also when the list shows it later', async () => {
      await removeB(async () => true);
      button('Повернути')!.click();
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('c'));
      list.insertBefore(row('b'), list.lastElementChild);
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('b'));
    });

    it('goes on from the heading when what had the focus goes away with the undo', async () => {
      await removeB(async () => true);
      const nothingFound = document.createElement('h2');
      nothingFound.tabIndex = -1;
      el().append(nothingFound);
      nothingFound.focus();
      button('Повернути')!.focus();
      button('Повернути')!.click();
      await vi.waitFor(() => expect(document.activeElement).toBe(nothingFound));
      get('c')!.parentElement!.remove();
      nothingFound.remove();
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('list'));
    });

    it('leaves the focus alone when the teacher has moved it meanwhile', async () => {
      await removeB(async () => true);
      // At once, before the message is on the page.
      get('c')!.addEventListener('focus', () => queueMicrotask(() => get('a')!.focus()));
      button('Повернути')!.click();
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('a'));
      list.insertBefore(row('b'), list.lastElementChild);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(document.activeElement?.id).toBe('a');
    });

    it('shows a message that has more to say', async () => {
      await removeB(async () => 'Повернуто не все.');
      button('Повернути')!.click();
      await vi.waitFor(() => expect(line()).toBe('Повернуто не все.'));
      await vi.waitFor(() =>
        expect(document.activeElement).toBe(el().querySelector('[role="status"]')),
      );
    });
  });

  it('takes the focus on a small screen only, where it is a bar', async () => {
    await offer(async () => true);
    expect(document.activeElement).not.toBe(button('Повернути'));
    smallScreen(true);
    await offer(async () => true);
    await vi.waitFor(() => expect(document.activeElement).toBe(button('Повернути')));

    // A copy made meanwhile keeps the offer, but the focus stays in the list.
    const { status } = fixture.componentInstance;
    const list = el().querySelector<HTMLElement>('#list')!;
    list.tabIndex = -1;
    list.focus();
    status.note('Копію створено.', status.owner());
    await vi.waitFor(() => expect(line()).toBe('Копію створено. Історію «А» видалено.'));
    await fixture.whenStable();
    expect(button('Повернути')).toBeDefined();
    expect(document.activeElement).toBe(list);
  });
});
