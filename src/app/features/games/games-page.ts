import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { backCloses } from '../../core/back-closes';
import { liveQuerySignal } from '../../core/live-query-signal';
import type { Board, SymbolRecord } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { BUILTIN_SEQUENCES } from '../activities/sequences';
import { KidSession } from '../kid-home/kid-session';
import { SymbolImage } from '../symbols/symbol-image';
import { SymbolPicker } from '../symbols/symbol-picker';
import {
  CATEGORIES,
  chosenSchedules,
  GAMES,
  type GameConfig,
  type Group,
  groupName,
  loadGames,
  normalizeSources,
  playableSequences,
  poolKeys,
  requiredCounts,
  scheduleKeys,
  SETS,
  type SequenceSettings,
  sequenceKeys,
  STORAGE_KEY,
} from './game-config';
import { GamePictures } from './game-pictures';
import { GamePlay } from './game-play';
import { GAME_TOPICS } from './game-topics';
import { OWN_SEQUENCE_MAX_STEPS, ownStepCount, playableSchedules } from './own-sequences';
import { canAskFrom, distinctPools, SEQUENCE_MIN_STEPS } from './rounds';
import { SequencePlay } from './sequence-play';

/** How many schedules the setup lists before «Показати ще». */
const LISTED_SCHEDULES = 6;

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
  private readonly injector = inject(Injector);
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
  protected readonly stepRange = `від ${SEQUENCE_MIN_STEPS} до ${OWN_SEQUENCE_MAX_STEPS} кроків`;
  private readonly boardsQuery = liveQuerySignal<Board[]>(inject(BoardRepository).boards, {
    fallback: [],
  });
  protected readonly schedulesFailed = this.boardsQuery.failed;
  private readonly boards = computed(() => this.boardsQuery.value() ?? []);
  protected readonly schedulesReady = computed(
    () => this.boardsQuery.value() !== undefined || this.schedulesFailed(),
  );
  private readonly schedules = computed(() => playableSchedules(this.boards()));
  private readonly allSchedules = signal(false);
  /** The latest schedules, and every ticked one, so a choice is never out of sight. */
  protected readonly listedSchedules = computed(() => {
    const { own } = this.config().sequence;
    return this.schedules()
      .filter(({ id }, i) => this.allSchedules() || i < LISTED_SCHEDULES || own.includes(id))
      .map((board) => ({ id: board.id, title: board.title, steps: ownStepCount(board) }));
  });
  protected readonly unlistedSchedules = computed(
    () => this.schedules().length - this.listedSchedules().length,
  );
  protected readonly game = computed(() => GAMES.find((g) => g.id === this.config().game)!);
  protected readonly minimum = computed(() => requiredCounts(this.config()));
  protected readonly groups = computed(() => this.config().groups.slice(0, this.minimum().length));
  // Renaming a group, changing counts or toggling labels must not restart downloads.
  private readonly keys = computed(
    () =>
      this.game().id === 'sequence'
        ? [scheduleKeys(this.config(), this.boards()), sequenceKeys(this.config())]
        : this.groups().map(poolKeys),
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
  protected readonly loading = computed(
    () =>
      this.ownPending() ||
      this.keys()
        .flat()
        .some((key) => !this.images.records().has(key)),
  );
  private readonly ownUnread = computed(
    () =>
      this.game().id === 'sequence' &&
      this.config().sequence.own.length > 0 &&
      !this.schedulesReady(),
  );
  /** The ticked schedules go first, so the game waits for them even when others are ready. */
  private readonly ownPending = computed(() => {
    if (this.game().id !== 'sequence' || !this.config().sequence.own.length) return false;
    return this.ownUnread() || this.keys()[0].some((key) => !this.images.records().has(key));
  });
  protected readonly missing = computed(
    () =>
      !this.loading() &&
      this.keys()
        .flat()
        .some((key) => this.images.records().get(key) === null),
  );
  protected readonly playable = computed(() =>
    playableSequences(this.config(), this.images.records(), this.boards()),
  );
  private readonly groupError = computed(() => {
    const { sequence } = this.config();
    if (this.game().id === 'sequence') {
      if (sequence.all || sequence.ids.length) return '';
      if (!sequence.own.length) return 'Оберіть хоча б одну послідовність.';
      if (!this.schedulesReady() || chosenSchedules(this.config(), this.boards()).length) return '';
      return this.schedulesFailed()
        ? 'Не вдалося відкрити збережені розклади. Оберіть готову послідовність.'
        : `Обраний розклад видалено або в ньому вже не ${this.stepRange}. Оберіть інший.`;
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
      if (!this.ownPending() && this.playable().length) return '';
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
      this.keys();
      // Until the schedules are read, only the ready ones' pictures are known: they would go first.
      if (this.ownUnread()) return;
      untracked(() => this.reload());
    });
  }

  protected reload() {
    const keys = this.keys();
    // The game waits for the teacher's own pictures, so slow downloads must not hold them up.
    this.images.select(this.game().id === 'sequence' ? [keys.flat()] : keys);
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
    // With a schedule ticked it starts empty: one tap leaves only the teacher's own.
    const own = chosenSchedules(this.config(), this.boards()).length;
    this.sequenceSettings({
      all,
      ids: all || own ? [] : BUILTIN_SEQUENCES.map(({ id }) => id),
    });
  }

  protected toggleSequence(id: string, on: boolean) {
    const ids = this.config().sequence.ids.filter((item) => item !== id);
    this.sequenceSettings({ ids: on ? [...ids, id] : ids });
  }

  protected toggleSchedule(id: string, on: boolean) {
    // Forget schedules deleted since the last visit.
    const known = new Set(this.boards().map((board) => board.id));
    const own = this.config().sequence.own.filter((item) => item !== id && known.has(item));
    this.sequenceSettings({ own: on ? [...own, id] : own });
    // An unticked schedule from below the first ones must not vanish under the finger.
    if (!on && this.schedules().findIndex((board) => board.id === id) >= LISTED_SCHEDULES) {
      this.allSchedules.set(true);
    }
  }

  protected showAllSchedules() {
    const next = this.schedules().find(
      ({ id }) => !this.listedSchedules().some((item) => item.id === id),
    );
    this.allSchedules.set(true);
    // The button is gone: go on from the first schedule it showed.
    afterNextRender(() => this.document.getElementById('schedule-' + next?.id)?.focus(), {
      injector: this.injector,
    });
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
