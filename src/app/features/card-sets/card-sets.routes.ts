import { Routes } from '@angular/router';
import { CardSetDetail } from './card-set-detail';
import { CardSetsIndex } from './card-sets-index';

export const CARD_SETS_ROUTES: Routes = [
  {
    path: '',
    component: CardSetsIndex,
    data: { title: 'Набори карток' },
  },
  {
    path: ':id',
    component: CardSetDetail,
    data: { title: 'Набір карток' },
  },
];
