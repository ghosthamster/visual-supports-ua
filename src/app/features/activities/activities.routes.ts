import type { Routes } from '@angular/router';
import { ActivitiesPage } from './activities-page';
import { WorksheetPage } from './worksheet-page';

// Loaded together at the lazy route, to keep _headers under 100 rules.
export const ACTIVITIES_ROUTES: Routes = [
  { path: '', component: ActivitiesPage },
  {
    path: ':id',
    component: WorksheetPage,
    canDeactivate: [(page: WorksheetPage) => page.session.canLeave()],
    data: { title: 'Збережене завдання' },
  },
];
