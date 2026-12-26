import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { announceText } from '../../core/announce';
import { AppUpdateService } from '../../core/app-update';
import { liveQuerySignal } from '../../core/live-query-signal';
import type { Board, Story } from '../../core/models';
import type { Scale } from '../../core/scale';
import { BoardRepository } from '../../core/services/board-repository';
import { ScaleRepository } from '../../core/services/scale-repository';
import { ShelterPackService } from '../../core/services/shelter-pack.service';
import { StoryRepository } from '../../core/services/story-repository';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import {
  hasShelterPack,
  SHELTER_SLOTS,
  type ShelterPack,
  type ShelterSlot,
  shelterSlotId,
} from '../../core/shelter-pack';
import { saveErrorMessage } from '../../core/storage-errors';
import type { TalkBoard } from '../../core/talk-board';
import {
  type KidTileConfig,
  type KidTileKind,
  SHELTER_TILE,
  shelterKidTile,
} from '../kid-home/kid-home-config';
import { boardPicture, scalePicture, storyPicture, talkPicture } from '../kid-home/tile-picture';
import { KidHomeStore } from '../kid-home/kid-home-store';
import { KidScreenChoice } from '../kid-home/kid-screen-choice';
import { KidScreenFor } from '../kid-home/kid-screen-for';
import { KidTileVisual } from '../kid-home/kid-tile-visual';
import { freeKidTiles, planKidTiles, SHELTER_KID_DEFAULT_SLOTS } from './shelter-kid';
import { ShelterPackBuilder } from './shelter-pack-builder';
import { ShelterReadiness } from './shelter-readiness.service';
import { shelterStatusText } from './shelter-readiness';

/** Words that name a slot on the page, in the order the tiles are shown. */
const ROLE: Record<ShelterSlot, { title: string; of: string; kind: KidTileKind }> = {
  board: { title: 'Розклад', of: 'розклад', kind: 'board' },
  talk: { title: 'Дошка спілкування', of: 'дошку спілкування', kind: 'talk' },
  scale: { title: 'Шкала', of: 'шкалу', kind: 'scale' },
  story0: { title: 'Історія 1', of: 'історію', kind: 'story' },
  story1: { title: 'Історія 2', of: 'історію', kind: 'story' },
};

export type ShelterSlotState = 'ready' | 'empty' | 'missing';

export interface ShelterSlotView {
  readonly slot: ShelterSlot;
  readonly role: string;
  /** The role in the accusative, for «Вибрати …». */
  readonly of: string;
  readonly kind: KidTileKind;
  readonly state: ShelterSlotState;
  readonly id: string;
  readonly title: string;
  readonly symbolId: string | null;
  readonly show: readonly string[];
  readonly edit: readonly string[];
  readonly print: readonly string[];
  readonly printQuery: Readonly<Record<string, string>> | null;
}

interface PickerChoice {
  readonly id: string;
  readonly title: string;
}

/** «Укриття» (`/shelter`): the teacher's own shelter supports, one tap away. */
@Component({
  selector: 'app-shelter-page',
  imports: [KidScreenFor, NgTemplateOutlet, RouterLink, KidTileVisual],
  providers: [KidScreenChoice],
  templateUrl: './shelter-page.html',
  styleUrl: './shelter-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:online)': 'prepare()' },
})
export class ShelterPage {
  private readonly packs = inject(ShelterPackService);
  private readonly builder = inject(ShelterPackBuilder);
  private readonly kidStore = inject(KidHomeStore);
  protected readonly kidChoice = inject(KidScreenChoice);
  /** Whose child screen gets the tiles. Nobody is asked until a child has tiles of their own. */
  private readonly kidChild = computed(() =>
    this.kidChoice.anyOwn() ? this.kidChoice.child() : '',
  );
  private readonly kidTiles = computed(() => this.kidStore.tilesOf(this.kidChild()));
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  protected readonly readiness = inject(ShelterReadiness);
  protected readonly online = inject(AppUpdateService).online;

  private readonly packQuery = liveQuerySignal<ShelterPack>(this.packs.pack, { fallback: {} });
  private readonly boardsQuery = liveQuerySignal<Board[]>(inject(BoardRepository).boards, {
    fallback: [],
  });
  private readonly talkQuery = liveQuerySignal<TalkBoard[]>(inject(TalkBoardRepository).boards, {
    fallback: [],
  });
  private readonly scalesQuery = liveQuerySignal<Scale[]>(inject(ScaleRepository).scales, {
    fallback: [],
  });
  private readonly storiesQuery = liveQuerySignal<Story[]>(inject(StoryRepository).stories, {
    fallback: [],
  });

