import { type ActivatedRouteSnapshot, type CanDeactivateFn, Routes } from '@angular/router';
import { kidSessionGuard } from '../kid-home/kid-session';
import { findStoryTemplate, storyTemplatePageTitle } from './story-templates';

const templateOf = (route: ActivatedRouteSnapshot) => findStoryTemplate(route.paramMap.get('id'));

/** The page of the story is the public one; reading it full screen is no page of its own. */
const canonical = (route: ActivatedRouteSnapshot) => {
  const template = templateOf(route);
  return template ? `/stories/ready/${template.id}` : '/stories';
};

const saveStory: CanDeactivateFn<{ canLeave(): Promise<boolean> }> = (page) => page.canLeave();

export const STORIES_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./stories-list-page').then((m) => m.StoriesListPage),
    data: { title: 'Соціальні історії' },
  },
  {
    // Every ready story is a public page of its own; an unknown address belongs to the list.
    path: 'ready/:id',
    loadComponent: () => import('./story-preview-page').then((m) => m.StoryPreviewPage),
    title: (route: ActivatedRouteSnapshot) => {
      const template = templateOf(route);
      return template ? storyTemplatePageTitle(template) : 'Соціальні історії';
    },
    resolve: { canonical },
  },
  {
    // The same reader without a copy: nothing is stored. Not for a child session.
    path: 'ready/:id/read',
    loadComponent: () => import('./story-reader-page').then((m) => m.StoryReaderPage),
    data: { title: 'Читання історії', ready: true },
    resolve: { canonical },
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
