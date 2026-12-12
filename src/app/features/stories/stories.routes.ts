import { type CanDeactivateFn, Routes } from '@angular/router';
import { kidSessionGuard } from '../kid-home/kid-session';
import type { StorySession } from './story-session';

const saveStory: CanDeactivateFn<{ session: StorySession }> = (page) => page.session.canLeave();

export const STORIES_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./stories-list-page').then((m) => m.StoriesListPage),
    data: { title: 'Соціальні історії' },
  },
  {
    path: ':id/edit',
    loadComponent: () => import('./story-editor-page').then((m) => m.StoryEditorPage),
    canDeactivate: [saveStory],
    data: { title: 'Редактор історії' },
  },
  {
    path: ':id/read',
    loadComponent: () => import('./story-reader-page').then((m) => m.StoryReaderPage),
    canActivate: [kidSessionGuard],
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    data: { title: 'Читання історії', kidAllowed: true, kidRequireFrom: true },
  },
  {
    path: ':id/print',
    loadComponent: () => import('./story-print-page').then((m) => m.StoryPrintPage),
    data: { title: 'Друк історії' },
  },
];
