import { computed, type Signal } from '@angular/core';

/**
 * True once `list` has had items during this page's life, and true from then on.
 *
 * List pages show the teacher's saved items before the ready templates once there are some. The
 * order is fixed for the page's life: deleting the last saved item must not move the saved
 * section (and its heading, where focus goes after a delete) below the templates.
 */
export function savedFirst(list: () => readonly unknown[] | null | undefined): Signal<boolean> {
  let seen = false;
  return computed(() => (seen ||= !!list()?.length));
}
