import { LEAVE_SHOW } from '../../core/ready-page';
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
import { bundledPicture } from '../../core/bundled-pictures';
import type { SymbolRecord } from '../../core/models';
import type { Scale } from '../../core/scale';
import { ScaleRepository } from '../../core/services/scale-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { KidSession, kidReturnQuery } from '../kid-home/kid-session';
import { ScaleShow } from './scale-show';

/** Standalone full-screen child view for a self-regulation scale (`/scales/:id/show`). */
@Component({
  selector: 'app-scale-show-page',
  imports: [RouterLink, ScaleShow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (scale(); as current) {
      <app-scale-show
        [scale]="current"
        [images]="images()"
        (soundChange)="toggleSound($event)"
        (exit)="goBack()"
      />
    } @else if (error()) {
      <div class="state-box">
        <h1>Не вдалося відкрити шкалу</h1>
        <p role="alert">{{ error() }}</p>
        @if (fromKid()) {
          <a class="vs-btn" routerLink="/kid">Назад на дитячий екран</a>
        } @else {
          <a class="vs-btn" routerLink="/scales">До шкал</a>
        }
      </div>
    } @else {
      <div class="state-box">
        <p role="status">Відкриваю шкалу…</p>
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
export class ScaleShowPage {
  private readonly repo = inject(ScaleRepository);
  private readonly leaveShow = inject(LEAVE_SHOW, { optional: true });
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
  private flushing = false;

  protected readonly fromKid = computed(() => this.kidSession.active() && this.fromKidParam());
  protected readonly scale = signal<Scale | undefined>(undefined);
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
        // The app's own copy does not wait for a network that may not be there.
        const own = record.imageBlob ? undefined : bundledPicture(record.id);
        urls.set(record.id, own ?? this.library.acquireObjectUrl(record));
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
    const current = this.scale();
    if (!current) return;
    this.scale.set({ ...current, sound });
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
        const snapshot = this.scale();
        if (!snapshot || gen !== this.generation) return;
        const saved = await this.repo.save(snapshot);
        if (gen !== this.generation) return;
        if (this.scale() === snapshot) {
          this.scale.set(saved);
          return;
        }
        this.scale.update((scale) =>
          scale && scale.id === saved.id ? { ...scale, updatedAt: saved.updatedAt } : scale,
        );
      }
    } catch {
      // Keep working in-memory if another tab edited the scale.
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
    if (this.leaveShow) return this.leaveShow();
    const id = this.scale()?.id;
    if (this.canGoBack) this.location.back();
    else if (id) void this.router.navigate(['/scales', id], { replaceUrl: true });
    else void this.router.navigate(['/scales'], { replaceUrl: true });
  }

  private async load(id: string): Promise<void> {
    const gen = ++this.generation;
    this.flushing = false;
    this.scale.set(undefined);
    this.records.set(new Map());
    this.error.set('');
    try {
      const found = await this.repo.get(id);
      if (gen !== this.generation) return;
      if (!found) {
        this.error.set('Шкалу не знайдено. Можливо, її видалено.');
        return;
      }
      const pictures = await this.repo.pictures(found);
      if (gen !== this.generation) return;
      this.records.set(pictures);
      this.scale.set(found);
    } catch {
      if (gen === this.generation) this.error.set('Не вдалося відкрити шкалу.');
    }
  }
}
