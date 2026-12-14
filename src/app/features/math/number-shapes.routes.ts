import type { Routes } from '@angular/router';
import { NumberShapePage } from './number-shape-page';

export const NUMBER_SHAPE_ROUTES: Routes = [
  { path: '', component: NumberShapePage, data: { title: 'Числові фігури' } },
];
