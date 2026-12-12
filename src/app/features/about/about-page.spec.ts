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

    // Features (matching main)
    expect(text).toContain('Візуальні дошки');
    expect(text).toContain('По одному кроку');
    expect(text).toContain('Тиждень');
    expect(text).toContain('Готові дошки');
    expect(text).toContain('Шкали');
    expect(text).toContain('Набори карток');
    expect(text).toContain('Соціальні історії');
    expect(text).toContain('Дошки спілкування');
    expect(text).toContain('озвученням українською');
    expect(text).toContain('Ігри');
    expect(text).toContain('Що спочатку?');
    expect(text).toContain('Друковані завдання');
    expect(text).toContain('Послідовність');
    expect(text).toContain('Озвучення й записи голосу');
    expect(text).toContain('Візуальний таймер');
    expect(text).toContain('Дитячий екран');
    expect(text).toContain('Обмін дошками');
    expect(text).toContain('файлу або короткого посилання');
    expect(text).toContain('Формати друку');
    expect(text).toContain('Теми оформлення');
    expect(text).toContain('Робота офлайн (PWA)');
    expect(text).toContain('уже використані піктограми працюють без інтернету');
    expect(text).toContain('інтернет потрібен лише для пошуку нових малюнків');

    // Data & privacy
    expect(text).toContain('IndexedDB');
    expect(text).toContain('Aoede');
    expect(text).toContain('власних файлів застосунку');
    expect(text).toContain('Власні записи голосу');
    expect(text).not.toContain('ніколи не залишають пристрій');
    expect(text).not.toContain('слотами');
    expect(text).toContain('Застосунок нічого не надсилає автоматично');
    expect(text).toContain('Резервні копії містять ваші фото');
    expect(text).toContain('до файлу дошки їх можна додати за бажанням');
    expect(text).toContain('Посилання на дошку не містить фото');
    expect(text).toContain('порожніми місцями з підписами');
    expect(text).toContain('не пишіть у них імен дітей');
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
    expect(text).toContain('в окремому вікні');
    expect(text).not.toContain('на весь екран');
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
