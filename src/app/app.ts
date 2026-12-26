import { ViewportScroller } from '@angular/common';
import {
  Component,
  computed,
  DOCUMENT,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { AppUpdate, AppUpdateService } from './core/app-update';
import { isChunkLoadError, PageLoad } from './core/page-load-failure';
import { ThemePreference, ThemeService } from './core/theme.service';
import { KidSetupTrip } from './features/kid-home/kid-setup-trip';
import { isKidRootUrl } from './features/kid-home/kid-lock';
import { isKidAllowedRoute, KidSession } from './features/kid-home/kid-session';

export type NavIcon =
  | 'boards'
  | 'stories'
  | 'activities'
  | 'talk'
  | 'scales'
  | 'passports'
  | 'number-shapes'
  | 'paper'
  | 'syllables'
  | 'keyrings'
  | 'sets'
  | 'symbols'
  | 'games'
  | 'timer'
  | 'kid'
  | 'shelter'
  | 'start'
  | 'settings'
  | 'about';

export type MoreNavGroupId = 'child' | 'communication' | 'learning' | 'cards' | 'app';

export interface NavItem {
  readonly path: string;
  readonly label: string;
  readonly icon: NavIcon;
  readonly exact?: boolean;
  /** Section of the «Більше» menu the item is listed under. */
  readonly group?: MoreNavGroupId;
  /** Additional route prefixes that mark this item (and «Більше») active. */
  readonly matchPrefixes?: readonly string[];
}

export const PRIMARY_NAV_ITEMS: readonly NavItem[] = [
  {
    path: '/',
    label: 'Дошки',
    icon: 'boards',
    exact: true,
    // The ready-made gallery and the board pages belong to the boards section.
    matchPrefixes: ['/templates', '/board'],
  },
  { path: '/stories', label: 'Історії', icon: 'stories' },
  { path: '/activities', label: 'Завдання', icon: 'activities' },
  { path: '/talk', label: 'Спілкування', icon: 'talk' },
];

export const MORE_NAV_ITEMS: readonly NavItem[] = [
  {
    path: '/kid/setup',
    label: 'Дитячий екран',
    icon: 'kid',
    matchPrefixes: ['/kid'],
    group: 'child',
  },
  { path: '/shelter', label: 'Укриття', icon: 'shelter', group: 'child' },
  { path: '/games', label: 'Ігри на екрані', icon: 'games', group: 'child' },
  { path: '/timer', label: 'Таймер', icon: 'timer', group: 'child' },
  { path: '/scales', label: 'Шкали емоцій', icon: 'scales', group: 'communication' },
  { path: '/keyrings', label: 'Картки на брелок', icon: 'keyrings', group: 'communication' },
  { path: '/passports', label: 'Паспорт дитини', icon: 'passports', group: 'communication' },
  { path: '/number-shapes', label: 'Числові фігури', icon: 'number-shapes', group: 'learning' },
  { path: '/syllables', label: 'Читання по складах', icon: 'syllables', group: 'learning' },
  { path: '/paper', label: 'Папір для письма', icon: 'paper', group: 'learning' },
  { path: '/sets', label: 'Набори карток', icon: 'sets', group: 'cards' },
  {
    path: '/symbols',
    label: 'Символи',
    icon: 'symbols',
    matchPrefixes: ['/vocabulary'],
    group: 'cards',
  },
  { path: '/start', label: 'Як почати', icon: 'start', group: 'app' },
  { path: '/settings', label: 'Налаштування', icon: 'settings', group: 'app' },
  { path: '/about', label: 'Про проєкт', icon: 'about', group: 'app' },
];

const MORE_NAV_GROUP_LABELS: readonly { readonly id: MoreNavGroupId; readonly label: string }[] = [
  { id: 'child', label: 'Дитині' },
  { id: 'communication', label: 'Спілкування й емоції' },
  { id: 'learning', label: 'Навчання' },
  { id: 'cards', label: 'Картки й символи' },
  { id: 'app', label: 'Додаток' },
];

export const MORE_NAV_GROUPS = MORE_NAV_GROUP_LABELS.map((group) => ({
  ...group,
  items: MORE_NAV_ITEMS.filter((item) => item.group === group.id),
}));

function urlPath(url: string): string {
  // Drop query, fragment and matrix params (`/stories;view=list`) so section matching sees the path.
  return url.split(/[?#]/)[0].replace(/;[^/]*/g, '') || '/';
}

function urlMatchesPrefix(url: string, prefix: string): boolean {
  const path = urlPath(url);
  return path === prefix || path.startsWith(`${prefix}/`);
}

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, AppUpdate],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
  host: {
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
    '(document:keydown.escape)': 'onDocumentEscape($event)',
    '(window:resize)': 'onWindowResize()',
  },
})
export class App {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly kidSession = inject(KidSession);
  // Keep the update service subscribed even while <app-update> is unmounted in kid mode.
  protected readonly updateService = inject(AppUpdateService);
  protected readonly pageLoad = inject(PageLoad);
  protected readonly themeService = inject(ThemeService);
  protected readonly kidSetupTrip = inject(KidSetupTrip);

