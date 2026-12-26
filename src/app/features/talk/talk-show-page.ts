import { leaveShelterShow } from '../../core/shelter-show-navigation';
import { Location } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { SymbolRecord } from '../../core/models';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { storageErrorMessage } from '../../core/storage-errors';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import type { TalkBoard } from '../../core/talk-board';
import { KidSession, kidReturnQuery } from '../kid-home/kid-session';
import { TalkBoardsShow } from './talk-boards-show';

/** Standalone full-screen child view for a communication board (`/talk/:id/show`). */
@Component({
  selector: 'app-talk-show-page',
  imports: [RouterLink, TalkBoardsShow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (board(); as current) {
      <app-talk-boards-show
        [board]="current"
        [images]="images()"
        (soundChange)="toggleSound($event)"
        (exit)="goBack()"
      />
    } @else if (error()) {
      <div class="state-box">
        <h1>Не вдалося відкрити дошку спілкування</h1>
        <p role="alert">{{ error() }}</p>
        @if (fromKid()) {
          <a class="vs-btn" routerLink="/kid">Назад на дитячий екран</a>
        } @else {
          <a class="vs-btn" routerLink="/talk">До дошок спілкування</a>
        }
      </div>
    } @else {
      <div class="state-box">
        <p role="status">Відкриваю дошку…</p>
      </div>
    }
  `,
  styles: `
    .state-box {
      display: grid;
      justify-items: start;
      gap: var(--space-4, 16px);
      padding: var(--space-6, 24px);
    }
  `,
})
export class TalkShowPage {
  private readonly repo = inject(TalkBoardRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly kidSession = inject(KidSession);

  private readonly canGoBack = !!this.router.currentNavigation()?.previousNavigation;
  private readonly fromKidParam = signal(this.route.snapshot.queryParamMap.get('from') === 'kid');
  /** Opened from the «Укриття» hub: leaving goes back there, whatever the history holds. */
  private readonly fromShelter = signal(
    this.route.snapshot.queryParamMap.get('from') === 'shelter',
  );
  private generation = 0;
  /** True while a sound write loop runs; cleared synchronously when the loop exits. */
  private flushing = false;

  protected readonly fromKid = computed(() => this.kidSession.active() && this.fromKidParam());
  protected readonly board = signal<TalkBoard | undefined>(undefined);
  protected readonly records = signal(new Map<string, SymbolRecord>());
  protected readonly images = signal(new Map<string, string>());
  protected readonly error = signal('');

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.fromKidParam.set(params.get('from') === 'kid');
      this.fromShelter.set(params.get('from') === 'shelter');
    });
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = params.get('id');
      if (id) void this.load(id);
    });
    effect((onCleanup) => {
      const records = this.records();
      const urls = new Map<string, string>();
      for (const record of records.values()) {
        urls.set(record.id, this.library.acquireObjectUrl(record));
      }
      this.images.set(urls);
      onCleanup(() => {
        for (const record of records.values()) {
          if (record.imageBlob) this.library.releaseObjectUrl(record.id);
        }
      });
    });
  }

  protected toggleSound(sound: boolean): void {
    const current = this.board();
    if (!current) return;
    this.board.set({ ...current, sound });
    if (!this.flushing) {
      this.flushing = true;
      void this.flushSound();
    }
  }

  // Serialize and coalesce sound toggles during a write, carrying forward only the new revision.
  private async flushSound(): Promise<void> {
    const gen = this.generation;
    try {
      while (true) {
        const snapshot = this.board();
        if (!snapshot || gen !== this.generation) return;
        const saved = await this.repo.save(snapshot);
        if (gen !== this.generation) return;
        if (this.board() === snapshot) {
          this.board.set(saved);
          return;
        }
        this.board.update((board) =>
          board && board.id === saved.id ? { ...board, updatedAt: saved.updatedAt } : board,
        );
      }
    } catch {
      // Keep working in-memory if another tab edited the board.
    } finally {
      if (gen === this.generation) this.flushing = false;
    }
  }

  protected goBack(): void {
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
    const id = this.board()?.id;
    if (this.canGoBack) this.location.back();
    else if (id) void this.router.navigate(['/talk', id], { replaceUrl: true });
    else void this.router.navigate(['/talk'], { replaceUrl: true });
  }

  private async load(id: string): Promise<void> {
    const gen = ++this.generation;
    this.flushing = false;
    this.board.set(undefined);
    this.records.set(new Map());
    this.error.set('');
    try {
      const board = await this.repo.get(id);
      if (gen !== this.generation) return;
      if (!board) {
        this.error.set('Дошку не знайдено. Можливо, її видалено.');
        return;
      }
      const pictures = await this.repo.pictures(board);
      if (gen !== this.generation) return;
      this.records.set(pictures);
      this.board.set(board);
    } catch (error) {
      if (gen !== this.generation) return;
      this.error.set(storageErrorMessage(error) ?? 'Не вдалося відкрити дошку.');
    }
  }
}
