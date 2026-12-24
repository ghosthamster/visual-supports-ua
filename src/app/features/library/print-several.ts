import type { Router } from '@angular/router';

/**
 * Navigation info of the way back from the print page, when the history has no home page. Only a
 * type, so the two pages share no code and the build gets no extra file.
 */
export type ChooseBoards = 'choose-boards';

/**
 * The boards ticked before the teacher went to print them, when this navigation is the way back
 * from there; else undefined. Read in a constructor: later there is no current navigation.
 */
export function boardsChosenBefore(router: Router): string[] | undefined {
  const navigation = router.currentNavigation();
  const from = navigation?.previousNavigation?.finalUrl;
  if (!from || !router.serializeUrl(from).startsWith('/board/print?')) return undefined;
  const info: ChooseBoards = 'choose-boards';
  const back = navigation.trigger === 'popstate' || navigation.extras.info === info;
  return back ? from.queryParamMap.getAll('id') : undefined;
}
