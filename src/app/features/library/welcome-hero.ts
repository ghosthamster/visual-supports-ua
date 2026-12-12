import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TemplateIllustration } from './template-illustration';
import { templates } from './templates';

@Component({
  selector: 'app-welcome-hero',
  imports: [RouterLink, TemplateIllustration],
  templateUrl: './welcome-hero.html',
  styleUrl: './welcome-hero.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'no-print',
  },
})
export class WelcomeHero {
  protected readonly items = templates;

  readonly createBoard = output<void>();
  readonly useTemplate = output<void>();
  readonly dismiss = output<void>();
}
