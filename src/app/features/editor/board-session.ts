import { LEAVE_SHOW } from '../../core/ready-page';
import { leaveShelterShow } from '../../core/shelter-show-navigation';
import { Location } from '@angular/common';
import {
  computed,
  DestroyRef,
  inject,
  Injectable,
  InjectionToken,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { liveQuery } from 'dexie';
import type { Board, BoardItem, ScheduleShowMode, SymbolRecord } from '../../core/models';
import { boardRecordingIds, type RecordingRecord } from '../../core/recording';
import {
  BoardConflictError,
  BoardDeletedError,
  BoardRepository,
} from '../../core/services/board-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { isCancelled } from '../../core/plan-change';
import { openingDay, resetProgress } from '../../core/week';
import { findStep } from '../boards/same-step';
import { KidSession, kidReturnQuery } from '../kid-home/kid-session';
import { boardSymbolIds, withEmptySlots } from './board-pictures';

export const RELOAD_ON_CONFLICT = new InjectionToken<boolean>('RELOAD_ON_CONFLICT');

/** Every write moves `updatedAt`; that alone changes nothing on the screen. */
function sameContent(a: Board, b: Board): boolean {
  const content = (board: Board) => JSON.stringify({ ...board, updatedAt: 0 });
  return content(a) === content(b);
}

/** What decides which card lies where on the child's screen: a new title or voice does not. */
function layoutOf({ type, items, days, style }: Board): string {
  // One tick moves these on to another card, or moves the cards.
  const ticksMove =
    type === 'choice' || (type === 'schedule' && (style.showMode ?? 'all') !== 'all');
  return JSON.stringify([
    items.map((item) => [
      item.symbolId,
      item.label,
      ticksMove && item.done,
      // Cancelled, a card stops being a button.
      isCancelled(item),
    ]),
    days?.map(({ count }) => count),
    style,
  ]);
}

interface Picture {
  url: string;
  label: string;
  cached: boolean;
}

type FetchedPicture = readonly [id: string, record: SymbolRecord | undefined];

/** One instance per routed page. Only the original board is ever saved. */
@Injectable()
export class BoardSession {
  private readonly repository = inject(BoardRepository);
  private readonly reloadOnConflict = inject(RELOAD_ON_CONFLICT, { optional: true });
  private readonly leaveShow = inject(LEAVE_SHOW, { optional: true });
  private readonly library = inject(SymbolLibraryService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pictures = signal(new Map<string, Picture | null>());
  private generation = 0;
  /** Counts the editor's changes, so a reload notices one made while it was reading. */
  private editSeq = 0;
  private pictureRequest = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private pending: (() => Promise<Board>)[] = [];
  private lastSavedAt = 0;
  private saving = Promise.resolve(true);
  /** Show mode: the stored board, watched for changes from other tabs. */
  private watching?: { id: string; unsubscribe: () => void };
  private followRequest = 0;
  /** Counts the versions from other tabs that Show took over. */
  readonly followed = signal(0);
  /** Counts those of them that put other cards under the child's finger. */
  readonly rearranged = signal(0);

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly kidSession = inject(KidSession);
  private readonly fromKidParam = signal(this.route.snapshot.queryParamMap.get('from') === 'kid');
  /** Opened from the «Укриття» hub: leaving goes back there, whatever the history holds. */
  private readonly fromShelter = signal(
    this.route.snapshot.queryParamMap.get('from') === 'shelter',
  );
  readonly canGoBack = !!this.router.currentNavigation()?.previousNavigation;
  readonly fromKid = computed(() => this.kidSession.active() && this.fromKidParam());
  readonly revision = signal(0);

  goBack(): void {
    if (this.fromKid()) {
      void this.router.navigate(['/kid'], {
        queryParams: kidReturnQuery(this.route.snapshot.queryParamMap),
        replaceUrl: true,
      });
      return;
    }
    if (this.fromShelter()) {
      leaveShelterShow(this.location, this.router);
      return;
    }
    if (this.leaveShow) return this.leaveShow();
    if (this.canGoBack) this.location.back();
    else void this.router.navigate(['/board', this.board()!.id, 'edit'], { replaceUrl: true });
  }

  readonly board = signal<Board | undefined>(undefined);
  readonly day = linkedSignal<{ id?: string; length: number }, number>({
    source: () => ({ id: this.board()?.id, length: this.board()?.days?.length ?? 0 }),
    computation: ({ id, length }, previous): number =>
      previous && previous.source.id === id && previous.value < length
        ? previous.value
        : openingDay(length),
  });
  readonly error = signal('');
  /** Polite announcement after a save removes a missing picture or child profile. */
  readonly syncNote = signal('');
  readonly status = signal<'saved' | 'saving' | 'failed' | 'conflict'>('saved');
  /** The editor records: a change from another tab must not replace the card under the microphone. */
  recordingBusy: () => boolean = () => false;
  /** New and undoable clips, kept in memory until a saved card refers to them. */
  readonly recordingDrafts = computed(() => {
    this.revision();
    return new Map<string, RecordingRecord>();
  });
  readonly images = computed(() =>
    Object.fromEntries(Array.from(this.pictures(), ([id, picture]) => [id, picture?.url ?? ''])),
  );
  readonly labels = computed(() =>
    Object.fromEntries(
      Array.from(this.pictures(), ([id, picture]) => [id, picture?.label ?? 'символ видалено']),
    ),
  );

  // Render missing records as empty slots, preserving their ids and overrides in storage.
  readonly preview = computed(() => {
    const board = this.board();
    if (!board) return;
    return withEmptySlots(board, (item) => this.missing(item));
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.fromKidParam.set(params.get('from') === 'kid');
      this.fromShelter.set(params.get('from') === 'shelter');
    });
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      void this.load(params.get('id')!);
    });
    this.destroyRef.onDestroy(() => {
      this.generation++;
      this.watching?.unsubscribe();
      void this.flush();
      this.releaseUnused(new Set());
    });
  }

  missing(item: BoardItem): boolean {
    return !!item.symbolId && this.pictures().get(item.symbolId) === null;
  }

  /**
   * Ask the browser to confirm closing the tab while edits are still waiting or being written.
   * Show asks only after a write has failed: a tap is written at once, with nothing to wait for,
   * and a child must not meet a browser prompt in the moment that takes.
   */
  guardUnload(event: BeforeUnloadEvent): void {
    const unsaved = this.reloadOnConflict
      ? this.status() === 'failed' || this.status() === 'conflict'
      : this.status() !== 'saved' || this.pending.length > 0;
    if (unsaved) {
      event.preventDefault();
      event.returnValue = true;
    }
  }

  reload(): Promise<void> {
    return this.load(this.board()!.id);
  }

  /** Show mode: watches the stored board from its first loading on. */
  private watch(id: string): void {
    if (this.watching?.id === id) {
      // A newer version may have been stored while this one was loading.
      void this.follow();
      return;
    }
    this.watching?.unsubscribe();
    const subscription = liveQuery(() => this.repository.get(id)).subscribe({
      next: (stored) => {
        if (this.watching?.id !== id) return;
        if (this.board()) void this.follow();
        // Deleted in another tab, and the teacher took that back.
        else if (stored) void this.load(id, stored);
      },
      // Then a tap or a return to the tab still finds a newer version.
      error: () => undefined,
    });
    this.watching = { id, unsubscribe: () => subscription.unsubscribe() };
  }

  /**
   * Show mode: draws what is stored when it is not what is on the screen. It never writes, so the
   * tab's own taps, which it hears about too, change nothing here.
   */
  private async follow(): Promise<void> {
    const request = ++this.followRequest;
    const generation = this.generation;
    const outdated = () => request !== this.followRequest || generation !== this.generation;
    try {
      while (this.board()) {
        // A tap made meanwhile is on the screen but not yet in what was read: read again.
        const saving = this.saving;
        await saving;
        if (outdated()) return;
        if (saving !== this.saving) continue;
        // A tap that could not be stored stays on the screen until «Повторити».
        if (this.pending.length) return;
        const stored = await this.repository.get(this.board()!.id);
        if (outdated()) return;
        if (saving !== this.saving) continue;
        if (!stored) return this.deleted();
        this.lastSavedAt = stored.updatedAt;
        if (sameContent(stored, this.board()!)) return;
        const ids = boardSymbolIds(stored);
        const fetched = await this.fetchPictures(ids);
        if (outdated()) return;
        if (saving !== this.saving) continue;
        this.commitPictures(ids, fetched);
        const moved = layoutOf(stored) !== layoutOf(this.board()!);
        this.board.set(stored);
        if (moved) this.rearranged.update((count) => count + 1);
        this.followed.update((count) => count + 1);
        return;
      }
    } catch {
      if (!outdated()) this.error.set('Не вдалося перевірити зміни дошки.');
    }
  }

  /**
   * Show mode: one tap to store. When the teacher changed the cards meanwhile, `write` is asked again
   * with the newer version; it gives nothing when the tapped card is no longer there.
   */
  private storeTap(shown: Board, write: (now: Board) => Promise<Board> | undefined): void {
    this.pending.push(async () => {
      let now = shown;
      for (let attempt = 1; ; attempt++) {
        try {
          return (await write(now)) ?? now;
        } catch (error) {
          if (!(error instanceof BoardConflictError) || attempt === 5) throw error;
          const stored = await this.repository.get(shown.id);
          if (!stored) throw new BoardDeletedError();
          now = stored;
        }
      }
    });
    void this.flush();
  }

  async checkForChanges(): Promise<void> {
    if (this.reloadOnConflict) return this.follow();
    const generation = this.generation;
    const board = this.board();
    if (!board) return;
    try {
      let stored: Board | undefined;
      let saving: Promise<boolean>;
      // Re-read if a write started while we were reading, so our own save is not
      // mistaken for a change from another tab.
      do {
        saving = this.saving;
        await saving;
        stored = await this.repository.get(board.id);
        if (generation !== this.generation) return;
      } while (this.saving !== saving);
      if (!stored) this.deleted();
      else if (stored.updatedAt > this.lastSavedAt) {
        if (this.pending.length || this.recordingBusy()) await this.conflict();
        else await this.load(board.id, stored);
      }
    } catch {
      if (generation === this.generation) this.error.set('Не вдалося перевірити зміни дошки.');
    }
  }

  private async conflict(): Promise<boolean> {
    // Show has only progress taps. Drop the stale queue before an exit guard can retry it.
    if (this.reloadOnConflict) {
      await this.reload();
      return true;
    }
    clearTimeout(this.timer);
    this.status.set('conflict');
    return false;
  }

  private deleted(): void {
    this.generation++;
    clearTimeout(this.timer);
    this.pending = [];
    this.saving = Promise.resolve(true);
    this.status.set('saved');
    this.syncNote.set('');
    this.board.set(undefined);
    this.releaseUnused(new Set());
    this.error.set('Цю дошку видалено');
  }

  private async load(id: string, stored?: Board): Promise<void> {
    const generation = ++this.generation;
    const editSeq = this.editSeq;
    // Reloading the board already on screen keeps it visible until the fresh copy is
    // ready, so Show stays in fullscreen; commitPictures releases unused images.
    const keep = this.board()?.id === id;
    // Another board is opened: news of the last one must not bring it back.
    if (this.watching && this.watching.id !== id) {
      this.watching.unsubscribe();
      this.watching = undefined;
    }
    // The editor stays in use meanwhile: what is typed or recorded belongs to the old card.
    const editing = keep && !this.reloadOnConflict;
    const edited = () => editing && (editSeq !== this.editSeq || this.recordingBusy());
    const reset = () => {
      clearTimeout(this.timer);
      this.pending = [];
      this.saving = Promise.resolve(true);
      this.revision.update((value) => value + 1);
      this.status.set('saved');
    };
    this.syncNote.set('');
    if (!editing) reset();
    if (!keep) {
      this.board.set(undefined);
      this.releaseUnused(new Set());
    }
    this.error.set('');
    try {
      const board = stored ?? (await this.repository.get(id));
      if (generation !== this.generation) return;
      if (!board) {
        if (editing) this.deleted();
        else {
          this.error.set(
            'Дошку не знайдено. Можливо, її видалено або збережено в іншому браузері.',
          );
        }
        return;
      }
      const ids = boardSymbolIds(board);
      const fetched = await this.fetchPictures(ids);
      if (generation !== this.generation) return;
      if (edited()) {
        // Neither overwrite the local edit nor let it be saved over the other tab's version.
        await this.conflict();
        return;
      }
      if (editing) reset();
      this.lastSavedAt = board.updatedAt;
      this.pictureRequest++;
      this.commitPictures(ids, fetched);
      this.board.set(board);
      if (this.reloadOnConflict) this.watch(id);
    } catch {
      if (generation !== this.generation) return;
      if (edited()) await this.conflict();
      else this.error.set('Не вдалося відкрити дошку. Спробуйте ще раз.');
    }
  }

  private releaseUnused(ids: ReadonlySet<string>): void {
    for (const [id, picture] of this.pictures()) {
      if (!ids.has(id) && picture?.cached) this.library.releaseObjectUrl(id);
    }
    if (!ids.size) this.pictures.set(new Map());
  }

  private fetchPictures(
    ids: ReadonlySet<string>,
    picked?: SymbolRecord,
  ): Promise<FetchedPicture[]> {
    const previous = this.pictures();
    return Promise.all(
      [...ids]
        .filter((id) => !previous.has(id) || id === picked?.id)
        .map(async (id) => [id, picked?.id === id ? picked : await this.library.get(id)] as const),
    );
  }

  private commitPictures(ids: ReadonlySet<string>, fetched: readonly FetchedPicture[]): void {
    const previous = this.pictures();
    const fetchedIds = new Set(fetched.map(([id]) => id));
    const retained = new Set([...ids].filter((id) => previous.has(id) && !fetchedIds.has(id)));
    if (retained.size === ids.size && retained.size === previous.size) return;
    const next = new Map([...previous].filter(([id]) => retained.has(id)));
    for (const [id, record] of fetched) {
      next.set(
        id,
        record
          ? {
              url: this.library.acquireObjectUrl(record),
              label: record.labelUk,
              cached: !!record.imageBlob,
            }
          : null,
      );
    }
    this.releaseUnused(retained);
    this.pictures.set(next);
  }

  private async resolvePictures(board: Board, picked?: SymbolRecord): Promise<void> {
    const request = ++this.pictureRequest;
    const generation = this.generation;
    const ids = boardSymbolIds(board);
    const fetched = await this.fetchPictures(ids, picked);
    if (generation !== this.generation || request !== this.pictureRequest) return;
    this.commitPictures(ids, fetched);
  }

  change(board: Board, debounce = 0, picked?: SymbolRecord): void {
    this.editSeq++;
    this.board.set(board);
    this.error.set('');
    this.syncNote.set('');
    const generation = this.generation;
    void this.resolvePictures(board, picked).catch(() => {
      if (generation === this.generation) this.error.set('Не вдалося завантажити символи.');
    });
    // An editor snapshot supersedes earlier edits. Never derive the version from
    // a draft or an undo snapshot, whose timestamp can differ from the last write.
    const drafts = this.recordingDrafts();
    this.pending = [() => this.repository.save(board, this.lastSavedAt, drafts)];
    if (this.status() === 'conflict') return;
    this.status.set('saving');
    clearTimeout(this.timer);
    if (debounce) this.timer = setTimeout(() => void this.flush(), debounce);
    else void this.flush();
  }

  toggle(index: number): void {
    const board = this.board()!;
    const item = this.preview()!.items[index];
    if (!item || (board.type !== 'token' && !item.symbolId) || isCancelled(item)) return;
    const done = !item.done;
    const items = board.items.map((entry, i) => (i === index ? { ...entry, done } : entry));
    this.board.set({ ...board, items });
    this.storeTap(board, (now) => {
      const at = now === board ? index : findStep(board, index, now);
      return at === undefined ? undefined : this.repository.setDone(now, at, done);
    });
  }

  /** Show mode: the adult picks another way to present a schedule; it is saved with the board. */
  setShowMode(showMode: ScheduleShowMode): void {
    const board = this.board();
    if (!board || board.type !== 'schedule' || (board.style.showMode ?? 'all') === showMode) return;
    // Same path as a done tap: it patches just this style field, so a rename elsewhere neither
    // conflicts nor takes the choice back (a full save would, and Show then reloads the board).
    this.board.set({ ...board, style: { ...board.style, showMode } });
    this.storeTap(board, (now) => this.repository.setShowMode(now, showMode));
  }

  resetDone(): void {
    const board = this.board()!;
    const day = board.type === 'week' ? this.day() : undefined;
    const items = resetProgress(board, day);
    this.board.set({ ...board, items });
    this.storeTap(board, (now) =>
      day === undefined ? this.repository.resetDone(now) : this.repository.resetDone(now, day),
    );
  }

  selectChoice(index: number | null): void {
    const board = this.board()!;
    if (index !== null) {
      const item = this.preview()!.items[index];
      if (!item || !item.symbolId) return;
    }
    const items = board.items.map((entry, i) => ({
      ...entry,
      done: index !== null && i === index,
    }));
    this.board.set({ ...board, items });
    this.storeTap(board, (now) => {
      const at = now === board || index === null ? index : findStep(board, index, now);
      return at === undefined ? undefined : this.repository.setChoice(now, at);
    });
  }

  /** Block route changes until the newest edit is saved, including edits during a write. */
  async canLeave(): Promise<boolean> {
    while (true) {
      const write = this.flush();
      const saved = await write;
      if (this.saving !== write || (saved && this.pending.length)) continue;
      if (saved) return true;
      if (!window.confirm('Не вдалося зберегти зміни. Вийти без збереження?')) return false;
      this.pending = [];
      this.saving = Promise.resolve(true);
      return true;
    }
  }

  /**
   * The repository drops a picture or child deleted in another tab since this editor loaded. When
   * nothing newer is queued (so no typing is in progress), show what was stored instead of saying
   * «saved» over content the repository removed. Only the fields it cleans are replaced.
   */
  private adopt(saved: Board): void {
    const board = this.board();
    if (!board || board.id !== saved.id) return;
    const shape = (b: Board) => b.style.tokenShape;
    const same =
      JSON.stringify([board.items, board.reward, shape(board), board.childProfileId]) ===
      JSON.stringify([saved.items, saved.reward, shape(saved), saved.childProfileId]);
    if (same) return;
    const next: Board = { ...board, items: saved.items, style: { ...board.style } };
    if (saved.reward) next.reward = saved.reward;
    else delete next.reward;
    if (shape(saved) === undefined) delete next.style.tokenShape;
    else next.style.tokenShape = shape(saved);
    if (saved.childProfileId === undefined) delete next.childProfileId;
    else next.childProfileId = saved.childProfileId;
    const droppedPicture =
      board.items.some((item, i) => item.symbolId && !saved.items[i]?.symbolId) ||
      (board.reward?.symbolId && !saved.reward?.symbolId) ||
      (shape(board) !== shape(saved) && !['star', 'smiley'].includes(shape(board) ?? 'star'));
    const notes: string[] = [];
    if (droppedPicture) {
      notes.push('Деякі символи видалено в іншій вкладці — їх прибрано з дошки.');
    }
    if (board.childProfileId && !saved.childProfileId) {
      notes.push('Профіль дитини видалено в іншій вкладці — його від’єднано від дошки.');
    }
    const kept = new Set(boardRecordingIds(saved));
    if (!droppedPicture && boardRecordingIds(board).some((id) => !kept.has(id))) {
      notes.push('Запис голосу не знайдено на цьому пристрої. За потреби запишіть голос знову.');
    }
    this.board.set(next);
    if (notes.length) this.syncNote.set(notes.join(' '));
    const generation = this.generation;
    void this.resolvePictures(next).catch(() => {
      if (generation === this.generation) this.error.set('Не вдалося завантажити символи.');
    });
  }

  /** Serialize writes and keep failed Show taps in order for retry. */
  flush(): Promise<boolean> {
    clearTimeout(this.timer);
    if (!this.pending.length) return this.saving;
    if (this.status() !== 'conflict') this.status.set('saving');
    this.saving = this.saving.then(async () => {
      if (this.status() === 'conflict') return false;
      const generation = this.generation;
      try {
        for (const write of this.pending.slice()) {
          const saved = await write();
          if (generation !== this.generation) return true;
          this.lastSavedAt = saved.updatedAt;
          if (this.pending[0] === write) this.pending.shift();
          if (this.pending.length) continue;
          // Show takes over the whole stored board, also what the tap did not touch.
          if (this.reloadOnConflict) void this.follow();
          else this.adopt(saved);
        }
        if (!this.pending.length) this.status.set('saved');
        return true;
      } catch (error) {
        if (generation !== this.generation) return true;
        if (error instanceof BoardDeletedError) {
          this.deleted();
          return true;
        }
        if (error instanceof BoardConflictError) return this.conflict();
        this.status.set('failed');
        return false;
      }
    });
    return this.saving;
  }
}
