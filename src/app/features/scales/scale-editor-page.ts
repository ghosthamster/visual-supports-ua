import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { focusOwnCopy } from '../../core/own-copy-focus';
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
  storableScale,
  type StoredScaleTexts,
} from '../../core/scale';
import { recordingIdsOf } from '../../core/recording';
import { RecordingRepository } from '../../core/services/recording-repository';
import { ScaleRepository } from '../../core/services/scale-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { pickReadableTextColor } from '../boards/color-contrast';
import { FRAGMENT_QUESTION, VoiceRecorder } from '../recording/voice-recorder';
import { SymbolPicker } from '../symbols/symbol-picker';
import { saveErrorMessage } from '../../core/storage-errors';
import { SaveProblem } from '../saving/save-problem';
import { ShareDialog } from '../share/share-dialog';

const AUTOSAVE_DEBOUNCE_MS = 250;

@Component({
  selector: 'app-scale-editor-page',
  imports: [RouterLink, SaveProblem, ShareDialog, SymbolPicker, VoiceRecorder],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './scale-editor-page.html',
  styleUrl: './scale-editor-page.scss',
  host: {
    '(window:beforeunload)': 'guardUnload($event)',
    '(window:pagehide)': 'saveTyped()',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
})
export class ScaleEditorPage {
  private readonly repo = inject(ScaleRepository);
  private readonly recordings = inject(RecordingRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly picker = viewChild(SymbolPicker);
  private readonly recorders = viewChildren(VoiceRecorder);
  protected readonly pendingStores = computed(() =>
    this.recorders().flatMap((recorder) => recorder.pendingStore() ?? []),
  );
  /** An interrupted recording waits for the teacher's choice: it is not stored anywhere yet. */
  protected readonly hasFragment = computed(() =>
    this.recorders().some((recorder) => !!recorder.fragment()),
  );

  private generation = 0;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private saving?: Promise<void>;
  /** Levels cut off by reducing the level count; restored if the count is raised again. */
  private readonly spareLevels = signal<readonly ScaleLevel[]>([]);
  /** Every recording made while this scale is open; unsaved ones are deleted when it closes. */
  private readonly made = new Set<string>();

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
  protected readonly notice = signal('');
  protected readonly hiddenLevelNumbers = computed(() => {
    const current = this.scale();
    const spare = this.spareLevels();
    if (!current || !spare.length) return '';
    const first = current.levels.length + 1;
    const last = current.levels.length + spare.length;
    return first === last ? `${first}` : `${first}–${last}`;
  });

  private readonly stored = signal<StoredScaleTexts>({ title: '', labels: new Map() });

  /** The first empty field that is held back, while everything else is saved. */
  protected readonly validationMessage = computed(() => {
    const current = this.scale();
    if (!current) return '';
    if (!current.title.trim()) return 'Введіть назву шкали.';
    const emptyLevel = current.levels.find((level) => !level.label.trim());
    if (emptyLevel) {
      return `Введіть підпис для рівня ${emptyLevel.number}.`;
    }
    return '';
  });

  /** What the storage holds instead of the empty title. */
  protected readonly titleNote = computed(() => {
    const title = this.scale()?.title;
    return title === undefined || title.trim()
      ? ''
      : `Порожню назву не збережено. Поки що лишається «${this.stored().title}».`;
  });

  constructor() {
    focusOwnCopy('h1');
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
      this.releaseRecordings();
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
    // Keep levels that are cut off so raising the count again restores their content.
    const spare =
      nextCount < current.levelCount
        ? [...current.levels.slice(nextCount), ...this.spareLevels()]
        : this.spareLevels().slice(nextCount - current.levelCount);
    const levels = resizeScaleLevels(current.levels, nextCount, this.spareLevels());
    this.setSpareLevels(spare, levels);
    this.update({ levelCount: nextCount, levels }, false);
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

  protected onLevelBlur(
    index: number,
    field: 'label' | 'description' | 'strategy',
    input: HTMLInputElement,
  ): void {
    // Trim only once editing of this field is over, never while the user is typing.
    const trimmed = input.value.trim();
    if (trimmed !== input.value) {
      input.value = trimmed;
      this.updateLevel(index, { [field]: trimmed }, false);
    } else if (this.debounceTimer !== null) {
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

  /** What the storage holds instead of a level's empty label: said beside its field. */
  protected labelNote(level: ScaleLevel): string {
    const label = this.stored().labels.get(level.number) ?? `Рівень ${level.number}`;
    return level.label.trim() ? '' : `Порожній підпис не збережено. Поки що лишається «${label}».`;
  }

  protected goToEmptyField(): void {
    this.host.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }

  protected retrySave(): void {
    this.flushNow();
  }

  async canLeave(): Promise<boolean> {
    // Another level's clip can finish recording while we wait, so drain until none are pending.
    while (this.pendingStores().length) await Promise.all(this.pendingStores());
    if (this.debounceTimer !== null) {
      this.flushNow();
    }
    await this.saving;
    if (this.status() !== 'saved') return confirm('Зміни не збережено. Вийти без збереження?');
    if (this.hasFragment() && !confirm(FRAGMENT_QUESTION)) return false;
    const held = this.validationMessage();
    return !held || confirm(`Збережено не все. ${held} Вийти без цього?`);
  }

  protected onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') this.saveTyped();
  }

  /** A phone may drop a hidden page without a word: do not leave the last typing to the timer. */
  protected saveTyped(): void {
    if (this.debounceTimer !== null) this.flushNow();
  }

  protected guardUnload(event: BeforeUnloadEvent): void {
    if (
      this.pendingStores().length ||
      this.hasFragment() ||
      this.debounceTimer !== null ||
      this.status() !== 'saved' ||
      this.validationMessage()
    ) {
      event.preventDefault();
    }
  }

  /**
   * The levels cut off by a lower count live only in this editor, with their clips: no saved scale
   * uses those any more. The start-up sweep of this tab is told to leave them alone, and those of
   * the `shown` levels too: a level brought back is not saved yet.
   */
  private setSpareLevels(spare: readonly ScaleLevel[], shown: readonly ScaleLevel[] = []): void {
    this.spareLevels.set(spare);
    this.recordings.protectClips(this, recordingIdsOf([...spare, ...shown]));
  }

  /**
   * Leaving the scale (or opening another): recordings made here that no saved scale uses, and
   * those of levels that were cut off for good, are deleted. A recording that a save is still
   * writing is waited for first.
   */
  private releaseRecordings(): void {
    const spare = recordingIdsOf(this.spareLevels());
    this.recordings.protectClips(this, []);
    const made = [...this.made];
    this.made.clear();
    void (this.saving ?? Promise.resolve()).then(() =>
      this.recordings.deleteUnreferenced([...made, ...spare]),
    );
  }

  private async load(id: string): Promise<void> {
    const gen = ++this.generation;
    this.clearDebounce();
    this.releaseRecordings();
    this.loading.set(true);
    this.error.set('');
    this.scale.set(undefined);
    this.stored.set({ title: '', labels: new Map() });
    this.records.set(new Map());
    this.setSpareLevels([]);
    this.notice.set('');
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
      this.rememberTexts(found);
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

  // A replaced or removed recording is deleted by the scale save itself, in the same transaction,
  // so a failed save never loses it.
  protected onRecorded(index: number, id: string): void {
    this.made.add(id);
    this.updateLevel(index, { recordingId: id }, false);
  }

  protected onRecordingRemoved(index: number): void {
    this.updateLevel(index, { recordingId: undefined }, false);
  }

  private updateLevel(index: number, patch: Partial<ScaleLevel>, debounced: boolean): void {
    const current = this.scale();
    if (!current || index < 0 || index >= current.levels.length) return;
    const levels = current.levels.map((level, i) => (i === index ? { ...level, ...patch } : level));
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
    if (!this.scale()) return;
    this.saving ??= this.flush();
  }

  // Coalesce edits made while a write is in flight, carrying forward only the new revision.
  private async flush(): Promise<void> {
    const gen = this.generation;
    this.status.set('saving');
    this.error.set('');
    try {
      while (true) {
        if (this.pendingStores().length) await Promise.all(this.pendingStores());
        const snapshot = this.scale();
        if (!snapshot || gen !== this.generation) return;
        const sent = storableScale(snapshot, this.stored());
        const saved = await this.repo.save(sent, {
          keepRecordings: recordingIdsOf(this.spareLevels()),
        });
        if (gen !== this.generation) return;
        this.rememberTexts(saved);
        const settled = this.scale() === snapshot;
        // Keep the user's draft untouched (it may be mid-edit); adopt only the new revision,
        // plus missing pictures and recordings dropped by the repository.
        const dropped = new Set(
          sent.levels.flatMap((level, i) =>
            level.symbolId && !saved.levels[i]?.symbolId ? [level.symbolId] : [],
          ),
        );
        const droppedClips = new Set(
          sent.levels.flatMap((level, i) =>
            level.recordingId && !saved.levels[i]?.recordingId ? [level.recordingId] : [],
          ),
        );
        this.scale.update((latest) => {
          if (!latest || latest.id !== saved.id) return latest;
          const levels = latest.levels.map((level) => {
            if (level.symbolId && dropped.has(level.symbolId)) level = { ...level, symbolId: null };
            if (level.recordingId && droppedClips.has(level.recordingId)) {
              level = { ...level, recordingId: undefined };
            }
            return level;
          });
          return { ...latest, levels, updatedAt: saved.updatedAt };
        });
        if (dropped.size) {
          this.notice.set(
            'Піктограму не знайдено (її могли видалити), тому її прибрано зі шкали. Оберіть іншу.',
          );
        }
        if (droppedClips.size) {
          this.notice.set(
            'Запис голосу не знайдено на цьому пристрої. За потреби запишіть голос знову.',
          );
        }
        if (settled) {
          this.status.set('saved');
          return;
        }
      }
    } catch (error) {
      if (gen !== this.generation) return;
      this.status.set('failed');
      this.error.set(saveErrorMessage(error, 'Не вдалося зберегти шкалу.'));
    } finally {
      if (gen === this.generation) {
        this.saving = undefined;
      }
    }
  }

  private rememberTexts(saved: Scale): void {
    this.stored.update(({ labels }) => ({
      title: saved.title,
      labels: new Map([
        ...labels,
        ...saved.levels.map((level) => [level.number, level.label] as const),
      ]),
    }));
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }
}
