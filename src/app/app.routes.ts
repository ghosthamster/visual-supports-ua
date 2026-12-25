import { type CanDeactivateFn, Routes } from '@angular/router';
import type { BoardSession } from './features/editor/board-session';
import { kidSessionGuard, noMatrixParamsMatch } from './features/kid-home/kid-session';

/** The editor first waits for a voice recording that is still being stored. */
const saveBoard: CanDeactivateFn<{ session: BoardSession; canLeave?(): Promise<boolean> }> = (
  page,
) => (page.canLeave ? page.canLeave() : page.session.canLeave());

export const routes: Routes = [
  {
    path: '',
    canActivateChild: [kidSessionGuard],
    runGuardsAndResolvers: 'always',
    children: [
      {
        path: '',
        loadComponent: () => import('./features/library/library').then((m) => m.Library),
        data: { title: 'Мої дошки' },
      },
      {
        path: 'templates',
        loadChildren: () =>
          import('./features/library/templates.routes').then((m) => m.TEMPLATES_ROUTES),
        data: { title: 'Готові дошки' },
      },
      {
        path: 'start',
        loadComponent: () => import('./features/start/start-page').then((m) => m.StartPage),
        data: { title: 'Як почати' },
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
        loadComponent: () =>
          import('./features/editor/board-show-page').then((m) => m.BoardShowPage),
        canActivate: [kidSessionGuard],
        canDeactivate: [saveBoard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        data: { title: 'Показ', kidAllowed: true, kidRequireFrom: true },
      },
      {
        path: 'board/:id/print',
        loadComponent: () =>
          import('./features/editor/board-print-page').then((m) => m.BoardPrintPage),
        canDeactivate: [saveBoard],
        data: { title: 'Друк' },
      },
      {
        path: 'board/print',
        loadComponent: () =>
          import('./features/editor/board-print-page').then((m) => m.SeveralBoardsPrintPage),
        data: { title: 'Друк кількох дошок' },
      },
      {
        path: 'import',
        loadComponent: () => import('./features/share/import-page').then((m) => m.ImportPage),
        data: { title: 'Відкрити надіслане' },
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
        path: 'scales',
        loadChildren: () => import('./features/scales/scales.routes').then((m) => m.SCALES_ROUTES),
        data: { title: 'Шкали' },
      },
      {
        path: 'shelter',
        loadChildren: () =>
          import('./features/shelter/shelter.routes').then((m) => m.SHELTER_ROUTES),
        data: { title: 'Укриття' },
      },
      {
        path: 'passports',
        loadChildren: () =>
          import('./features/passports/passports.routes').then((m) => m.PASSPORTS_ROUTES),
        data: { title: 'Паспорт дитини' },
      },
      {
        path: 'number-shapes',
        loadChildren: () =>
          import('./features/math/number-shapes.routes').then((m) => m.NUMBER_SHAPE_ROUTES),
        data: { title: 'Числові фігури' },
      },
      {
        path: 'paper',
        loadComponent: () => import('./features/paper/paper-page').then((m) => m.PaperPage),
        data: { title: 'Папір для письма' },
      },
      {
        path: 'syllables',
        loadComponent: () =>
          import('./features/syllables/syllables-page').then((m) => m.SyllablesPage),
        data: { title: 'Читання по складах' },
      },
      {
        path: 'keyrings',
        loadChildren: () =>
          import('./features/keyrings/keyrings.routes').then((m) => m.KEYRINGS_ROUTES),
        data: { title: 'Картки на брелок' },
      },
      {
        path: 'games',
        loadComponent: () => import('./features/games/games-page').then((m) => m.GamesPage),
        canActivate: [kidSessionGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        data: { title: 'Ігри', kidAllowed: true, kidRequireFrom: true },
      },
      {
        path: 'activities',
        loadChildren: () =>
          import('./features/activities/activities.routes').then((m) => m.ACTIVITIES_ROUTES),
        data: { title: 'Завдання' },
      },
      {
        path: 'stories',
        loadChildren: () =>
          import('./features/stories/stories.routes').then((m) => m.STORIES_ROUTES),
        data: { title: 'Історії' },
      },
      {
        path: 'symbols',
        loadComponent: () => import('./features/symbols/symbols-page').then((m) => m.SymbolsPage),
        data: { title: 'Мої символи' },
      },
      {
        path: 'vocabulary',
        loadComponent: () =>
          import('./features/symbols/vocabulary-page').then((m) => m.VocabularyPage),
        data: { title: 'Словник' },
      },
      {
        path: 'timer',
        loadComponent: () => import('./features/timer/timer-page').then((m) => m.TimerPage),
        canActivate: [kidSessionGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        data: { title: 'Таймер', kidAllowed: true, kidRequireFrom: true },
      },
      {
        path: 'kid',
        canMatch: [noMatrixParamsMatch],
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
      // The old developer demo is gone; keep its address leading to example boards.
      { path: 'demo', redirectTo: 'templates' },
      { path: '**', redirectTo: '' },
    ],
  },
];