  protected readonly primaryNavItems = PRIMARY_NAV_ITEMS;
  protected readonly moreNavItems = MORE_NAV_ITEMS;
  protected readonly moreNavGroups = MORE_NAV_GROUPS;

  private readonly mainNav = viewChild<ElementRef<HTMLElement>>('mainNav');
  private readonly moreTrigger = viewChild<ElementRef<HTMLButtonElement>>('moreTrigger');
  private readonly morePopover = viewChild<ElementRef<HTMLDivElement>>('morePopover');
  private readonly themeTrigger = viewChild<ElementRef<HTMLButtonElement>>('themeTrigger');
  private readonly themePopover = viewChild<ElementRef<HTMLDivElement>>('themePopover');

  private readonly currentUrl = signal(this.initialUrl());
  /**
   * False until the first navigation settles. The footer stays invisible until then: before the
   * page's chunk has loaded the footer sits high on the screen and would jump when the page fills in.
   */
  protected readonly routed = signal(this.router.navigated);
  private readonly routeVersion = signal(0);
  private readonly routeReady = signal(this.router.navigated);
  /**
   * The whole shell (header, «Більше» menu, footer, update banner) is absent for as long as a
   * child session is active, whatever the current route: if a stale or cached adult page shows
   * up, it must not offer a single adult link while `KidLock` redirects away.
   */
  protected readonly isKidShell = computed(() => this.kidSession.active());
  /** A session is active but the router rests on an adult route (a redirect is imminent). */
  protected readonly kidRouteBlocked = computed(() => {
    this.routeVersion();
    if (!this.kidSession.active() || !this.routeReady()) return false;
    return !isKidAllowedRoute(this.router.routerState.snapshot.root);
  });

  protected readonly moreMenuOpen = signal(false);
  protected readonly morePopoverTop = signal<number | null>(null);
  protected readonly morePopoverRight = signal<number | null>(null);
  protected readonly moreSheetBottom = signal<number | null>(null);

  protected readonly themeMenuOpen = signal(false);
  protected readonly popoverTop = signal<number | null>(null);
  protected readonly popoverRight = signal<number | null>(null);

  protected readonly isMoreRouteActive = computed(() => {
    const url = this.currentUrl();
    return this.moreNavItems.some((item) =>
      [item.path, ...(item.matchPrefixes ?? [])].some((prefix) => urlMatchesPrefix(url, prefix)),
    );
  });

  protected readonly currentOptionLabel = computed(() => {
    const active = this.themeService.theme();
    return this.themeService.options.find((opt) => opt.id === active)?.labelUk ?? 'Авто';
  });

