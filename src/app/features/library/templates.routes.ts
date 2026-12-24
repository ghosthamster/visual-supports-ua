import type { ActivatedRouteSnapshot, Routes } from '@angular/router';
import { ReadyBoardPage } from './ready-board-page';
import { boardTemplatePageTitle, findBoardTemplate } from './ready-boards';
import { TemplatesPage } from './templates-page';

const templateOf = (route: ActivatedRouteSnapshot) => findBoardTemplate(route.paramMap.get('id'));

// One lazy bundle for the gallery and its previews, because of the per-file _headers limit.
export const TEMPLATES_ROUTES: Routes = [
  { path: '', component: TemplatesPage },
  {
    // Every ready board is a public page of its own; an unknown address belongs to the gallery.
    path: ':id',
    component: ReadyBoardPage,
    title: (route: ActivatedRouteSnapshot) => {
      const template = templateOf(route);
      return template ? boardTemplatePageTitle(template) : 'Готові дошки';
    },
    resolve: {
      canonical: (route: ActivatedRouteSnapshot) => {
        const template = templateOf(route);
        return template ? `/templates/${template.id}` : '/templates';
      },
    },
  },
];
