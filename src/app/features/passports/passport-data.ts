import { computed, effect, inject, Injectable, signal } from '@angular/core';
import type { SymbolRecord } from '../../core/models';
import type { Passport } from '../../core/passport';
import { PassportRepository } from '../../core/services/passport-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';

/**
 * Loads one passport with the pictures it shows and keeps an object URL for every cached image
 * while the page that provides this service is alive. Provide it per page component.
 */
@Injectable()
export class PassportData {
  private readonly repo = inject(PassportRepository);
  private readonly library = inject(SymbolLibraryService);
  private generation = 0;

  readonly passport = signal<Passport | undefined>(undefined);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly records = signal(new Map<string, SymbolRecord>());
  readonly images = signal(new Map<string, string>());
  /** Library labels by symbol id: what a picture-only item says. */
  readonly labels = computed(
    () => new Map([...this.records()].map(([id, record]) => [id, record.labelUk])),
  );

  constructor() {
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

  async load(id: string): Promise<void> {
    const generation = ++this.generation;
    this.loading.set(true);
    this.error.set('');
    this.passport.set(undefined);
    this.records.set(new Map());
    try {
      const found = await this.repo.get(id);
      if (generation !== this.generation) return;
      if (!found) {
        this.error.set('Паспорт не знайдено. Можливо, його видалено.');
        return;
      }
      const pictures = await this.repo.pictures(found);
      if (generation !== this.generation) return;
      this.records.set(pictures);
      this.passport.set(found);
    } catch {
      if (generation === this.generation) this.error.set('Не вдалося відкрити паспорт.');
    } finally {
      if (generation === this.generation) this.loading.set(false);
    }
  }

  /** Remembers a record the teacher has just picked, so its image can show at once. */
  remember(record: SymbolRecord): void {
    this.records.update((records) => new Map(records).set(record.id, record));
  }
}
