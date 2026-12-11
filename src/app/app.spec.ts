import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from './app';
import { ThemeService } from './core/theme.service';

describe('App', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('renders the Ukrainian navigation and theme switcher', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('.brand')?.textContent).toContain('Візуальні підтримки');

    const labels = Array.from(el.querySelectorAll('.segment-btn')).map((btn) =>
      btn.textContent?.trim(),
    );
    expect(labels).toEqual(['Авто', 'День', 'Ніч', 'Спокійна', 'Контраст']);
  });

  it('switches themes when clicking segmented buttons and quick day/night toggle', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const themeService = TestBed.inject(ThemeService);

    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.segment-btn'));
    const calmBtn = buttons.find((b) => b.textContent?.includes('Спокійна'));
    calmBtn?.click();
    await fixture.whenStable();

    expect(themeService.theme()).toBe('calm');
    expect(document.documentElement.getAttribute('data-theme')).toBe('calm');

    const quickToggle = el.querySelector<HTMLButtonElement>('.quick-toggle');
    quickToggle?.click();
    await fixture.whenStable();

    expect(themeService.resolvedTheme()).toBe('night');
  });
});
