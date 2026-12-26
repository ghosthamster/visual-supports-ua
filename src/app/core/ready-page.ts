import type { Location } from '@angular/common';
import { InjectionToken } from '@angular/core';
import type { Router } from '@angular/router';

/** State of a link on the page of a ready item that opens it full screen: Back works also after a reload. */
export const FROM_READY_PAGE = 'fromReadyPage';

/** Leaves a ready item shown without a copy: back to its page, whatever the history holds. */
export function leaveToReadyPage(location: Location, router: Router, page: string[]): void {
  const state = location.getState() as Record<string, unknown> | null;
  if (state?.[FROM_READY_PAGE]) location.back();
  else void router.navigate(page, { queryParamsHandling: 'preserve', replaceUrl: true });
}

/** The way out of show mode for an item that is not stored, and so has no editor to go back to. */
export const LEAVE_SHOW = new InjectionToken<() => void>('LEAVE_SHOW');
