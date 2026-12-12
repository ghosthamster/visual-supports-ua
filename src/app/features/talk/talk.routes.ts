import type { Routes } from '@angular/router';
import { TalkEditor } from './talk-editor';
import { TalkList } from './talk-list';
import { TalkShowPage } from './talk-show-page';

export const TALK_ROUTES: Routes = [
  { path: '', component: TalkList },
  { path: ':id/show', component: TalkShowPage },
  {
    path: ':id',
    component: TalkEditor,
    canDeactivate: [(editor: TalkEditor) => editor.canLeave()],
  },
];
