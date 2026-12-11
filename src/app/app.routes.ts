import { Routes } from '@angular/router';
import { Placeholder } from './pages/placeholder';

// Feature branches replace the placeholders with lazy-loaded components.
export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./features/library/library').then((m) => m.Library),
    data: { title: 'Мої дошки' },
  },
  { path: 'board/new/:type', component: Placeholder, data: { title: 'Нова дошка' } },
  { path: 'board/:id/edit', component: Placeholder, data: { title: 'Редактор' } },
  { path: 'board/:id/show', component: Placeholder, data: { title: 'Показ' } },
  { path: 'board/:id/print', component: Placeholder, data: { title: 'Друк' } },
  {
    path: 'symbols',
    loadComponent: () => import('./features/symbols/symbols-page').then((m) => m.SymbolsPage),
    data: { title: 'Мої символи' },
  },
  {
    path: 'vocabulary',
    loadComponent: () => import('./features/symbols/vocabulary-page').then((m) => m.VocabularyPage),
    data: { title: 'Словник' },
  },
  {
    path: 'settings',
    loadComponent: () => import('./features/settings/settings').then((m) => m.Settings),
    data: { title: 'Налаштування' },
  },
  {
    path: 'themes',
    loadComponent: () =>
      import('./pages/themes-showcase/themes-showcase').then((m) => m.ThemesShowcase),
    data: { title: 'Теми' },
  },
  {
    path: 'demo',
    loadComponent: () => import('./features/boards/demo/boards-demo').then((m) => m.BoardsDemo),
    data: { title: 'Демо дошок' },
  },
  { path: '**', redirectTo: '' },
];
