import type { Routes } from '@angular/router';
import { KeyringEditorPage } from './keyring-editor-page';
import { KeyringPrintPage } from './keyring-print-page';
import { KeyringShowPage } from './keyring-show-page';
import { KeyringsListPage } from './keyrings-list-page';

// As with passports, load these pages together at the lazy route to keep _headers under 100 rules.
export const KEYRINGS_ROUTES: Routes = [
  {
    path: '',
    component: KeyringsListPage,
    data: { title: 'Картки на брелок' },
  },
  {
    path: ':id/show',
    component: KeyringShowPage,
    data: { title: 'Показ карток' },
  },
  {
    path: ':id/print',
    component: KeyringPrintPage,
    data: { title: 'Друк карток на брелок' },
  },
  {
    path: ':id',
    component: KeyringEditorPage,
    canDeactivate: [(editor: KeyringEditorPage) => editor.canLeave()],
    data: { title: 'Редактор карток на брелок' },
  },
];
