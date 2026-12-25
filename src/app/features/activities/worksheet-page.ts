import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { JUST_SAVED } from '../../core/worksheet';
import { ActivitiesPage } from './activities-page';
import { WorksheetSession } from './worksheet-session';

/** A saved worksheet at its own address: the page of worksheets, started again for each version. */
@Component({
  selector: 'app-worksheet-page',
  imports: [ActivitiesPage, RouterLink],
  providers: [WorksheetSession],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (version of versions(); track version.id + version.updatedAt) {
      <app-activities-page />
    } @empty {
      <h1>Завдання</h1>
      @if (session.error(); as error) {
        <p role="alert">{{ error }}</p>
        <a class="vs-btn" routerLink="/activities">До всіх завдань</a>
      } @else {
        <p role="status">Відкриваємо завдання…</p>
      }
    }
  `,
  host: {
    '(window:beforeunload)': 'guardUnload($event)',
    '(window:pagehide)': 'session.flush()',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
})
export class WorksheetPage {
  readonly session = inject(WorksheetSession);
  protected readonly versions = computed(() => {
    const loaded = this.session.loaded();
    return loaded ? [loaded] : [];
  });

  constructor() {
    this.session.justSaved = inject(Router).currentNavigation()?.extras.info === JUST_SAVED;
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed())
      .subscribe((params) => this.session.open(params.get('id')!));
  }

  protected guardUnload(event: BeforeUnloadEvent): void {
    if (!this.session.hasUnsaved()) return;
    event.preventDefault();
    // While the browser asks and loads the next page there is time to store the last change.
    void this.session.flush();
  }

  /** A phone may drop a hidden page without a word. */
  protected onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') void this.session.flush();
  }
}