  protected readonly loadFailed = computed(
    () =>
      this.packQuery.failed() ||
      this.boardsQuery.failed() ||
      this.talkQuery.failed() ||
      this.scalesQuery.failed() ||
      this.storiesQuery.failed(),
  );
  private readonly loaded = computed(
    () =>
      this.packQuery.value() !== undefined &&
      this.boardsQuery.value() !== undefined &&
      this.talkQuery.value() !== undefined &&
      this.scalesQuery.value() !== undefined &&
      this.storiesQuery.value() !== undefined,
  );

  protected readonly busy = signal(false);
  protected readonly error = signal('');
  /** Polite announcements: what was made, chosen or added. */
  protected readonly status = signal('');
  /** «Створити набір» is running: the page stays on its first view until every slot is made. */
  private readonly building = signal(false);
  /** «Вибрати наявні…» on the first visit: the slots, each still empty. */
  protected readonly manual = signal(false);

  private readonly packValue = this.packQuery.value;

  protected readonly slots = computed<ShelterSlotView[]>(() => {
    const pack = this.packValue();
    const boards = new Map((this.boardsQuery.value() ?? []).map((item) => [item.id, item]));
    const talks = new Map((this.talkQuery.value() ?? []).map((item) => [item.id, item]));
    const scales = new Map((this.scalesQuery.value() ?? []).map((item) => [item.id, item]));
    const stories = new Map((this.storiesQuery.value() ?? []).map((item) => [item.id, item]));
    return SHELTER_SLOTS.map((slot): ShelterSlotView => {
      const id = shelterSlotId(pack, slot) ?? '';
      const role = ROLE[slot];
      const base = { slot, role: role.title, of: role.of, kind: role.kind, id };
      const none = {
        title: '',
        symbolId: null,
        show: [] as string[],
        edit: [] as string[],
        print: [] as string[],
        printQuery: null,
      };
      if (!id) return { ...base, state: 'empty', ...none };
      switch (slot) {
        case 'board': {
          const item = boards.get(id);
          if (!item) return { ...base, state: 'missing', ...none };
          return {
            ...base,
            state: 'ready',
            title: item.title,
            symbolId: boardPicture(item),
            show: ['/board', id, 'show'],
            edit: ['/board', id, 'edit'],
            print: ['/board', id, 'print'],
            printQuery: null,
          };
        }
        case 'talk': {
          const item = talks.get(id);
          if (!item) return { ...base, state: 'missing', ...none };
          return {
            ...base,
            state: 'ready',
            title: item.title,
            symbolId: talkPicture(item),
            show: ['/talk', id, 'show'],
            edit: ['/talk', id],
            // The talk board has no print page of its own: its editor opens on the print preview.
            print: ['/talk', id],
            printQuery: { print: '1' },
          };
        }
        case 'scale': {
          const item = scales.get(id);
          if (!item) return { ...base, state: 'missing', ...none };
          return {
            ...base,
            state: 'ready',
            title: item.title,
            symbolId: scalePicture(item),
            show: ['/scales', id, 'show'],
            edit: ['/scales', id],
            print: ['/scales', id, 'print'],
            printQuery: null,
          };
        }
        case 'story0':
        case 'story1': {
          const item = stories.get(id);
          if (!item) return { ...base, state: 'missing', ...none };
          return {
            ...base,
            state: 'ready',
            title: item.title,
            symbolId: storyPicture(item),
            show: ['/stories', id, 'read'],
            edit: ['/stories', id, 'edit'],
            print: ['/stories', id, 'print'],
            printQuery: null,
          };
        }
      }
    });
  });

  protected readonly mainSlots = computed(() => this.slots().filter((s) => s.kind !== 'story'));
  protected readonly storySlots = computed(() => this.slots().filter((s) => s.kind === 'story'));

  /** The first visit (nothing made yet), the hub, or still reading. */
  protected readonly view = computed<'loading' | 'first' | 'hub'>(() => {
    if (!this.loaded()) return 'loading';
    if (this.building()) return 'first';
    return hasShelterPack(this.packValue()) || this.manual() ? 'hub' : 'first';
  });

  protected readonly readyCount = computed(
    () => this.slots().filter((s) => s.state === 'ready').length,
  );

