import type { CanDeactivateFn, Routes } from '@angular/router';
import { PassportEditorPage } from './passport-editor-page';
import { PassportPrintPage } from './passport-print-page';
import { PassportViewPage } from './passport-view-page';
import { PassportsListPage } from './passports-list-page';

const savePassport: CanDeactivateFn<PassportEditorPage> = (page) => page.canLeave();

// The parent lazy-loads these pages together to stay within the per-bundle header rule limit.
/** Adult-only pages: a passport can hold medical notes, so none of them is open in a child session. */
export const PASSPORTS_ROUTES: Routes = [
  {
    path: '',
    component: PassportsListPage,
    data: { title: 'Паспорт дитини' },
  },
  {
    path: ':id/view',
    component: PassportViewPage,
    data: { title: 'Перегляд паспорта' },
  },
  {
    path: ':id/print',
    component: PassportPrintPage,
    data: { title: 'Друк паспорта' },
  },
  {
    path: ':id',
    component: PassportEditorPage,
    canDeactivate: [savePassport],
    data: { title: 'Редактор паспорта' },
  },
];
