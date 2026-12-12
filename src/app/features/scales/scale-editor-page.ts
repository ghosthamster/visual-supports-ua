import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { SymbolRecord } from '../../core/models';
import {
  MAX_SCALE_DESCRIPTION_LENGTH,
  MAX_SCALE_LABEL_LENGTH,
  MAX_SCALE_STRATEGY_LENGTH,
  MAX_SCALE_TITLE_LENGTH,
  resizeScaleLevels,
  SCALE_COLOR_PALETTE,
  type Scale,
  type ScaleLevel,
  type ScaleLevelCount,
  type ScaleOrientation,
  validScale,
} from '../../core/scale';
import { ScaleRepository } from '../../core/services/scale-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { pickReadableTextColor } from '../boards/color-contrast';
import { SymbolPicker } from '../symbols/symbol-picker';

const AUTOSAVE_DEBOUNCE_MS = 250;

@Component({
  selector: 'app-scale-editor-page',
  imports: [RouterLink, SymbolPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './scale-editor-page.html',
  styleUrl: './scale-editor-page.scss',
  host: { '(window:beforeunload)': 'guardUnload($event)' },
})
export class ScaleEditorPage {
  private readonly repo = inject(ScaleRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly picker = viewChild(SymbolPicker);

  private generation = 0;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private saving?: Promise<void>;

  protected readonly maxTitleLength = MAX_SCALE_TITLE_LENGTH;
  protected readonly maxLabelLength = MAX_SCALE_LABEL_LENGTH;
  protected readonly maxDescriptionLength = MAX_SCALE_DESCRIPTION_LENGTH;
  protected readonly maxStrategyLength = MAX_SCALE_STRATEGY_LENGTH;
  protected readonly palette = SCALE_COLOR_PALETTE;

  protected readonly scale = signal<Scale | undefined>(undefined);
  protected readonly loading = signal(true);
  protected readonly records = signal(new Map<string, SymbolRecord>());
  protected readonly images = signal(new Map<string, string>());
  protected readonly error = signal('');
  protected readonly status = signal<'saving' | 'saved' | 'failed'>('saved');
  protected readonly pickingIndex = signal<number | null>(null);

  protected readonly validationMessage = computed(() => {
    const current = this.scale();
    if (!current) return '';
    if (!current.title.trim()) return 'Введіть назву шкали, щоб зберегти зміни.';
    const emptyLevel = current.levels.find((level) => !level.label.trim());
    if (emptyLevel) {
      return `Введіть підпис для рівня ${emptyLevel.number}, щоб зберегти зміни.`;
    }
    return '';
  });

  constructor() {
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

    this.destroyRef.onDestroy(() => {
      this.clearDebounce();
    });
  }

  protected badgeTextColor(hex: string): string {
    return pickReadableTextColor(hex) ?? '#ffffff';
  }

  protected onTitleInput(value: string): void {
    this.update({ title: value }, true);
  }

  protected onTitleCommit(input: HTMLInputElement): void {
    const current = this.scale();
    if (!current) return;
    const trimmed = input.value.trim();
    if (trimmed) {
      input.value = trimmed;
      if (trimmed !== current.title) this.update({ title: trimmed }, false);
      else this.flushNow();
    }
  }

  protected onLevelCountChange(raw: string): void {
    const current = this.scale();
    const nextCount = Number(raw) as ScaleLevelCount;
    if (!current || (nextCount !== 3 && nextCount !== 5) || nextCount === current.levelCount) {
      return;
    }
    this.update(
      {
        levelCount: nextCount,
        levels: resizeScaleLevels(current.levels, nextCount),
      },
      false,
    );
  }

  protected onOrientationChange(value: string): void {
    const current = this.scale();
    if (!current || (value !== 'vertical' && value !== 'horizontal')) return;
    if (value === current.orientation) return;
    this.update({ orientation: value as ScaleOrientation }, false);
  }

  protected onSoundToggle(checked: boolean): void {
    this.update({ sound: checked }, false);
  }

  protected onLevelText(
    index: number,
    field: 'label' | 'description' | 'strategy',
    value: string,
  ): void {
    this.updateLevel(index, { [field]: value }, true);
  }

  protected onLevelBlur(): void {
    if (this.debounceTimer !== null) {
      this.flushNow();
    }
  }

  protected onLevelColor(index: number, color: string): void {
    this.updateLevel(index, { color }, false);
  }

  protected openSymbolPicker(index: number): void {
    this.pickingIndex.set(index);
    void this.picker()?.open();
  }

  protected onSymbolPicked(symbol: SymbolRecord): void {
    const index = this.pickingIndex();
    this.pickingIndex.set(null);
    if (index === null) return;
    this.records.update((records) => new Map(records).set(symbol.id, symbol));
    this.updateLevel(index, { symbolId: symbol.id }, false);
  }

  protected clearLevelSymbol(index: number): void {
    this.updateLevel(index, { symbolId: null }, false);
  }

  protected retrySave(): void {
    this.flushNow();
  }

  async canLeave(): Promise<boolean> {
    if (this.debounceTimer !== null) {
      this.flushNow();
    }
    await this.saving;
    return (
      this.status() === 'saved' ||
      confirm('Зміни не збережено. Вийти без збереження?')
    );
  }

  protected guardUnload(event: BeforeUnloadEvent): void {
    if (this.debounceTimer !== null || this.status() !== 'saved') {
      event.preventDefault();
    }
  }

  private async load(id: string): Promise<void> {
    const gen = ++this.generation;
    this.clearDebounce();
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
      this.status.set('saved');
    } catch {
      if (gen === this.generation) {
        this.error.set('Не вдалося відкрити шкалу.');
      }
    } finally {
      if (gen === this.generation) {
        this.loading.set(false);
      }
    }
  }

  private updateLevel(index: number, patch: Partial<ScaleLevel>, debounced: boolean): void {
    const current = this.scale();
    if (!current || index < 0 || index >= current.levels.length) return;
    const levels = current.levels.map((level, i) =>
      i === index ? { ...level, ...patch } : level,
    );
    this.update({ levels }, debounced);
  }

  private update(change: Partial<Scale>, debounced: boolean): void {
    const current = this.scale();
    if (!current) return;
    this.scale.set({ ...current, ...change });
    this.status.set('saving');
    this.error.set('');

    if (debounced) {
      this.clearDebounce();
      this.debounceTimer = setTimeout(() => {
        this.debounceTimer = null;
        this.scheduleFlush();
      }, AUTOSAVE_DEBOUNCE_MS);
    } else {
      this.flushNow();
    }
  }

  private flushNow(): void {
    this.clearDebounce();
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    const current = this.scale();
    if (!current) return;
    if (!validScale(current)) {
      this.status.set('failed');
      return;
    }
    this.saving ??= this.flush();
  }

  // Coalesce edits made while a write is in flight, carrying forward only the new revision.
  private async flush(): Promise<void> {
    const gen = this.generation;
    this.status.set('saving');
    this.error.set('');
    try {
      while (true) {
        const snapshot = this.scale();
        if (!snapshot || gen !== this.generation) return;
        if (!validScale(snapshot)) {
          this.status.set('failed');
          return;
        }
        const saved = await this.repo.save(snapshot);
        if (gen !== this.generation) return;
        if (this.scale() === snapshot) {
          this.scale.set(saved);
          this.status.set('saved');
          return;
        }
        this.scale.update((latest) =>
          latest && latest.id === saved.id ? { ...latest, updatedAt: saved.updatedAt } : latest,
        );
      }
    } catch (error) {
      if (gen !== this.generation) return;
      this.status.set('failed');
      this.error.set(
        error instanceof Error && error.name === 'Error'
          ? error.message
          : 'Не вдалося зберегти шкалу.',
      );
    } finally {
      if (gen === this.generation) {
        this.saving = undefined;
      }
    }
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }
}