  protected readonly readinessText = computed(() => {
    const status = this.readiness.status();
    if (status) return shelterStatusText(status);
    // Nothing is known yet, unless the check itself failed (then the error says so).
    return this.readiness.phase() === 'idle' || this.readiness.error()
      ? ''
      : 'Перевіряємо, чи все збережено…';
  });
  protected readonly canRetry = computed(
    () =>
      ['incomplete', 'app-failed'].includes(this.readiness.status()?.kind ?? '') ||
      !!this.readiness.error(),
  );

  // --- «Вибрати наявну…» -------------------------------------------------------------------
  private readonly picker = viewChild<ElementRef<HTMLDialogElement>>('picker');
  protected readonly pickSlot = signal<ShelterSlotView | undefined>(undefined);
  private pickTrigger: HTMLElement | undefined;
  protected readonly choices = computed<PickerChoice[]>(() => {
    const view = this.pickSlot();
    if (!view) return [];
    const list = (items: readonly { id: string; title: string }[] | undefined) =>
      (items ?? []).map(({ id, title }) => ({ id, title }));
    switch (view.slot) {
      case 'board':
        return list(this.boardsQuery.value());
      case 'talk':
        return list(this.talkQuery.value());
      case 'scale':
        return list(this.scalesQuery.value());
      default:
        return list(this.storiesQuery.value());
    }
  });

  // --- «Додати на дитячий екран» -----------------------------------------------------------
  private readonly kidDialog = viewChild<ElementRef<HTMLDialogElement>>('kidDialog');
  protected readonly kidPicked = signal<ReadonlySet<ShelterSlot>>(
    new Set(SHELTER_KID_DEFAULT_SLOTS),
  );
  protected readonly kidFree = computed(() => freeKidTiles(this.kidTiles()));
  protected readonly kidError = signal('');
  /** Whether a slot's tile is on the child screen already. */
  protected kidHas(view: ShelterSlotView): boolean {
    const id = shelterKidTile(view.slot, view.id).id;
    return this.kidTiles().some((tile) => tile.id === id);
  }
  protected readonly kidChoices = computed(() =>
    this.slots().filter((view) => view.state === 'ready'),
  );
  /** Ticked slots that are not on the child screen yet. */
  protected readonly kidWanted = computed(() =>
    this.kidChoices().filter((view) => this.kidPicked().has(view.slot) && !this.kidHas(view)),
  );

  /** «Увесь набір однією плиткою»: one tile that opens every ready item. */
  protected readonly kidWhole = signal(false);
  protected readonly kidHasWhole = computed(() =>
    this.kidTiles().some((tile) => tile.id === SHELTER_TILE.id),
  );
  /** Every ticked tile that is not on the child screen yet. */
  protected readonly kidWantedTiles = computed<KidTileConfig[]>(() => [
    ...(this.kidWhole() && !this.kidHasWhole() ? [SHELTER_TILE] : []),
    ...this.kidWanted().map((view) => shelterKidTile(view.slot, view.id)),
  ]);
  protected readonly kidNoRoom = computed(() => this.kidWantedTiles().length >= this.kidFree());

  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** A slot that just got its item: its tile link takes the focus once it is on the page. */
  private readonly focusSlot = signal<ShelterSlot | undefined>(undefined);

  constructor() {
    // Opening the hub or choosing another item: store what is missing.
    effect(() => {
      if (this.view() !== 'hub') return;
      this.slots()
        .map((view) => view.id)
        .join('|');
      untracked(() => void this.prepare());
    });
    // The button that made or chose an item is replaced by the tile's link; focus the link
    // (after the page has drawn it), so a keyboard or screen-reader user is not left on nothing.
    effect(() => {
      const slot = this.focusSlot();
      if (!slot || this.slots().find((view) => view.slot === slot)?.state !== 'ready') return;
      untracked(() => this.focusSlot.set(undefined));
      afterNextRender(
        () =>
          this.host.nativeElement
            .querySelector<HTMLElement>(`a.tile[data-slot="${slot}"]`)
            ?.focus(),
        { injector: this.injector },
      );
    });
  }

  protected prepare(): Promise<void> {
    if (this.view() !== 'hub') return Promise.resolve();
    return this.readiness.prepare();
  }

  protected async create(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.building.set(true);
    this.error.set('');
    try {
      const result = await this.builder.createAll();
      this.report(result.failed.length, result.error);
      if (result.created.length) announceText(this.status, 'Набір для укриття створено.');
    } finally {
      this.building.set(false);
      this.busy.set(false);
      // The hub appears when the build is over; its heading takes the focus the button had.
      if (this.view() === 'hub') this.focusHeading();
    }
  }

