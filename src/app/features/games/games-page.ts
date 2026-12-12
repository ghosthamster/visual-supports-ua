import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  inject,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import type { SymbolRecord } from '../../core/models';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { vocabularyPicture } from '../activities/activity-config';
import { KidSession } from '../kid-home/kid-session';
import { SymbolImage } from '../symbols/symbol-image';
import { SymbolPicker } from '../symbols/symbol-picker';
import {
  CATEGORIES,
  GAMES,
  type GameConfig,
  type Group,
  groupName,
  loadGames,
  poolKeys,
  requiredCounts,
  SETS,
  STORAGE_KEY,
} from './game-config';
import { GamePlay } from './game-play';
import { distinctPools } from './rounds';

@Component({
  selector: 'app-games-page',
  imports: [FormsModule, RouterLink, SymbolPicker, SymbolImage, GamePlay],
  templateUrl: './games-page.html',
  styleUrl: './games-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GamesPage {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly library = inject(SymbolLibraryService);
  private readonly client = inject(ArasaacClient);
  private readonly picker = viewChild.required(SymbolPicker);
  private picking = 0;
  protected readonly kid = inject(KidSession).active;
  protected readonly config = signal(loadGames(this.storage()));
  protected readonly playing = signal(false);
  protected readonly notice = signal('');
  protected readonly games = GAMES;
  protected readonly sets = SETS;
  protected readonly categories = CATEGORIES;
  protected readonly game = computed(() => GAMES.find((g) => g.id === this.config().game)!);
  protected readonly minimum = computed(() => requiredCounts(this.config()));
  protected readonly groups = computed(() => this.config().groups.slice(0, this.minimum().length));
  // Renaming a group, changing counts or toggling labels must not restart downloads.
  private readonly keys = computed(() => this.groups().map(poolKeys), {
    equal: (a, b) =>
      a.length === b.length &&
      a.every((row, i) => row.length === b[i].length && row.every((key, j) => key === b[i][j])),
  });
  protected readonly images = resource({
    params: this.keys,
    loader: async ({ params, abortSignal }) => {
      const records = new Map<string, SymbolRecord>();
      const cache = await this.firstVisitCache();
      await Promise.all(
        [...new Set(params.flat())].map(async (key) => {
          try {
            const word = vocabularyPicture(key);
            if (word?.imageUrl) {
              // Load the whole pool so reshuffling also works when connectivity drops.
              const imageBlob = await this.pictureBlob(word.imageUrl, cache, abortSignal);
              records.set(key, { ...word, imageBlob });
            } else {
              const saved = await this.library.get(key);
              if (saved) records.set(key, saved);
            }
          } catch {
            // Uncached pictograms and deleted picks are excluded from play.
            abortSignal.throwIfAborted();
          }
        }),
      );
      return records;
    },
  });
  protected readonly pools = computed(() => {
    const records = this.images.value();
    return distinctPools(
      this.groups().map((group, i) => ({
        name: groupName(group),
        pictures: this.keys()[i].flatMap((key) => records?.get(key) ?? []),
      })),
    );
  });
  protected readonly missing = computed(
    () =>
      !this.images.isLoading() &&
      this.keys()
        .flat()
        .some((key) => !this.images.value()?.has(key)),
  );
  protected readonly problem = computed(() => {
    const pools = this.pools();
    if (this.config().game === 'sort') {
      const names = pools.map((p) => p.name.toLowerCase());
      if (names.includes('') || new Set(names).size < names.length)
        return 'Дайте групам різні назви.';
    }
    const index = pools.findIndex((pool, i) => pool.pictures.length < this.minimum()[i]);
    return index < 0
      ? ''
      : 'Для «' +
          pools[index].name +
          '» потрібно різних малюнків: щонайменше ' +
          this.minimum()[index] +
          '. Додайте малюнки або змініть набір. Спільні малюнки не враховуються.';
  });

  // Angular's service worker caches ARASAAC requests once it controls the tab.
  // A first visit directly to /games can finish downloading before registration.
  private async firstVisitCache() {
    try {
      return await this.document.defaultView?.caches?.open('vs.games.pictograms.v1');
    } catch {
      return undefined;
    }
  }

  private async pictureBlob(url: string, cache: Cache | undefined, signal: AbortSignal) {
    const hit = await cache?.match(url).catch(() => undefined);
    if (hit) return hit.blob();
    const controlled = this.document.defaultView?.navigator.serviceWorker?.controller;
    const blob = await this.client.fetchImageBlob(url, signal);
    if (!controlled && cache) {
      await cache.put(url, new Response(blob)).catch(() => undefined);
    }
    return blob;
  }

  private storage() {
    try {
      return this.document.defaultView?.localStorage ?? null;
    } catch {
      return null;
    }
  }

  protected change(changes: Partial<GameConfig>) {
    this.config.update((config) => ({ ...config, ...changes }));
    // Save in the input event, even if the adult immediately navigates to kid mode.
    try {
      const storage = this.storage();
      if (!storage) throw new Error();
      storage.setItem(STORAGE_KEY, JSON.stringify(this.config()));
    } catch {
      this.notice.set('Не вдалося запам’ятати налаштування на цьому пристрої.');
    }
  }

  protected count(value: number) {
    this.change({ counts: { ...this.config().counts, [this.game().id]: value } });
  }

  protected group(index: number, changes: Partial<Group>) {
    this.change({
      groups: this.config().groups.map((group, i) =>
        i === index ? { ...group, ...changes } : group,
      ),
    });
  }

  protected pick(index: number) {
    this.picking = index;
    this.picker().open();
  }

  protected picked(record: SymbolRecord) {
    const { picks } = this.groups()[this.picking];
    this.group(this.picking, { picks: [...new Set([...picks, record.id])] });
  }

  protected remove(index: number, key: string) {
    this.group(index, { picks: this.groups()[index].picks.filter((item) => item !== key) });
  }

  protected exit() {
    if (this.kid()) void this.router.navigate(['/kid'], { replaceUrl: true });
    else this.playing.set(false);
  }
}
