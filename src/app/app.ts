import { Component, computed, DOCUMENT, ElementRef, inject, signal, viewChild } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AppUpdate } from './core/app-update';
import { ThemePreference, ThemeService } from './core/theme.service';

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, AppUpdate],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
  host: {
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
    '(window:resize)': 'onWindowResize()',
  },
})
export class App {
  private readonly document = inject(DOCUMENT);
  protected readonly themeService = inject(ThemeService);

  private readonly themeTrigger = viewChild<ElementRef<HTMLButtonElement>>('themeTrigger');
  private readonly themePopover = viewChild<ElementRef<HTMLDivElement>>('themePopover');

  protected readonly themeMenuOpen = signal(false);
  protected readonly popoverTop = signal<number | null>(null);
  protected readonly popoverRight = signal<number | null>(null);

  protected readonly currentOptionLabel = computed(() => {
    const active = this.themeService.theme();
    return this.themeService.options.find((opt) => opt.id === active)?.labelUk ?? 'Авто';
  });

  protected readonly themeButtonLabel = computed(
    () => `Тема оформлення: ${this.currentOptionLabel()}. Відкрити меню вибору теми`,
  );

  protected toggleThemeMenu(): void {
    if (this.themeMenuOpen()) {
      this.closeThemeMenu(false);
    } else {
      this.openThemeMenu();
    }
  }

  protected openThemeMenu(): void {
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

  protected onDocumentPointerDown(event: Event): void {
    if (!this.themeMenuOpen()) {
      return;
    }
    const target = event.target as Node | null;
    const popover = this.themePopover()?.nativeElement;
    const trigger = this.themeTrigger()?.nativeElement;
    if (
      target &&
      popover &&
      trigger &&
      !popover.contains(target) &&
      !trigger.contains(target)
    ) {
      this.closeThemeMenu(false);
    }
  }

  protected onWindowResize(): void {
    if (this.themeMenuOpen()) {
      this.updatePopoverPosition();
    }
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