  protected async makeSlot(view: ShelterSlotView, event: Event): Promise<void> {
    if (this.busy()) return;
    const trigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    this.busy.set(true);
    this.error.set('');
    try {
      const result = await this.builder.recreate(view.slot);
      this.report(result.failed.length, result.error);
      if (result.created.length) {
        announceText(this.status, `${view.role}: створено.`);
        // The button gives way to the new tile's link.
        this.focusSlot.set(view.slot);
      } else {
        this.refocus(trigger);
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** The button was disabled while the work ran, which drops its focus: give it back. */
  private refocus(element: HTMLElement | undefined): void {
    afterNextRender(() => element?.isConnected && element.focus(), { injector: this.injector });
  }

  private report(failed: number, error: unknown): void {
    if (!failed) return;
    this.error.set(
      saveErrorMessage(
        error,
        'Не вдалося створити частину набору. Перевірте, чи є вільне місце на пристрої, і спробуйте ще.',
      ),
    );
  }

  protected openPicker(view: ShelterSlotView, event: Event): void {
    this.pickSlot.set(view);
    this.pickTrigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    this.picker()?.nativeElement.showModal();
  }

  protected async choose(view: ShelterSlotView, choice: PickerChoice): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const done = await this.packs.choose(view.slot, choice.id);
      if (done) {
        announceText(this.status, `${view.role}: вибрано «${choice.title}».`);
      } else {
        this.error.set('Цей елемент уже видалено. Виберіть інший.');
        return;
      }
      // The slot's button is replaced by the chosen item's tile (or stays, for «Вибрати іншу»).
      this.closePicker(view.state === 'ready' ? 'trigger' : 'tile');
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося зберегти вибір. Спробуйте ще.'));
    } finally {
      this.busy.set(false);
    }
  }

  /** Closes the picker; focus goes back to the button that opened it, or to the new tile. */
  protected closePicker(returnTo: 'trigger' | 'tile' = 'trigger'): void {
    const slot = this.pickSlot()?.slot;
    this.picker()?.nativeElement.close();
    this.pickSlot.set(undefined);
    if (returnTo === 'tile' && slot) this.focusSlot.set(slot);
    else this.pickTrigger?.focus();
    this.pickTrigger = undefined;
  }

  protected openKidDialog(): void {
    this.suggestKidTiles();
    this.kidDialog()?.nativeElement.showModal();
  }

  /** What is ticked at first, for the screen chosen now. */
  protected suggestKidTiles(): void {
    this.kidError.set('');
    // The schedule and the talk board, unless they are on the screen already or do not fit.
    const free = this.kidFree();
    const ticked = this.kidChoices()
      .filter((view) => SHELTER_KID_DEFAULT_SLOTS.includes(view.slot) && !this.kidHas(view))
      .slice(0, free)
      .map((view) => view.slot);
    this.kidPicked.set(new Set(ticked));
    this.kidWhole.set(false);
  }

  protected toggleKid(view: ShelterSlotView, checked: boolean): void {
    const next = new Set(this.kidPicked());
    if (checked) next.add(view.slot);
    else next.delete(view.slot);
    this.kidPicked.set(next);
  }

  /** A box that is not ticked cannot be ticked once the free places are used up. */
  protected kidDisabled(view: ShelterSlotView): boolean {
    if (this.kidHas(view)) return true;
    return !this.kidPicked().has(view.slot) && this.kidNoRoom();
  }

  protected addToKidScreen(): void {
    const plan = planKidTiles(this.kidTiles(), this.kidWantedTiles());
    if (plan.added.length) {
      // Saved first: when the browser refuses, the screen keeps its old tiles and this stays retryable.
      if (!this.kidStore.saveTiles(plan.tiles, this.kidChild())) {
        this.kidError.set(
          'Не вдалося зберегти дитячий екран: браузер не дає записати налаштування. Спробуйте ще раз.',
        );
        return;
      }
    }
    this.kidDialog()?.nativeElement.close();
    announceText(
      this.status,
      plan.added.length
        ? `На дитячий екран додано: ${plan.added.length}.`
        : 'На дитячий екран нічого не додано.',
    );
  }

  private focusHeading(): void {
    // The view switches to the hub on the next change detection; focus its heading after that.
    const win = this.document.defaultView;
    (win?.requestAnimationFrame ?? ((cb: () => void) => setTimeout(cb, 0)))(() => {
      this.heading()?.nativeElement.focus();
    });
  }
}
