import type { Routes } from '@angular/router';

export const KID_HOME_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./kid-screen-page').then((m) => m.KidScreenPage),
    data: { title: 'Дитячий екран' },
  },
  {
    path: 'setup',
    loadComponent: () => import('./kid-setup-page').then((m) => m.KidSetupPage),
    data: { title: 'Дитячий екран' },
  },
];
