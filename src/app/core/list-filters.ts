import { Location } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { APP_LOCAL_STORAGE_KEYS } from './app-storage';

/** What a list is narrowed to; an empty or missing value narrows nothing. */
export interface ListFilters {
  query?: string;
  /** Only the id: a child's name goes nowhere. */
  profileId?: string;
  type?: string;
}

const STATE = 'listFilters';
const FIELDS = ['query', 'profileId', 'type'] as const;

/** The browser refuses more than 100 history changes in 30 seconds (Safari): keep typing after a pause. */
export const KEEP_FILTERS_DELAY_MS = 300;

/**
 * Keeps the filters of a list page with its entry of this tab's history, so the way back from another
 * page (or a reload) finds the same list and a new visit starts clean. A search may hold a child's
 * name, so it never goes into the address or the title from here.
 *
 * «Видалити всі дані» cannot reach the older entries of the history. Each holds a mark that is also in
 * the browser's storage; once that is erased, what they hold is not read any more, in any tab.
 */
@Injectable({ providedIn: 'root' })
export class ListFilterMemory {
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  /** The filters this visit goes on with. Only during its navigation, as in a constructor. */
  kept(): ListFilters {
    const kept = this.router.currentNavigation()?.extras.state?.[STATE];
    if (!kept?.mark || kept.mark !== readMark()) return {};
    return Object.fromEntries(
      FIELDS.filter((field) => kept[field] && typeof kept[field] === 'string').map((field) => [
        field,
        kept[field],
      ]),
    );
  }

  keep(filters: ListFilters): void {
    const state = this.location.getState() as object | null;
    this.location.replaceState(this.location.path(true), '', { ...state, ...this.state(filters) });
  }

  /** The same for a page that changes its address by a navigation: that one replaces the state. */
  state(filters: ListFilters): Record<string, unknown> {
    const used = FIELDS.some((field) => filters[field]);
    return { [STATE]: used ? { ...filters, mark: readMark() ?? newMark() } : undefined };
  }
}

function readMark(): string | null {
  try {
    return localStorage.getItem(APP_LOCAL_STORAGE_KEYS.listFilters);
  } catch {
    return null;
  }
}

/** Without storage the filters are forgotten, as nothing could erase them. */
function newMark(): string {
  const mark = String(Date.now());
  try {
    localStorage.setItem(APP_LOCAL_STORAGE_KEYS.listFilters, mark);
  } catch {
    // See above.
  }
  return mark;
}
