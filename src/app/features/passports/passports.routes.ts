import { type CanDeactivateFn, type Routes } from '@angular/router';

const savePassport: CanDeactivateFn<{ canLeave(): Promise<boolean> }> = (page) => page.canLeave();

/** Adult-only pages: a passport can hold medical notes, so none of them is open in a child session. */
export const PASSPORTS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./passports-list-page').then((m) => m.PassportsListPage),
    data: { title: 'Паспорт дитини' },
  },
  {
    path: ':id/view',
    loadComponent: () => import('./passport-view-page').then((m) => m.PassportViewPage),
    data: { title: 'Перегляд паспорта' },
  },
  {
    path: ':id/print',
    loadComponent: () => import('./passport-print-page').then((m) => m.PassportPrintPage),
    data: { title: 'Друк паспорта' },
  },
  {
    path: ':id',
    loadComponent: () => import('./passport-editor-page').then((m) => m.PassportEditorPage),
    canDeactivate: [savePassport],
    data: { title: 'Редактор паспорта' },
  },
];
