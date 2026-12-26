import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app';
import { KidSession } from '../features/kid-home/kid-session';
import { isChunkLoadError, PageLoad } from './page-load-failure';

@Component({ template: '<h1>Сторінка</h1>' })
class Page {}

const CHUNK_ERROR = new TypeError('Failed to fetch dynamically imported module: http://x/a.js');

describe('isChunkLoadError', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://visualhelp.party/chunk-A.js',
    'error loading dynamically imported module: https://visualhelp.party/chunk-A.js',
    'Importing a module script failed.',
    'Importing a module script is canceled.',
    "'text/html' is not a valid JavaScript MIME type for module script 'https://x/chunk-A.js'.",
    "'text/html' is not a valid JavaScript MIME type.",
  ])('knows «%s»', (message) => expect(isChunkLoadError(new TypeError(message))).toBe(true));

  it.each([
    new Error("NG04002: Cannot match any routes. URL Segment: 'x'"),
    new TypeError('Failed to fetch'),
    new TypeError("Cannot read properties of undefined (reading 'x')"),
    'Importing a module script failed.',
    undefined,
  ])('leaves %s alone', (error) => expect(isChunkLoadError(error)).toBe(false));
});

describe('a page whose code does not load', () => {
  let load: ReturnType<typeof vi.fn<() => Promise<typeof Page>>>;
  let leave: ReturnType<typeof vi.fn<() => boolean>>;
  let answer: ReturnType<typeof vi.fn<() => Promise<Response>>>;
  let openAddress: ReturnType<typeof vi.fn<(url: string) => void>>;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    load = vi.fn(() => Promise.reject(CHUNK_ERROR));
    leave = vi.fn(() => true);
    answer = vi.fn(() => Promise.resolve(new Response()));
    openAddress = vi.fn();
    vi.stubGlobal('fetch', answer);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: Page, canDeactivate: [() => leave()] },
          { path: 'other', component: Page },
          { path: 'lazy', loadComponent: () => load() },
          { path: 'broken', loadComponent: () => Promise.reject(new Error('Something else')) },
        ]),
      ],
    });
    vi.spyOn(TestBed.inject(PageLoad), 'open').mockImplementation(openAddress);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
  });

  async function open(...urls: string[]) {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const go = async (url: string): Promise<void> => {
      await router.navigateByUrl(url).catch(() => undefined);
      await fixture.whenStable();
    };
    for (const url of urls) await go(url);
    const el = fixture.nativeElement as HTMLElement;
    const message = () => el.querySelector('.page-failure');
    const press = async (name: string): Promise<void> => {
      const buttons = [...(message()?.querySelectorAll('button') ?? [])];
      buttons.find((button) => button.textContent?.trim() === name)?.click();
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
    };
    return { el, go, message, press };
  }

  it('is said in a live region that was there before; the page stays', async () => {
    const { el, go, message } = await open('/');
    const region = el.querySelector('[aria-live]');
    expect(region).not.toBeNull();
    expect(message()).toBeNull();
    await go('/lazy');
    expect(message()?.textContent).toContain('Сторінка не відкрилася. Перевірте інтернет.');
    expect(region?.contains(message())).toBe(true);
    expect(el.querySelector('main h1')).not.toBeNull();
  });

  it('is not said for another error, nor in a child session', async () => {
    const { el, go, message } = await open('/', '/broken');
    expect(message()).toBeNull();
    const session = TestBed.inject(KidSession);
    session.start();
    await go('/lazy');
    session.end();
    await go('/broken');
    expect(el.querySelector('.app-update')).not.toBeNull();
    expect(message()).toBeNull();
  });

  it('goes away with the next page and when closed, which gives the page the focus', async () => {
    const { el, go, message, press } = await open('/', '/lazy', '/other');
    expect(message()).toBeNull();
    await go('/lazy');
    document.body.append(el);
    await press('Закрити');
    expect(message()).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('main h1'));
    el.remove();
  });

  it('offers no way to close it before the first page', async () => {
    const { message } = await open('/lazy');
    expect(message()?.textContent).toContain('Спробувати ще раз');
    expect(message()?.textContent).not.toContain('Закрити');
  });

  it('tries the router first', async () => {
    const { message, press } = await open('/', '/lazy');
    load.mockResolvedValue(Page);
    await press('Спробувати ще раз');
    expect(TestBed.inject(Router).url).toBe('/lazy');
    expect(message()).toBeNull();
    expect(answer).not.toHaveBeenCalled();
    expect(openAddress).not.toHaveBeenCalled();
  });

  it('loads the address in full when only that can help, once for a press', async () => {
    const { press } = await open('/', '/lazy?a=1#b');
    expect(openAddress).not.toHaveBeenCalled();
    await press('Спробувати ще раз');
    expect(openAddress.mock.calls).toEqual([['/lazy?a=1#b']]);
  });

  it('keeps the page while the server does not answer', async () => {
    const { message, press } = await open('/', '/lazy');
    answer.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await press('Спробувати ще раз');
    expect(message()?.textContent).toContain('Поки немає зв’язку.');
    answer.mockResolvedValueOnce(new Response(null, { status: 504 }));
    await press('Спробувати ще раз');
    expect(openAddress).not.toHaveBeenCalled();
  });

  it('does not leave a page whose guard says no', async () => {
    const { message, press } = await open('/', '/lazy');
    leave.mockReturnValue(false);
    await press('Спробувати ще раз');
    expect(openAddress).not.toHaveBeenCalled();
    expect(message()?.textContent).toContain('Сторінка не відкрилася.');
  });

  it('says nothing more once another link is pressed, also while its page still loads', async () => {
    const { message, press } = await open('/', '/lazy');
    let respond: (response: Response) => void = () => undefined;
    answer.mockReturnValue(new Promise((resolve) => (respond = resolve)));
    await press('Спробувати ще раз');
    load.mockReturnValue(new Promise(() => undefined));
    void TestBed.inject(Router).navigateByUrl('/lazy?other=1');
    respond(new Response());
    await new Promise((resolve) => setTimeout(resolve));
    expect(openAddress).not.toHaveBeenCalled();
    TestBed.tick();
    expect(message()).toBeNull();
  });

  it('ignores a second press, and forgets the attempt when another page opens', async () => {
    const { go, message, press } = await open('/', '/lazy');
    let respond: (response: Response) => void = () => undefined;
    answer.mockReturnValue(new Promise((resolve) => (respond = resolve)));
    await press('Спробувати ще раз');
    expect(message()?.textContent).toContain('Пробуємо…');
    await press('Спробувати ще раз');
    expect(answer).toHaveBeenCalledTimes(1);
    await go('/other');
    respond(new Response());
    await new Promise((resolve) => setTimeout(resolve));
    expect(openAddress).not.toHaveBeenCalled();
  });
});
