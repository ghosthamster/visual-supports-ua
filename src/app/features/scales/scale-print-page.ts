import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../../core/models';
import type { Scale } from '../../core/scale';
import { ScaleRepository } from '../../core/services/scale-repository';
import { SettingsService } from '../../core/services/settings.service';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { pickReadableTextColor } from '../boards/color-contrast';
import { PrintHint } from '../boards/print-hint/print-hint';
import { PrintSheet } from '../boards/print-sheet/print-sheet';
import { ScalePoster } from './scale-poster';
import { fitPaperToScreen } from '../boards/print-sheet/fit-paper';

export type ScalePrintMode = 'poster' | 'cards2';

@Component({
  selector: 'app-scale-print-page',
  imports: [PrintHint, PrintSheet, RouterLink, ScalePoster],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './scale-print-page.html',
  styleUrl: './scale-print-page.scss',
})
export class ScalePrintPage {
  private readonly repo = inject(ScaleRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  private generation = 0;

  protected readonly scale = signal<Scale | undefined>(undefined);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly records = signal(new Map<string, SymbolRecord>());
  protected readonly images = signal(new Map<string, string>());
  protected readonly attribution = signal<string | undefined>(undefined);

  protected readonly mode = signal<ScalePrintMode>('poster');
  protected readonly cutLines = signal(true);
  protected readonly cardCopies = [0, 1] as const;

  constructor() {
    fitPaperToScreen();
    inject(SettingsService)
      .load()
      .then((settings) => this.attribution.set(settings.attributionText))
      .catch(() => this.attribution.set(ARASAAC_ATTRIBUTION));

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

  protected setMode(value: string): void {
    if (value === 'poster' || value === 'cards2') {
      this.mode.set(value);
    }
  }

  protected badgeTextColor(hex: string): string {
    return pickReadableTextColor(hex) ?? '#ffffff';
  }

  protected async print(): Promise<void> {
    const imgs = this.element.nativeElement.querySelectorAll('img');
    await Promise.allSettled([
      this.document.fonts?.ready,
      ...Array.from(imgs, (image) => image.decode?.()),
    ]);
    if (!this.destroyRef.destroyed) {
      this.document.defaultView?.print();
    }
  }

  private async load(id: string): Promise<void> {
    const gen = ++this.generation;
    this.loading.set(true);
    this.error.set('');
    this.scale.set(undefined);
    this.records.set(new Map());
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
    } finally {
      if (gen === this.generation) this.loading.set(false);
    }
  }
}
