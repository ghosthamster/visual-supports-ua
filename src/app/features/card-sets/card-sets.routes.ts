import type { ActivatedRouteSnapshot, Routes } from '@angular/router';
import { CardSetDetail } from './card-set-detail';
import { CardSetsIndex } from './card-sets-index';
import { cardSetPageTitle, findCardSetPreset } from './card-sets.data';
import { WHO_IS_HERE } from './who-is-here';
import { WhoIsHerePage } from './who-is-here-page';

const presetOf = (route: ActivatedRouteSnapshot) => findCardSetPreset(route.paramMap.get('id'));

export const CARD_SETS_ROUTES: Routes = [
  {
    path: '',
    component: CardSetsIndex,
    data: { title: 'Набори карток' },
  },
  {
    path: WHO_IS_HERE.id,
    component: WhoIsHerePage,
    title: WHO_IS_HERE.pageTitle,
    data: { canonical: `/sets/${WHO_IS_HERE.id}` },
  },
  {
    path: ':id',
    component: CardSetDetail,
    // Every built-in set is a public page of its own; an unknown address belongs to the list.
    title: (route: ActivatedRouteSnapshot) => {
      const preset = presetOf(route);
      return preset ? cardSetPageTitle(preset) : 'Набір карток';
    },
    resolve: {
      canonical: (route: ActivatedRouteSnapshot) => {
        const preset = presetOf(route);
        return preset ? `/sets/${preset.id}` : '/sets';
      },
    },
  },
];
