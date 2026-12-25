import { Location } from '@angular/common';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, RouterLink, RouterOutlet } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { PageFocus } from './page-focus';

const loaded = signal(true);

@Component({
  imports: [RouterLink],
  template: `
    @if (loaded()) {
      <h1>Список</h1>
      <a routerLink="/item/1">Перший</a><a routerLink="/item/2">Другий</a>
      <button id="new">Нова</button>
    } @else {
      <h1>Відкриваю…</h1>
    }
  `,
})
class List {
  protected readonly loaded = loaded;
}

@Component({
  template: `<h1>Запис</h1>
    <input id="name" /><button>Зберегти</button>`,
})
class Item {}

@Component({
  imports: [RouterOutlet],
  template: `<button class="menu">Меню</button>
    <main><router-outlet /></main>`,
})
class Shell {}

describe('PageFocus', () => {
  let router: Router;
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    loaded.set(true);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: '',
            component: Shell,
            children: [
              { path: 'list', component: List },
              { path: 'item/:id', component: Item },
              { path: 'other', component: List },
            ],
          },
        ]),
      ],
    });
    TestBed.inject(PageFocus).start();
    router = TestBed.inject(Router);
    // Without the app's own start the router does not hear of Back.
    router.setUpLocationChangeListener();
    harness = await RouterTestingHarness.create('/list');
  });

  const root = () => harness.fixture.nativeElement as HTMLElement;
  const link = (n: number) => root().querySelectorAll('a')[n];
  const active = () => document.activeElement;
  const settle = async () => {
    await harness.fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
  };
  const back = async () => {
    TestBed.inject(Location).back();
    await vi.waitFor(() => expect(router.url).toMatch(/^\/list/));
    await settle();
  };

  it('leaves the first page alone, then focuses the heading of a new one without scrolling', async () => {
    await settle();
    expect(active()).toBe(document.body);
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    link(0).focus();
    await router.navigateByUrl('/item/1');
    await settle();
    expect(active()?.localName).toBe('h1');
    expect(active()?.textContent).toBe('Запис');
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it('goes back to the link that was used, also when the list is read later', async () => {
    link(1).focus();
    await router.navigateByUrl('/item/2');
    await settle();
    loaded.set(false);
    await back();
    expect(active()?.textContent).toBe('Відкриваю…');
    loaded.set(true);
    await settle();
    expect(active()).toBe(link(1));
  });

  it('a new visit starts on the heading, a replaced address on the link', async () => {
    link(1).focus();
    await router.navigateByUrl('/item/2');
    await router.navigateByUrl('/list');
    await settle();
    expect(active()?.localName).toBe('h1');
    link(1).focus();
    await router.navigateByUrl('/item/2');
    await router.navigateByUrl('/list', { replaceUrl: true });
    await settle();
    expect(active()).toBe(link(1));
  });

  it('goes to the heading when the link is not there any more', async () => {
    root().querySelector<HTMLElement>('#new')!.id = 'gone';
    root().querySelector<HTMLElement>('#gone')!.focus();
    await router.navigateByUrl('/item/1');
    await back();
    expect(active()?.localName).toBe('h1');
  });

  it('comes back to the heading, not to a field that had the focus', async () => {
    await router.navigateByUrl('/item/1');
    await settle();
    root().querySelector<HTMLElement>('#name')!.focus();
    await router.navigateByUrl('/list');
    TestBed.inject(Location).back();
    await vi.waitFor(() => expect(router.url).toBe('/item/1'));
    await settle();
    expect(active()?.localName).toBe('h1');
  });

  it('takes the focus from nobody', async () => {
    const menu = root().querySelector<HTMLElement>('.menu')!;
    menu.focus();
    await router.navigateByUrl('/other');
    await settle();
    expect(active()).toBe(menu);
    // Somebody has gone on while the list was still being read.
    menu.blur();
    link(0).focus();
    await router.navigateByUrl('/item/1');
    loaded.set(false);
    await router.navigateByUrl('/other', { replaceUrl: true });
    await settle();
    menu.focus();
    loaded.set(true);
    await settle();
    expect(active()).toBe(menu);
  });

  it('does nothing for filters, for the same page, and for a link to a part of a page', async () => {
    await router.navigateByUrl('/list?query=ранок');
    await settle();
    expect(active()).toBe(document.body);
    await router.navigateByUrl('/other#saved');
    await settle();
    expect(active()).toBe(document.body);
  });
});
