import type { Routes } from '@angular/router';

export const KID_HOME_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./kid-screen-page').then((m) => m.KidScreenPage),
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    data: { title: 'Дитячий екран', kidAllowed: true },
  },
  {
    path: 'setup',
    loadComponent: () => import('./kid-setup-page').then((m) => m.KidSetupPage),
    data: { title: 'Дитячий екран' },
  },
];