  protected readonly themeButtonLabel = computed(
    () => `Тема оформлення: ${this.currentOptionLabel()}. Відкрити меню вибору теми`,
  );

  constructor() {
    // Angular's anchor scrolling uses window.scrollTo, which ignores CSS scroll-margin-top.
    inject(ViewportScroller).setOffset(() => {
      const header = this.document.querySelector('header.app-header');
      const win = this.document.defaultView;
      if (!header || !win || win.getComputedStyle(header).position !== 'sticky') return [0, 0];
      const height = Math.round(header.getBoundingClientRect().height);
      return [0, height > 0 ? height + 16 : 0];
    });
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.pageLoad.started(event.url);
        if (this.moreMenuOpen()) this.closeMoreMenu(false);
        if (this.themeMenuOpen()) this.closeThemeMenu(false);
      } else if (event instanceof NavigationEnd) {
        this.currentUrl.set(event.urlAfterRedirects);
        this.routeReady.set(true);
        this.routeVersion.update((v) => v + 1);
        this.pageLoad.failed.set(null);
      } else if (
        event instanceof NavigationError &&
        isChunkLoadError(event.error) &&
        // `KidLock` takes a child back to /kid, without a message. Only when /kid itself fails and
        // no page of the child is on the screen, it would stay blank.
        (!this.kidSession.active() ||
          (isKidRootUrl(event.url) && !isKidAllowedRoute(this.router.routerState.snapshot.root)))
      ) {
        // Before the first page there is nothing under the message, nor in a child session.
        this.pageLoad.report(event.url, this.router.navigated && !this.kidSession.active());
      }
      if (
        event instanceof NavigationEnd ||
        event instanceof NavigationCancel ||
        event instanceof NavigationError
      ) {
        this.routed.set(true);
      }
    });
  }

  protected isPrimaryItemActive(item: NavItem): boolean {
    const url = this.currentUrl();
    if (item.exact && urlPath(url) === item.path) return true;
    const prefixes = item.exact ? [] : [item.path];
    return [...prefixes, ...(item.matchPrefixes ?? [])].some((prefix) =>
      urlMatchesPrefix(url, prefix),
    );
  }

  protected isMoreItemActive(item: NavItem): boolean {
    const url = this.currentUrl();
    return [item.path, ...(item.matchPrefixes ?? [])].some((prefix) =>
      urlMatchesPrefix(url, prefix),
    );
  }

  protected toggleMoreMenu(): void {
    if (this.moreMenuOpen()) {
      this.closeMoreMenu(false);
    } else {
      this.openMoreMenu();
    }
  }

  protected openMoreMenu(): void {
    if (this.themeMenuOpen()) {
      this.closeThemeMenu(false);
    }
    this.updateMorePopoverPosition();
    this.moreMenuOpen.set(true);

    const popover = this.morePopover()?.nativeElement;
    if (popover) {
      popover.classList.add('is-open');
      if (typeof popover.showPopover === 'function') {
        try {
          if (!popover.matches(':popover-open')) {
            popover.showPopover();
          }
        } catch {
          // Ignore if already open or unsupported in test environment.
        }
      }
      this.updateMorePopoverPosition(); // Now its width is known.
      this.focusActiveMoreItem();
    }
  }

  private focusAfterMoreTrigger(): void {
    const trigger = this.moreTrigger()?.nativeElement;
    if (!trigger) return;
    const focusable = Array.from(
      this.document.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter(
      (element) =>
        element.offsetParent !== null &&
        !element.closest('[popover]') &&
        trigger.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    (focusable[0] ?? trigger).focus();
  }

  protected closeMoreMenu(returnFocus: boolean): void {
    const popover = this.morePopover()?.nativeElement;
    this.moreMenuOpen.set(false);
    // «is-open» is added by hand on open. If the menu closes before change detection has run, the
    // class binding never sees a change and would leave the closed menu displayed.
    popover?.classList.remove('is-open');

    if (popover && typeof popover.hidePopover === 'function') {
      try {
        if (popover.matches(':popover-open')) {
          popover.hidePopover();
        }
      } catch {
        // Ignore if already closed.
      }
    }

    if (returnFocus) {
      this.moreTrigger()?.nativeElement.focus();
    }
  }

  protected onMorePopoverToggle(event: Event): void {
    const toggleEvent = event as Event & { newState?: 'open' | 'closed' };
    if (toggleEvent.newState === 'open') {
      this.moreMenuOpen.set(true);
      this.updateMorePopoverPosition();
    } else if (toggleEvent.newState === 'closed') {
      const wasOpen = this.moreMenuOpen();
      this.moreMenuOpen.set(false);
      if (wasOpen && this.document.activeElement === this.document.body) {
        this.moreTrigger()?.nativeElement.focus();
      }
    }
  }

  protected onMoreMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeMoreMenu(true);
      return;
    }

    const items = this.getMoreMenuItems();
    if (!items.length) {
      return;
    }

    const currentIndex = items.findIndex((item) => item === this.document.activeElement);

    if (event.key === 'Tab') {
      if (event.shiftKey && currentIndex <= 0) {
        event.preventDefault();
        this.closeMoreMenu(true);
      } else if (!event.shiftKey && currentIndex === items.length - 1) {
        // The popover sits outside the tab order next to its trigger; move on explicitly so
        // focus does not fall back to <body> when it closes.
        event.preventDefault();
        this.closeMoreMenu(false);
        this.focusAfterMoreTrigger();
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(currentIndex + 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  }

  protected toggleThemeMenu(): void {
    if (this.themeMenuOpen()) {
      this.closeThemeMenu(false);
    } else {
      this.openThemeMenu();
    }
  }

  protected openThemeMenu(): void {
    if (this.moreMenuOpen()) {
      this.closeMoreMenu(false);
    }
    this.updatePopoverPosition();
    this.themeMenuOpen.set(true);

    const popover = this.themePopover()?.nativeElement;
    if (popover) {
      popover.classList.add('is-open');
      if (typeof popover.showPopover === 'function') {
        try {
          if (!popover.matches(':popover-open')) {
            popover.showPopover();
          }
        } catch {
          // Ignore if already open or unsupported in test environment.
        }
      }
      this.focusActiveOption();
    }
  }

  protected closeThemeMenu(returnFocus: boolean): void {
    const popover = this.themePopover()?.nativeElement;
    this.themeMenuOpen.set(false);
    // «is-open» is added by hand on open. If the menu closes before change detection has run, the
    // class binding never sees a change and would leave the closed menu displayed.
    popover?.classList.remove('is-open');

    if (popover && typeof popover.hidePopover === 'function') {
      try {
        if (popover.matches(':popover-open')) {
          popover.hidePopover();
        }
      } catch {
        // Ignore if already closed.
      }
    }

    if (returnFocus) {
      this.themeTrigger()?.nativeElement.focus();
    }
  }

  protected selectTheme(preference: ThemePreference): void {
    this.themeService.setTheme(preference);
    this.closeThemeMenu(true);
  }

  protected onPopoverToggle(event: Event): void {
    const toggleEvent = event as Event & { newState?: 'open' | 'closed' };
    if (toggleEvent.newState === 'open') {
      this.themeMenuOpen.set(true);
      this.updatePopoverPosition();
    } else if (toggleEvent.newState === 'closed') {
      const wasOpen = this.themeMenuOpen();
      this.themeMenuOpen.set(false);
      if (wasOpen && this.document.activeElement === this.document.body) {
        this.themeTrigger()?.nativeElement.focus();
      }
    }
  }

  protected onMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeThemeMenu(true);
      return;
    }

    if (event.key === 'Tab') {
      this.closeThemeMenu(false);
      return;
    }

    const items = this.getMenuItems();
    if (!items.length) {
      return;
    }

    const currentIndex = items.findIndex((item) => item === this.document.activeElement);

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(currentIndex + 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  }

  protected onDocumentEscape(event: Event): void {
    if (this.moreMenuOpen()) {
      event.preventDefault();
      this.closeMoreMenu(true);
    } else if (this.themeMenuOpen()) {
      event.preventDefault();
      this.closeThemeMenu(true);
    }
  }

  protected onDocumentPointerDown(event: Event): void {
    const target = event.target as Node | null;
    if (!target) {
      return;
    }

    if (this.moreMenuOpen()) {
      const popover = this.morePopover()?.nativeElement;
      const trigger = this.moreTrigger()?.nativeElement;
      if (popover && trigger && !popover.contains(target) && !trigger.contains(target)) {
        this.closeMoreMenu(false);
      }
    }

    if (this.themeMenuOpen()) {
      const popover = this.themePopover()?.nativeElement;
      const trigger = this.themeTrigger()?.nativeElement;
      if (popover && trigger && !popover.contains(target) && !trigger.contains(target)) {
        this.closeThemeMenu(false);
      }
    }
  }

  protected onWindowResize(): void {
    if (this.moreMenuOpen()) {
      this.updateMorePopoverPosition();
    }
    if (this.themeMenuOpen()) {
      this.updatePopoverPosition();
    }
  }

  private getMoreMenuItems(): HTMLAnchorElement[] {
    const popover = this.morePopover()?.nativeElement;
    if (!popover) {
      return [];
    }
    return Array.from(popover.querySelectorAll<HTMLAnchorElement>('a.more-menu-link'));
  }

  private focusActiveMoreItem(): void {
    const items = this.getMoreMenuItems();
    const active = items.find((item) => item.classList.contains('active'));
    (active ?? items[0])?.focus();
  }

  private updateMorePopoverPosition(): void {
    const trigger = this.moreTrigger()?.nativeElement;
    const nav = this.mainNav()?.nativeElement;
    const win = this.document.defaultView;
    if (!trigger || !win) {
      return;
    }
    if (win.innerWidth < 640 && nav) {
      const navRect = nav.getBoundingClientRect();
      this.moreSheetBottom.set(Math.round(navRect.height + 8));
      this.morePopoverTop.set(null);
      this.morePopoverRight.set(null);
      return;
    }
    const rect = trigger.getBoundingClientRect();
    this.moreSheetBottom.set(null);
    this.morePopoverTop.set(Math.round(rect.bottom + 8));
    // With large text the button may stand at the left; the menu must not go off the page there.
    const menuWidth = this.morePopover()?.nativeElement.offsetWidth ?? 0;
    const right = Math.min(win.innerWidth - rect.right, win.innerWidth - menuWidth - 8);
    this.morePopoverRight.set(Math.max(8, Math.round(right)));
  }

  private getMenuItems(): HTMLButtonElement[] {
    const popover = this.themePopover()?.nativeElement;
    if (!popover) {
      return [];
    }
    return Array.from(popover.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
  }

  private focusActiveOption(): void {
    const items = this.getMenuItems();
    const active = items.find((item) => item.getAttribute('aria-checked') === 'true');
    (active ?? items[0])?.focus();
  }

  private initialUrl(): string {
    const loc = this.document.defaultView?.location;
    if (this.router.navigated || !loc) return this.router.url;
    return `${loc.pathname}${loc.search}`;
  }

  private updatePopoverPosition(): void {
    const trigger = this.themeTrigger()?.nativeElement;
    const win = this.document.defaultView;
    if (!trigger || !win) {
      return;
    }
    const rect = trigger.getBoundingClientRect();
    this.popoverTop.set(Math.round(rect.bottom + 8));
    this.popoverRight.set(Math.max(8, Math.round(win.innerWidth - rect.right)));
  }
}
