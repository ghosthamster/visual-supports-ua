import type { Routes } from '@angular/router';
import { kidSessionGuard } from '../kid-home/kid-session';
import type { ScaleEditorPage } from './scale-editor-page';

export const SCALES_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./scales-list-page').then((m) => m.ScalesListPage),
    data: { title: 'Шкали' },
  },
  {
    path: ':id/show',
    loadComponent: () => import('./scale-show-page').then((m) => m.ScaleShowPage),
    canActivate: [kidSessionGuard],
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    data: { title: 'Показ шкали', kidAllowed: true, kidRequireFrom: true },
  },
  {
    path: ':id/print',
    loadComponent: () => import('./scale-print-page').then((m) => m.ScalePrintPage),
    data: { title: 'Друк шкали' },
  },
  {
    path: ':id',
    loadComponent: () => import('./scale-editor-page').then((m) => m.ScaleEditorPage),
    canDeactivate: [(editor: ScaleEditorPage) => editor.canLeave()],
    data: { title: 'Редактор шкали' },
  },
];
