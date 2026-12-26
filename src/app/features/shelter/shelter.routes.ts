import type { Routes } from '@angular/router';
import { ShelterPage } from './shelter-page';

export const SHELTER_ROUTES: Routes = [
  { path: '', component: ShelterPage, data: { title: 'Укриття' } },
  {
    // Apart from the page: it brings every kind of board, and a parent on a phone needs the page first.
    path: 'print',
    loadComponent: () => import('./shelter-print-page').then((m) => m.ShelterPrintPage),
    data: { title: 'Друк набору для укриття' },
  },
];
