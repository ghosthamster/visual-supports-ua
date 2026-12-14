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
import { ThemePreference, ThemeService } from './core/theme.service';
import { isKidAllowedRoute, KidSession } from './features/kid-home/kid-session';

export type NavIcon =
  | 'boards'
  | 'stories'
  | 'activities'
  | 'talk'
  | 'templates'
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
  | 'themes'
  | 'settings'
  | 'about';

export interface NavItem {
  readonly path: string;
  readonly label: string;
  readonly icon: NavIcon;
  readonly exact?: boolean;
  /** Additional route prefixes that mark this item (and «Більше») active. */
  readonly matchPrefixes?: readonly string[];
}

export const PRIMARY_NAV_ITEMS: readonly NavItem[] = [
  { path: '/', label: 'Дошки', icon: 'boards', exact: true },
  { path: '/stories', label: 'Історії', icon: 'stories' },
  { path: '/activities', label: 'Завдання', icon: 'activities' },
  { path: '/talk', label: 'Спілкування', icon: 'talk' },
];

export const MORE_NAV_ITEMS: readonly NavItem[] = [
  { path: '/templates', label: 'Готові дошки', icon: 'templates' },
  { path: '/scales', label: 'Шкали', icon: 'scales' },
  { path: '/passports', label: 'Паспорт дитини', icon: 'passports' },
  { path: '/paper', label: 'Папір для письма', icon: 'paper' },
  { path: '/syllables', label: 'Склади', icon: 'syllables' },
  { path: '/keyrings', label: 'Картки на брелок', icon: 'keyrings' },
  { path: '/sets', label: 'Набори', icon: 'sets' },
  { path: '/symbols', label: 'Символи', icon: 'symbols', matchPrefixes: ['/vocabulary'] },
  { path: '/number-shapes', label: 'Числові фігури', icon: 'number-shapes' },
  { path: '/games', label: 'Ігри', icon: 'games' },
  { path: '/timer', label: 'Таймер', icon: 'timer' },
  { path: '/kid/setup', label: 'Дитячий екран', icon: 'kid', matchPrefixes: ['/kid'] },
  { path: '/themes', label: 'Теми', icon: 'themes' },
  { path: '/settings', label: 'Налаштування', icon: 'settings' },
  { path: '/about', label: 'Про проєкт', icon: 'about' },
];

function urlMatchesPrefix(url: string, prefix: string): boolean {
  const path = url.split(/[?#]/)[0] || '/';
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
  protected readonly themeService = inject(ThemeService);

  protected readonly primaryNavItems = PRIMARY_NAV_ITEMS;
  protected readonly moreNavItems = MORE_NAV_ITEMS;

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
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart) {
        if (this.moreMenuOpen()) this.closeMoreMenu(false);
        if (this.themeMenuOpen()) this.closeThemeMenu(false);
      } else if (event instanceof NavigationEnd) {
        this.currentUrl.set(event.urlAfterRedirects);
        this.routeReady.set(true);
        this.routeVersion.update((v) => v + 1);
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
    this.morePopoverRight.set(Math.max(8, Math.round(win.innerWidth - rect.right)));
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
