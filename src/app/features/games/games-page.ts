import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { backCloses } from '../../core/back-closes';
import type { SymbolRecord } from '../../core/models';
import { BUILTIN_SEQUENCES } from '../activities/sequences';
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
  normalizeSources,
  playableSequences,
  poolKeys,
  requiredCounts,
  SETS,
  type SequenceSettings,
  sequenceKeys,
  STORAGE_KEY,
} from './game-config';
import { GamePictures } from './game-pictures';
import { GamePlay } from './game-play';
import { GAME_TOPICS } from './game-topics';
import { canAskFrom, distinctPools } from './rounds';
import { SequencePlay } from './sequence-play';

@Component({
  selector: 'app-games-page',
  providers: [GamePictures],
  imports: [FormsModule, RouterLink, SymbolPicker, SymbolImage, GamePlay, SequencePlay],
  templateUrl: './games-page.html',
  styleUrl: './games-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GamesPage {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly picker = viewChild.required(SymbolPicker);
  private picking = 0;
  protected readonly kid = inject(KidSession).active;
  protected readonly config = signal(loadGames(this.storage()));
  protected readonly playing = signal(false);
  protected readonly notice = signal('');
  protected readonly games = GAMES;
  protected readonly topics = GAME_TOPICS;
  protected readonly sets = SETS;
  protected readonly categories = CATEGORIES;
  protected readonly sequences = BUILTIN_SEQUENCES;
  protected readonly game = computed(() => GAMES.find((g) => g.id === this.config().game)!);
  protected readonly minimum = computed(() => requiredCounts(this.config()));
  protected readonly groups = computed(() => this.config().groups.slice(0, this.minimum().length));
  // Renaming a group, changing counts or toggling labels must not restart downloads.
  private readonly keys = computed(
    () =>
      this.game().id === 'sequence' ? [sequenceKeys(this.config())] : this.groups().map(poolKeys),
    {
      equal: (a, b) =>
        a.length === b.length &&
        a.every((row, i) => row.length === b[i].length && row.every((key, j) => key === b[i][j])),
    },
  );
  protected readonly images = inject(GamePictures);
  protected readonly pools = computed(() => {
    const records = this.images.records();
    return distinctPools(
      this.groups().map((group, i) => ({
        name: groupName(group, i),
        pictures: this.keys()[i].flatMap((key) => records.get(key) ?? []),
      })),
    );
  });
  protected readonly loading = computed(() =>
    this.keys()
      .flat()
      .some((key) => !this.images.records().has(key)),
  );
  protected readonly missing = computed(
    () =>
      !this.loading() &&
      this.keys()
        .flat()
        .some((key) => this.images.records().get(key) === null),
  );
  protected readonly playable = computed(() =>
    playableSequences(this.config(), this.images.records()),
  );
  private readonly groupError = computed(() => {
    const { sequence } = this.config();
    if (this.game().id === 'sequence') {
      return !sequence.all && !sequence.ids.length ? 'Оберіть хоча б одну послідовність.' : '';
    }
    const groups = this.groups();
    const topics = groups.filter((group) => group.source !== 'custom').map((group) => group.source);
    if (new Set(topics).size < topics.length) return 'Оберіть групи з різних тем.';
    if (this.game().id === 'sort') {
      const names = groups.map((group, i) => groupName(group, i).toLowerCase());
      if (new Set(names).size < names.length) return 'Дайте групам різні назви.';
    }
    return '';
  });
  protected readonly problem = computed(() => {
    if (this.groupError()) return this.groupError();
    if (this.game().id === 'sequence') {
      // Start as soon as one sequence is complete. Later ones join between rounds, never mid-turn.
      if (this.playable().length) return '';
      return this.loading()
        ? 'Завантажую малюнки…'
        : 'Немає послідовностей з усіма малюнками. Спробуйте ще раз.';
    }
    const pools = this.pools();
    const index = pools.findIndex((pool, i) => pool.pictures.length < this.minimum()[i]);
    if (index < 0) {
      return this.game().id !== 'show' || canAskFrom(pools[0], this.minimum()[0])
        ? ''
        : 'У цьому наборі до одного слова підходить кілька малюнків, як-от «сік» і «яблучний сік». ' +
            'Зменште кількість малюнків або додайте інші.';
    }
    const grouped = pools.length > 1;
    return (
      (grouped ? 'Для «' + pools[index].name + '» потрібно' : 'Потрібно') +
      ' різних малюнків: щонайменше ' +
      this.minimum()[index] +
      '. Додайте малюнки або змініть набір.' +
      (grouped ? ' Спільні малюнки не враховуються.' : '')
    );
  });
  protected readonly waiting = computed(
    () => !this.groupError() && this.loading() && !!this.problem(),
  );

  constructor() {
    backCloses(
      () => this.playing() && !this.kid(),
      () => this.playing.set(false),
    );
    effect(() => {
      const keys = this.keys();
      untracked(() => this.images.select(keys));
    });
  }

  protected reload() {
    this.images.select(this.keys());
  }

  private storage() {
    try {
      return this.document.defaultView?.localStorage ?? null;
    } catch {
      return null;
    }
  }

  protected change(changes: Partial<GameConfig>) {
    this.config.update((config) => normalizeSources({ ...config, ...changes }));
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

  protected countLabel(count: number) {
    return this.game().id === 'sequence' ? (count ? 'Перші ' + count : 'Усі кроки') : String(count);
  }

  protected sequenceSettings(changes: Partial<SequenceSettings>) {
    this.change({ sequence: { ...this.config().sequence, ...changes } });
  }

  protected allSequences(all: boolean) {
    // Switching to a list starts with everything ticked, so a teacher unticks what to leave out.
    this.sequenceSettings({
      all,
      ids: all ? [] : BUILTIN_SEQUENCES.map(({ id }) => id),
    });
  }

  protected toggleSequence(id: string, on: boolean) {
    const ids = this.config().sequence.ids.filter((item) => item !== id);
    this.sequenceSettings({ ids: on ? [...ids, id] : ids });
  }

  protected group(index: number, changes: Partial<Group>) {
    if (changes.source) changes.seed = Math.floor(Math.random() * 2 ** 32);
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
