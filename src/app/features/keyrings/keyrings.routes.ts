import type { Routes } from '@angular/router';
import type { KeyringEditorPage } from './keyring-editor-page';

export const KEYRINGS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./keyrings-list-page').then((m) => m.KeyringsListPage),
    data: { title: 'Картки на брелок' },
  },
  {
    path: ':id/show',
    loadComponent: () => import('./keyring-show-page').then((m) => m.KeyringShowPage),
    data: { title: 'Показ карток' },
  },
  {
    path: ':id/print',
    loadComponent: () => import('./keyring-print-page').then((m) => m.KeyringPrintPage),
    data: { title: 'Друк карток на брелок' },
  },
  {
    path: ':id',
    loadComponent: () => import('./keyring-editor-page').then((m) => m.KeyringEditorPage),
    canDeactivate: [(editor: KeyringEditorPage) => editor.canLeave()],
    data: { title: 'Редактор карток на брелок' },
  },
];
