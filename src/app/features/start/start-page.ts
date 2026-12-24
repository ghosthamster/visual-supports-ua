import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DOCUMENT, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PrintHint } from '../boards/print-hint/print-hint';
import { GUIDE_LEAD, GUIDE_MORE, GUIDE_NOTE, GUIDE_SOURCES, GUIDE_STEPS } from './start-guide';

/** «Візуальний розклад: як почати»: a short guide for adults; it also prints on one A4 sheet. */
@Component({
  selector: 'app-start-page',
  imports: [NgTemplateOutlet, PrintHint, RouterLink],
  templateUrl: './start-page.html',
  styleUrl: './start-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StartPage {
  private readonly window = inject(DOCUMENT).defaultView;
  protected readonly lead = GUIDE_LEAD;
  protected readonly steps = GUIDE_STEPS;
  protected readonly more = GUIDE_MORE;
  protected readonly note = GUIDE_NOTE;
  protected readonly sources = GUIDE_SOURCES;

  protected print(): void {
    this.window?.print();
  }
}
