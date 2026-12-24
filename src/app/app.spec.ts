import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SwUpdate, type UnrecoverableStateEvent, type VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from './app';
import { routes } from './app.routes';
import { VOCABULARY_LOADER } from './core/services/vocabulary.service';
import { ThemeService } from './core/theme.service';
import { KidSession } from './features/kid-home/kid-session';

describe('App', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes)],
    }).compileComponents();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('renders brand, primary nav links, «Більше» menu, and a single theme menu button', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.brand')?.textContent).toContain('Візуальні підтримки');

    const primaryLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('.main-nav > a.nav-link'),
    );
    expect(primaryLinks.map((a) => a.textContent?.trim())).toEqual([
      'Дошки',
      'Історії',
      'Завдання',
      'Спілкування',
    ]);
    expect(primaryLinks[0]?.getAttribute('aria-current')).toBe('page');
    expect(primaryLinks[1]?.getAttribute('aria-current')).toBeNull();

    const moreTrigger = el.querySelector<HTMLButtonElement>('.nav-more-trigger');
    expect(moreTrigger).not.toBeNull();
    expect(moreTrigger?.textContent?.trim()).toBe('Більше');
    expect(moreTrigger?.getAttribute('aria-expanded')).toBe('false');
    expect(moreTrigger?.getAttribute('aria-controls')).toBe('more-nav-popover');
    expect(moreTrigger?.classList.contains('active')).toBe(false);

    const moreLinks = Array.from(el.querySelectorAll<HTMLAnchorElement>('#more-nav-popover a'));
    expect(moreLinks.map((a) => a.textContent?.trim())).toEqual([
      'Дитячий екран',
      'Укриття',
      'Ігри на екрані',
      'Таймер',
      'Шкали емоцій',
      'Картки на брелок',
      'Паспорт дитини',
      'Числові фігури',
      'Читання по складах',
      'Папір для письма',
      'Набори карток',
      'Символи',
      'Як почати',
      'Налаштування',
      'Про проєкт',
    ]);
    // Boards gallery and themes stay reachable by URL, the library page and the theme menu only.
    expect(el.querySelector('#more-nav-popover a[href="/templates"]')).toBeNull();
    expect(el.querySelector('#more-nav-popover a[href="/themes"]')).toBeNull();
    expect(el.querySelector('#more-nav-popover a[href="/about"] svg')).not.toBeNull();

    // The links sit in five labelled groups; the headings are not links.
    const groups = Array.from(el.querySelectorAll<HTMLElement>('#more-nav-popover [role="group"]'));
    expect(
      groups.map((g) => [
        document.getElementById(g.getAttribute('aria-labelledby') ?? '')?.textContent?.trim(),
        g.querySelectorAll('a').length,
      ]),
    ).toEqual([
      ['Дитині', 4],
      ['Спілкування й емоції', 3],
      ['Навчання', 3],
      ['Картки й символи', 2],
      ['Додаток', 3],
    ]);
    expect(
      el.querySelector<HTMLAnchorElement>('#theme-popover a.theme-showcase-link'),
    ).not.toBeNull();

    // Single 56px theme trigger button; no separate day/night quick toggle or segmented bar
    expect(el.querySelectorAll('.theme-trigger')).toHaveLength(1);
    expect(el.querySelector('.quick-toggle')).toBeNull();
    expect(el.querySelector('.theme-segmented')).toBeNull();

    const optionLabels = Array.from(el.querySelectorAll('.theme-option .option-label')).map((n) =>
      n.textContent?.trim(),
    );
    expect(optionLabels).toEqual(['Авто', 'День', 'Ніч', 'Спокійна', 'Контраст']);
  });

  it('opens «Більше», supports keyboard navigation, and closes on Escape returning focus', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    const trigger = el.querySelector<HTMLButtonElement>('.nav-more-trigger')!;
    const popover = el.querySelector<HTMLDivElement>('#more-nav-popover')!;
    const links = Array.from(popover.querySelectorAll<HTMLAnchorElement>('a.more-menu-link'));

    trigger.click();
    await fixture.whenStable();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(popover.classList.contains('is-open')).toBe(true);
    expect(document.activeElement).toBe(links[0]);

    popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(links[1]);

    popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(links[links.length - 1]);

    popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(links[links.length - 2]);

    popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(document.activeElement).toBe(links[0]);

    popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(popover.classList.contains('is-open')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('closes «Більше» for good when Escape comes before change detection has caught up', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('.nav-more-trigger')!;
    const popover = el.querySelector<HTMLDivElement>('#more-nav-popover')!;

    trigger.click();
    // No whenStable() here: the menu is opened and closed within one frame.
    popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();

    expect(popover.classList.contains('is-open')).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('marks «Дошки» active on the ready-made boards gallery and leaves «Більше» idle', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('.nav-more-trigger')!;
    const primary = () =>
      Array.from(el.querySelectorAll<HTMLAnchorElement>('.main-nav > a.nav-link')).map((a) =>
        a.getAttribute('aria-current'),
      );

    await router.navigateByUrl('/templates');
    await fixture.whenStable();
    expect(primary()).toEqual(['page', null, null, null]);
    expect(trigger.classList.contains('active')).toBe(false);

    // The retired /demo path redirects to /templates and keeps «Дошки» active.
    await router.navigateByUrl('/demo');
    await fixture.whenStable();
    expect(router.url).toBe('/templates');
    expect(primary()).toEqual(['page', null, null, null]);

    // Board routes belong to «Дошки», including with matrix params.
    await router.navigateByUrl('/board/new/first-then');
    await fixture.whenStable();
    expect(primary()).toEqual(['page', null, null, null]);

    await router.navigateByUrl('/board;view=compact/new/first-then');
    await fixture.whenStable();
    expect(primary()).toEqual(['page', null, null, null]);

    await router.navigateByUrl('/stories');
    await fixture.whenStable();
    expect(primary()).toEqual([null, 'page', null, null]);

    // Matrix params must not drop the active state.
    await router.navigateByUrl('/stories;view=list');
    await fixture.whenStable();
    expect(primary()).toEqual([null, 'page', null, null]);
  });

  it('closes «Більше» on outside click and on navigation, and marks «Більше» active for its routes', async () => {
    // Exercise the real vocabulary route without rendering thousands of unrelated tiles.
    TestBed.overrideProvider(VOCABULARY_LOADER, {
      useValue: async () => [{ uk: 'книга', en: ['book'], category: 'school' }],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    const trigger = el.querySelector<HTMLButtonElement>('.nav-more-trigger')!;
    const popover = el.querySelector<HTMLDivElement>('#more-nav-popover')!;

    // Outside click closes the menu.
    trigger.click();
    await fixture.whenStable();
    expect(popover.classList.contains('is-open')).toBe(true);

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await fixture.whenStable();
    expect(popover.classList.contains('is-open')).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    // Navigating to a route inside «Більше» closes the menu and marks «Більше» active.
    trigger.click();
    await fixture.whenStable();
    expect(popover.classList.contains('is-open')).toBe(true);

    await router.navigateByUrl('/sets');
    await fixture.whenStable();
    expect(popover.classList.contains('is-open')).toBe(false);
    expect(trigger.classList.contains('active')).toBe(true);

    const setsLink = popover.querySelector<HTMLAnchorElement>('a[href="/sets"]');
    expect(setsLink?.getAttribute('aria-current')).toBe('page');

    await router.navigateByUrl('/passports');
    await fixture.whenStable();
    expect(trigger.classList.contains('active')).toBe(true);
    expect(popover.querySelector('a[href="/passports"]')?.getAttribute('aria-current')).toBe(
      'page',
    );

    // Sub-route under Symbols (/vocabulary) also keeps «Більше» active.
    await router.navigateByUrl('/vocabulary');
    await fixture.whenStable();
    expect(trigger.classList.contains('active')).toBe(true);

    // «Про проєкт» (/about) also marks «Більше» and its menu link active.
    await router.navigateByUrl('/about');
    await fixture.whenStable();
    expect(trigger.classList.contains('active')).toBe(true);
    const aboutLink = popover.querySelector<HTMLAnchorElement>('a[href="/about"]');
    expect(aboutLink?.getAttribute('aria-current')).toBe('page');

    // Returning to a primary route clears active state on «Більше».
    await router.navigateByUrl('/stories');
    await fixture.whenStable();
    expect(trigger.classList.contains('active')).toBe(false);
  });

  it('opens the theme popover, selects a theme, and returns focus to the trigger', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const themeService = TestBed.inject(ThemeService);

    const trigger = el.querySelector<HTMLButtonElement>('.theme-trigger');
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');

    trigger?.click();
    await fixture.whenStable();

    expect(trigger?.getAttribute('aria-expanded')).toBe('true');
    const popover = el.querySelector<HTMLDivElement>('#theme-popover');
    expect(popover?.classList.contains('is-open')).toBe(true);

    const options = Array.from(el.querySelectorAll<HTMLButtonElement>('.theme-option'));
    const contrastOption = options.find((btn) => btn.textContent?.includes('Контраст'));
    contrastOption?.click();
    await fixture.whenStable();

    expect(themeService.theme()).toBe('contrast');
    expect(document.documentElement.getAttribute('data-theme')).toBe('contrast');
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(popover?.classList.contains('is-open')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('closes the theme popover on Escape and returns focus to the trigger button', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    const trigger = el.querySelector<HTMLButtonElement>('.theme-trigger');
    const popover = el.querySelector<HTMLDivElement>('#theme-popover');

    trigger?.click();
    await fixture.whenStable();
    expect(popover?.classList.contains('is-open')).toBe(true);

    popover?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();

    expect(popover?.classList.contains('is-open')).toBe(false);
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });

  it('supports arrow-key navigation across theme menu options', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    const trigger = el.querySelector<HTMLButtonElement>('.theme-trigger');
    const popover = el.querySelector<HTMLDivElement>('#theme-popover');
    const options = Array.from(el.querySelectorAll<HTMLButtonElement>('.theme-option'));

    trigger?.click();
    await fixture.whenStable();
    expect(document.activeElement).toBe(options[0]);

    popover?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(options[1]);

    popover?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(options[4]);

    popover?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(options[3]);
  });

  it('renders a footer with a link to «Про проєкт» and ARASAAC attribution', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    const footer = el.querySelector('footer.app-footer');
    expect(footer).not.toBeNull();
    expect(footer?.classList.contains('no-print')).toBe(true);
    const aboutLink = footer?.querySelector<HTMLAnchorElement>('a[href="/about"]');
    expect(aboutLink?.textContent?.trim()).toBe('Про проєкт');
    expect(footer?.textContent).toContain('ARASAAC');
    expect(footer?.textContent).toContain('Sergio Palao');
  });

  it('keeps the footer invisible until the first navigation has finished', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const footer = (fixture.nativeElement as HTMLElement).querySelector('footer.app-footer');
    expect(footer?.classList.contains('unrouted')).toBe(true);

    await TestBed.inject(Router).navigateByUrl('/');
    await fixture.whenStable();
    expect(footer?.classList.contains('unrouted')).toBe(false);
  });

  it('hides shell only during an active kid session on allowed routes, not on raw ?from=kid without a session', async () => {
    const router = TestBed.inject(Router);
    const kidSession = TestBed.inject(KidSession);

    // Without an active session, ?from=kid on adult or standalone routes must NOT hide the shell.
    await router.navigateByUrl('/settings?from=kid');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('header.app-header')).not.toBeNull();
    expect(el.querySelector('footer.app-footer')).not.toBeNull();

    await router.navigateByUrl('/timer?from=kid&duration=300');
    await fixture.whenStable();
    expect(el.querySelector('header.app-header')).not.toBeNull();
    expect(el.querySelector('footer.app-footer')).not.toBeNull();

    await router.navigateByUrl('/kid/setup');
    await fixture.whenStable();
    expect(el.querySelector('header.app-header')).not.toBeNull();
    expect(el.querySelector('footer.app-footer')).not.toBeNull();

    // Entering /kid activates the session and hides the shell.
    await router.navigateByUrl('/kid');
    await fixture.whenStable();
    expect(kidSession.active()).toBe(true);
    expect(el.querySelector('header.app-header')).toBeNull();
    expect(el.querySelector('footer.app-footer')).toBeNull();
    expect(el.querySelector('nav')).toBeNull();

    await router.navigateByUrl('/timer?from=kid&duration=300');
    await fixture.whenStable();
    expect(el.querySelector('header.app-header')).toBeNull();
    expect(el.querySelector('footer.app-footer')).toBeNull();

    // Dropping ?from=kid during an active session redirects back to /kid and keeps the shell hidden.
    await router.navigateByUrl('/timer');
    await fixture.whenStable();
    expect(router.url).toBe('/kid');
    expect(el.querySelector('header.app-header')).toBeNull();

    // Ending the session restores the normal shell on adult routes.
    kidSession.end();
    await router.navigateByUrl('/timer');
    await fixture.whenStable();
    expect(router.url).toBe('/timer');
    expect(el.querySelector('header.app-header')).not.toBeNull();
    expect(el.querySelector('footer.app-footer')).not.toBeNull();
  });

  it('renders no shell and inerts the page when a session is active on a stale adult route', async () => {
    const router = TestBed.inject(Router);
    const kidSession = TestBed.inject(KidSession);

    await router.navigateByUrl('/settings');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('header.app-header')).not.toBeNull();
    expect(el.querySelector('main.app-main')?.hasAttribute('inert')).toBe(false);

    // A cached adult page is shown while the tab's session is active: nothing adult may be usable.
    kidSession.start();
    await fixture.whenStable();
    expect(router.url).toBe('/settings');
    for (const selector of ['header.app-header', 'footer.app-footer', 'nav', '.update-banner']) {
      expect(el.querySelector(selector), selector).toBeNull();
    }
    expect(el.querySelector('a[href="/about"]')).toBeNull();
    const main = el.querySelector('main.app-main')!;
    expect(main.hasAttribute('inert')).toBe(true);
    expect((main as HTMLElement).hidden).toBe(true);

    kidSession.end();
  });

  it('keeps an update ready banner visible after exiting a kid session', async () => {
    const versionUpdates = new Subject<VersionEvent>();
    const unrecoverable = new Subject<UnrecoverableStateEvent>();
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        {
          provide: SwUpdate,
          useValue: { versionUpdates, unrecoverable, activateUpdate: async () => true },
        },
      ],
    }).compileComponents();

    const router = TestBed.inject(Router);
    const kidSession = TestBed.inject(KidSession);
    kidSession.start();
    await router.navigateByUrl('/kid');

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    // Banner is hidden during kid session even when a new version becomes ready.
    versionUpdates.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'a' },
      latestVersion: { hash: 'b' },
    });
    await fixture.whenStable();
    expect(el.querySelector('.update-banner')).toBeNull();

    // After adult exits kid mode, the ready update banner is displayed.
    kidSession.end();
    await router.navigateByUrl('/kid/setup');
    await fixture.whenStable();
    expect(el.querySelector('.update-banner')?.textContent).toContain('Доступна нова версія');
  });
});
