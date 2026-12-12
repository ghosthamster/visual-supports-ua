import { type CanDeactivateFn, Routes } from '@angular/router';
import type { BoardSession } from './features/editor/board-session';

const saveBoard: CanDeactivateFn<{ session: BoardSession }> = (page) => page.session.canLeave();

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./features/library/library').then((m) => m.Library),
    data: { title: 'Мої дошки' },
  },
  {
    path: 'board/new/:type',
    loadComponent: () => import('./features/editor/new-board-page').then((m) => m.NewBoardPage),
    data: { title: 'Нова дошка' },
  },
  {
    path: 'board/:id/edit',
    loadComponent: () =>
      import('./features/editor/board-editor-page').then((m) => m.BoardEditorPage),
    canDeactivate: [saveBoard],
    data: { title: 'Редактор' },
  },
  {
    path: 'board/:id/show',
    loadComponent: () => import('./features/editor/board-show-page').then((m) => m.BoardShowPage),
    canDeactivate: [saveBoard],
    data: { title: 'Показ' },
  },
  {
    path: 'board/:id/print',
    loadComponent: () => import('./features/editor/board-print-page').then((m) => m.BoardPrintPage),
    canDeactivate: [saveBoard],
    data: { title: 'Друк' },
  },
  {
    path: 'import',
    loadComponent: () => import('./features/share/import-page').then((m) => m.ImportPage),
    data: { title: 'Отримана дошка' },
  },
  {
    path: 'sets',
    loadChildren: () =>
      import('./features/card-sets/card-sets.routes').then((m) => m.CARD_SETS_ROUTES),
    data: { title: 'Набори карток' },
  },
  {
    path: 'talk',
    loadChildren: () => import('./features/talk/talk.routes').then((m) => m.TALK_ROUTES),
    data: { title: 'Дошки спілкування' },
  },
  {
    path: 'activities',
    loadComponent: () => import('./features/activities/activities-page').then((m) => m.ActivitiesPage),
    data: { title: 'Завдання' },
  },
  {
    path: 'stories',
    loadChildren: () => import('./features/stories/stories.routes').then((m) => m.STORIES_ROUTES),
    data: { title: 'Історії' },
  },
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
    path: 'timer',
    loadComponent: () => import('./features/timer/timer-page').then((m) => m.TimerPage),
    data: { title: 'Таймер' },
  },
  {
    path: 'kid',
    loadChildren: () =>
      import('./features/kid-home/kid-home.routes').then((m) => m.KID_HOME_ROUTES),
    data: { title: 'Дитячий екран' },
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
    path: 'about',
    loadComponent: () => import('./features/about/about-page').then((m) => m.AboutPage),
    title: 'Про проєкт',
    data: { title: 'Про проєкт' },
  },
  {
    path: 'demo',
    loadComponent: () => import('./features/boards/demo/boards-demo').then((m) => m.BoardsDemo),
    data: { title: 'Демо дошок' },
  },
  { path: '**', redirectTo: '' },
];
