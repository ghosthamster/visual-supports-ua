import { Component, inject, signal } from '@angular/core';
import { ResolvedTheme, ThemeService } from '../../core/theme.service';

interface ShowcaseTheme {
  readonly id: ResolvedTheme;
  readonly nameUk: string;
  readonly badgeUk: string;
  readonly descriptionUk: string;
}

interface SwatchItem {
  readonly labelUk: string;
  readonly token: string;
}

interface MockSymbolCard {
  readonly step: 1 | 2 | 3;
  readonly headingUk: string;
  readonly labelUk: string;
  readonly imageUrl: string;
  readonly altUk: string;
}

@Component({
  selector: 'app-themes-showcase',
  templateUrl: './themes-showcase.html',
  styleUrl: './themes-showcase.scss',
})
export class ThemesShowcase {
  protected readonly themeService = inject(ThemeService);

  protected readonly themes: readonly ShowcaseTheme[] = [
    {
      id: 'day',
      nameUk: 'День',
      badgeUk: 'WCAG AA',
      descriptionUk: 'Тепла світла палітра для звичайного освітлення в класі.',
    },
    {
      id: 'night',
      nameUk: 'Ніч',
      badgeUk: 'WCAG AA',
      descriptionUk: 'Приглушена темна палітра без різких відблисків для сутінків і проєктора.',
    },
    {
      id: 'calm',
      nameUk: 'Спокійна',
      badgeUk: 'WCAG AA · Низьке сенсорне навантаження',
      descriptionUk: 'М’які приглушені пастелі, комфортні для дітей із сенсорною чутливістю.',
    },
    {
      id: 'contrast',
      nameUk: 'Контраст',
      badgeUk: 'WCAG AAA · CVI',
      descriptionUk: 'Чорне тло, яскравий жовтий та білий текст, товсті рамки для дітей зі слабким зором.',
    },
  ];

  protected readonly swatches: readonly SwatchItem[] = [
    { labelUk: 'Фон', token: '--color-bg' },
    { labelUk: 'Поверхня', token: '--color-surface' },
    { labelUk: 'Основний', token: '--color-primary' },
    { labelUk: 'Акцент', token: '--color-accent' },
    { labelUk: 'Успіх', token: '--color-success' },
    { labelUk: 'Небезпека', token: '--color-danger' },
    { labelUk: 'Крок 1', token: '--color-step-1' },
    { labelUk: 'Крок 2', token: '--color-step-2' },
    { labelUk: 'Крок 3', token: '--color-step-3' },
    { labelUk: 'Крок 4', token: '--color-step-4' },
  ];

  protected readonly mockCards: readonly MockSymbolCard[] = [
    {
      step: 1,
      headingUk: 'СПОЧАТКУ',
      labelUk: 'читати',
      imageUrl: 'https://static.arasaac.org/pictograms/25191/25191_500.png',
      altUk: 'Піктограма ARASAAC: книга (читати)',
    },
    {
      step: 2,
      headingUk: 'ПОТІМ',
      labelUk: 'вода',
      imageUrl: 'https://static.arasaac.org/pictograms/2248/2248_500.png',
      altUk: 'Піктограма ARASAAC: вода',
    },
    {
      step: 3,
      headingUk: 'ДАЛІ',
      labelUk: 'грати',
      imageUrl: 'https://static.arasaac.org/pictograms/23392/23392_500.png',
      altUk: 'Піктограма ARASAAC: грати',
    },
  ];

  private readonly doneCards = signal<ReadonlySet<string>>(new Set());

  protected isDone(themeId: ResolvedTheme, step: number): boolean {
    return this.doneCards().has(`${themeId}-${step}`);
  }

  protected toggleDone(themeId: ResolvedTheme, step: number): void {
    const key = `${themeId}-${step}`;
    this.doneCards.update((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }
}
