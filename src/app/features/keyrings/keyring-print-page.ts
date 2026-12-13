import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { KeyringSet } from '../../core/keyring';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../../core/models';
import { KeyringRepository } from '../../core/services/keyring-repository';
import { SettingsService } from '../../core/services/settings.service';
import { symbolImageUrls } from './keyring-images';
import { KEYRING_SIZE_LABEL, keyringGrid, keyringPageCount } from './keyring-layout';
import { KeyringPrint } from './keyring-print';

@Component({
  selector: 'app-keyring-print-page',
  imports: [KeyringPrint, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './keyring-print-page.html',
  styleUrl: './keyring-print-page.scss',
})
export class KeyringPrintPage {
  private readonly repo = inject(KeyringRepository);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sheets = viewChild(KeyringPrint);

  private generation = 0;

  protected readonly set = signal<KeyringSet | undefined>(undefined);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly records = signal<ReadonlyMap<string, SymbolRecord>>(new Map());
  protected readonly images = symbolImageUrls(this.records);
  protected readonly attribution = signal<string | undefined>(undefined);

  protected readonly facts = computed(() => {
    const current = this.set();
    if (!current) return null;
    const grid = keyringGrid(current.size, current.sides);
    return {
      size: KEYRING_SIZE_LABEL[current.size],
      perPage: grid.perPage,
      pages: keyringPageCount(current.cards.length, current.size, current.sides),
    };
  });

  constructor() {
    inject(SettingsService)
      .load()
      .then((settings) => this.attribution.set(settings.attributionText))
      .catch(() => this.attribution.set(ARASAAC_ATTRIBUTION));

    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = params.get('id');
      if (id) void this.load(id);
    });
  }

  protected async print(): Promise<void> {
    const current = this.set();
    const images = this.element.nativeElement.querySelectorAll('img');
    const [results] = await Promise.all([
      Promise.allSettled(Array.from(images, (image) => image.decode?.())),
      this.document.fonts?.ready,
    ]);
    if (this.destroyRef.destroyed || current !== this.set()) return;
    // A decode can reject before the image's error event. Show the fallback for review first.
    const failed = results.flatMap((result, i) =>
      result.status === 'rejected' ? [images[i].src] : [],
    );
    if (failed.length) {
      this.sheets()?.imageFailed(...failed);
      return;
    }
    this.document.defaultView?.print();
  }

  private async load(id: string): Promise<void> {
    const gen = ++this.generation;
    this.loading.set(true);
    this.error.set('');
    this.set.set(undefined);
    this.records.set(new Map());
    try {
      const found = await this.repo.get(id);
      if (gen !== this.generation) return;
      if (!found) {
        this.error.set('Набір не знайдено. Можливо, його видалено.');
        return;
      }
      const pictures = await this.repo.pictures(found);
      if (gen !== this.generation) return;
      this.records.set(pictures);
      this.set.set(found);
    } catch {
      if (gen === this.generation) this.error.set('Не вдалося відкрити набір.');
    } finally {
      if (gen === this.generation) this.loading.set(false);
    }
  }
}
