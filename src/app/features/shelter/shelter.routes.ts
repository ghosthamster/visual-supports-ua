import type { Routes } from '@angular/router';
import { ShelterPage } from './shelter-page';
import { ShelterPrintPage } from './shelter-print-page';

// As with keyrings, load these pages together at the lazy route to keep _headers under 100 rules.
export const SHELTER_ROUTES: Routes = [
  { path: '', component: ShelterPage, data: { title: 'Укриття' } },
  { path: 'print', component: ShelterPrintPage, data: { title: 'Друк набору для укриття' } },
];
