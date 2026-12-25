import { computed, inject, Injectable } from '@angular/core';
import { liveQuerySignal } from '../../core/live-query-signal';
import type { ChildProfile } from '../../core/models';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import type { KidTileConfig } from './kid-home-config';
import { KidHomeStore } from './kid-home-store';

/**
 * Whose child screen the teacher arranges: the common one or that of one child. Provided by the page
 * that asks with `<app-kid-screen-for>`; the choice itself is remembered by {@link KidHomeStore}.
 */
@Injectable()
export class KidScreenChoice {
  private readonly store = inject(KidHomeStore);
  private readonly query = liveQuerySignal<ChildProfile[]>(
    inject(ChildProfileRepository).profiles,
    { fallback: [] },
  );
  readonly failed = this.query.failed;
  readonly loaded = computed(() => this.query.value() !== undefined || this.failed());
  readonly profiles = computed(() => this.query.value() ?? []);

  /** A profile id; empty for the common screen, also when the profile is gone. */
  readonly child = computed(() => {
    const chosen = this.store.chosen();
    const known = this.query.value();
    return !known || known.some(({ id }) => id === chosen) ? chosen : '';
  });
  readonly tiles = computed(() => this.store.tilesOf(this.child()));
  /** The child has tiles of their own; without them they have the common ones. */
  readonly hasOwn = computed(() => this.store.sets().has(this.child()));
  readonly options = computed(() =>
    this.profiles().map(({ id, displayName }) => ({
      id,
      label: `${displayName} · ${this.store.sets().has(id) ? 'окремі' : 'спільні'} плитки`,
    })),
  );
  readonly anyOwn = computed(() => this.profiles().some(({ id }) => this.store.sets().has(id)));

  choose(child: string): void {
    this.store.choose(child);
  }

  /** See {@link KidHomeStore.setTiles}: a child without own tiles gets them by the first change. */
  setTiles(tiles: readonly KidTileConfig[]): boolean {
    return this.store.setTiles(tiles, this.child());
  }
}
