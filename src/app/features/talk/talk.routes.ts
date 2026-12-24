import type { ActivatedRouteSnapshot, Routes } from '@angular/router';
import { kidSessionGuard } from '../kid-home/kid-session';
import { ReadyTopicPage } from './ready-topic-page';
import { TalkEditor } from './talk-editor';
import { TalkList } from './talk-list';
import { TalkShowPage } from './talk-show-page';
import { findTopic, topicPageTitle } from './topics';

const topicOf = (route: ActivatedRouteSnapshot) => findTopic(route.paramMap.get('id'));

export const TALK_ROUTES: Routes = [
  { path: '', component: TalkList },
  {
    // Every ready topic is a public page of its own; an unknown address belongs to the list.
    path: 'ready/:id',
    component: ReadyTopicPage,
    title: (route: ActivatedRouteSnapshot) => {
      const topic = topicOf(route);
      return topic ? topicPageTitle(topic) : 'Дошки спілкування';
    },
    resolve: {
      canonical: (route: ActivatedRouteSnapshot) => {
        const topic = topicOf(route);
        return topic ? `/talk/ready/${topic.id}` : '/talk';
      },
    },
  },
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
