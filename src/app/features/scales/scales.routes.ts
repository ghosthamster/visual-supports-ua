import { inject } from '@angular/core';
import { type ActivatedRouteSnapshot, Router, type Routes } from '@angular/router';
import { kidSessionGuard } from '../kid-home/kid-session';
import { ReadyScalePage } from './ready-scale-page';
import { ReadyScaleShowPage } from './ready-scale-show-page';
import { ScaleEditorPage } from './scale-editor-page';
import { ScalePrintPage } from './scale-print-page';
import { ScaleShowPage } from './scale-show-page';
import { findScaleTemplate, scaleTemplatePageTitle } from './scale-templates';
import { ScalesListPage } from './scales-list-page';

const templateOf = (route: ActivatedRouteSnapshot) => findScaleTemplate(route.paramMap.get('id'));

/** The page of the scale is the public one; its show mode is no page of its own. */
const canonical = (route: ActivatedRouteSnapshot) => {
  const template = templateOf(route);
  return template ? `/scales/ready/${template.id}` : '/scales';
};

// Like keyrings, keep one lazy section bundle to stay within the per-file _headers limit.
export const SCALES_ROUTES: Routes = [
  {
    path: '',
    component: ScalesListPage,
    data: { title: 'Шкали' },
  },
  {
    // Every ready scale is a public page of its own; an unknown address belongs to the list.
    path: 'ready/:id',
    component: ReadyScalePage,
    title: (route: ActivatedRouteSnapshot) => {
      const template = templateOf(route);
      return template ? scaleTemplatePageTitle(template) : 'Шкали';
    },
    resolve: { canonical },
  },
  {
    // The show mode of own scales without a copy: nothing is stored. Not for a child session.
    path: 'ready/:id/show',
    component: ReadyScaleShowPage,
    // The page of the scale says that there is no such scale.
    canActivate: [
      (route: ActivatedRouteSnapshot) =>
        !!templateOf(route) ||
        inject(Router).createUrlTree(['/scales/ready', route.paramMap.get('id')]),
    ],
    data: { title: 'Показ шкали' },
    resolve: { canonical },
  },
  {
    path: ':id/show',
    component: ScaleShowPage,
    canActivate: [kidSessionGuard],
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    data: { title: 'Показ шкали', kidAllowed: true, kidRequireFrom: true },
  },
  {
    path: ':id/print',
    component: ScalePrintPage,
    data: { title: 'Друк шкали' },
  },
  {
    path: ':id',
    component: ScaleEditorPage,
    canDeactivate: [(editor: ScaleEditorPage) => editor.canLeave()],
    data: { title: 'Редактор шкали' },
  },
];
