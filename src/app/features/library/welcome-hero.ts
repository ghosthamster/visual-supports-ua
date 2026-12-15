import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-welcome-hero',
  imports: [RouterLink],
  templateUrl: './welcome-hero.html',
  styleUrl: './welcome-hero.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'no-print',
  },
})
export class WelcomeHero {
  readonly createBoard = output<void>();
  readonly useTemplate = output<void>();
  readonly dismiss = output<void>();
}
