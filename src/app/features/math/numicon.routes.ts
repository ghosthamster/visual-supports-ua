import type { Routes } from '@angular/router';
import { NumiconPage } from './numicon-page';

export const NUMICON_ROUTES: Routes = [
  { path: '', component: NumiconPage, data: { title: 'Математика Numicon' } },
];
