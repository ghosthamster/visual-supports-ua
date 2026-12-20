import type { Location } from '@angular/common';
import type { Router } from '@angular/router';

/** The hub marks its show links so Back still works after reloading the show view. */
export function leaveShelterShow(location: Location, router: Router): void {
  const state = location.getState() as { fromShelter?: boolean } | null;
  if (state?.fromShelter) location.back();
  else void router.navigate(['/shelter'], { replaceUrl: true });
}
