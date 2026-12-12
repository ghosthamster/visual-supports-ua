import type { Routes } from '@angular/router';
import { TalkList } from './talk-list';
import { TalkEditor } from './talk-editor';

export const TALK_ROUTES: Routes = [
  { path: '', component: TalkList },
  {
    path: ':id',
    component: TalkEditor,
    canDeactivate: [(editor: TalkEditor) => editor.canLeave()],
  },
];
