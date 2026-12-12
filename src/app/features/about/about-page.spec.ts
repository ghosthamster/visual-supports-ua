import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { version as packageVersion } from '../../../../package.json';
import { AboutPage } from './about-page';

describe('AboutPage', () => {
  it('renders features, local data info, ARASAAC attribution, tips, feedback placeholder, and version', async () => {
    await TestBed.configureTestingModule({
      imports: [AboutPage],
      providers: [provideRouter([])],
    }).compileComponents();

    const fixture = TestBed.createComponent(AboutPage);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';

    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Про проєкт');
    expect(el.querySelectorAll('section[aria-labelledby]').length).toBeGreaterThanOrEqual(6);

    // Features
    expect(text).toContain('Візуальні дошки');
    expect(text).toContain('Набори карток');
    expect(text).toContain('Соціальні історії');
    expect(text).toContain('Друковані завдання');
    expect(text).toContain('Візуальний таймер');
    expect(text).toContain('Формати друку');
    expect(text).toContain('Робота офлайн (PWA)');

    // Data & privacy
    expect(text).toContain('IndexedDB');
    expect(text).toContain('Власні фотографії ніколи не залишають пристрій');
    expect(text).toContain('Посилання для обміну не містять фото');
    const backupLink = el.querySelector<HTMLAnchorElement>('a[href="/settings#backup"]');
    expect(backupLink).not.toBeNull();

    // Attribution
    expect(text).toContain('Sergio Palao');
    expect(text).toContain('ARASAAC');
    expect(text).toContain('Уряд Арагону');
    expect(text).toContain('CC BY-NC-SA 4.0');
    const arasaacLink = el.querySelector<HTMLAnchorElement>('a[href="https://arasaac.org"]');
    expect(arasaacLink).not.toBeNull();

    // Install & print tips
    expect(text).toContain('Android (Chrome)');
    expect(text).toContain('На початковий екран');
    expect(text).toContain('Фактичний розмір / 100%');
    expect(text).toContain('колонтитули');
    expect(text).toContain('Ламінування');

    // Feedback placeholder (no invented email or link) and version
    expect(text).toContain('Зворотний зв’язок: незабаром');
    expect(el.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(text).toContain(packageVersion);
  });
});
