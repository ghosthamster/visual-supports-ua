import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from './app';
import { routes } from './app.routes';
import { ThemeService } from './core/theme.service';

describe('App', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes)],
    }).compileComponents();
  });

  it('renders brand, nav links with aria-current, and a single theme menu button', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.brand')?.textContent).toContain('Візуальні підтримки');

    const navLinks = Array.from(el.querySelectorAll<HTMLAnchorElement>('.main-nav a'));
    expect(navLinks).toHaveLength(7);
    expect(navLinks.some((a) => a.textContent?.includes('Завдання'))).toBe(true);
    expect(navLinks[0]?.getAttribute('aria-current')).toBe('page');
    expect(navLinks[1]?.getAttribute('aria-current')).toBeNull();
    expect(navLinks.some((a) => a.textContent?.includes('Набори'))).toBe(true);
    expect(navLinks.some((a) => a.textContent?.includes('Історії'))).toBe(true);
    expect(el.querySelector<HTMLAnchorElement>('#theme-popover a.theme-showcase-link')).not.toBeNull();
    expect(navLinks.at(-1)?.getAttribute('aria-label')).toBe('Налаштування');
    expect(navLinks.at(-1)?.querySelector('.nav-label--short')?.textContent?.trim()).toBe('Опції');

    // Single 56px theme trigger button; no separate day/night quick toggle or segmented bar
    expect(el.querySelectorAll('.theme-trigger')).toHaveLength(1);
    expect(el.querySelector('.quick-toggle')).toBeNull();
    expect(el.querySelector('.theme-segmented')).toBeNull();

    const optionLabels = Array.from(el.querySelectorAll('.theme-option .option-label')).map((n) =>
      n.textContent?.trim(),
    );
    expect(optionLabels).toEqual(['Авто', 'День', 'Ніч', 'Спокійна', 'Контраст']);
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
});
