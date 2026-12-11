import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ThemeService } from './core/theme.service';

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  protected readonly themeService = inject(ThemeService);

  protected readonly isNight = computed(() => this.themeService.resolvedTheme() === 'night');
  protected readonly quickToggleLabel = computed(() =>
    this.isNight() ? 'Перемкнути на денну тему' : 'Перемкнути на нічну тему',
  );
}
