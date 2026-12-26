import { inject } from '@angular/core';
import { type ActivatedRouteSnapshot, Router, type Routes } from '@angular/router';
import { ReadyBoardPage } from './ready-board-page';
import { boardTemplatePageTitle, findBoardTemplate } from './ready-boards';
import { TemplatesPage } from './templates-page';

const templateOf = (route: ActivatedRouteSnapshot) => findBoardTemplate(route.paramMap.get('id'));

/** The page of the board is the public one; its show mode is no page of its own. */
const canonical = (route: ActivatedRouteSnapshot) => {
  const template = templateOf(route);
  return template ? `/templates/${template.id}` : '/templates';
};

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
    resolve: { canonical },
  },
  {
    // The show mode of own boards without a copy: nothing is stored. Not for a child session.
    path: ':id/show',
    loadComponent: () => import('./ready-board-show-page').then((m) => m.ReadyBoardShowPage),
    // The page of the board says that there is no such board.
    canActivate: [
      (route: ActivatedRouteSnapshot) =>
        !!templateOf(route) ||
        inject(Router).createUrlTree(['/templates', route.paramMap.get('id')]),
    ],
    data: { title: 'Показ' },
    resolve: { canonical },
  },
];
