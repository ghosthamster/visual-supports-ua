import type { Routes } from '@angular/router';
import { kidSessionGuard } from '../kid-home/kid-session';
import { ScaleEditorPage } from './scale-editor-page';
import { ScalePrintPage } from './scale-print-page';
import { ScaleShowPage } from './scale-show-page';
import { ScalesListPage } from './scales-list-page';

// Like keyrings, keep one lazy section bundle to stay within the per-file _headers limit.
export const SCALES_ROUTES: Routes = [
  {
    path: '',
    component: ScalesListPage,
    data: { title: 'Шкали' },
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
