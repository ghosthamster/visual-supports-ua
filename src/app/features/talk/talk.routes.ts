import type { Routes } from '@angular/router';
import { kidSessionGuard } from '../kid-home/kid-session';
import { TalkEditor } from './talk-editor';
import { TalkList } from './talk-list';
import { TalkShowPage } from './talk-show-page';

export const TALK_ROUTES: Routes = [
  { path: '', component: TalkList },
  {
    path: ':id/show',
    component: TalkShowPage,
    canActivate: [kidSessionGuard],
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    data: { title: 'Дошки спілкування', kidAllowed: true, kidRequireFrom: true },
  },
  {
    path: ':id',
    component: TalkEditor,
    canDeactivate: [(editor: TalkEditor) => editor.canLeave()],
  },
];
