import { RowDeleteGuard } from '../../core/removal-focus';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { SymbolRecord } from '../../core/models';
import {
  MAX_PASSPORT_AGE_LENGTH,
  MAX_PASSPORT_ITEMS_PER_SECTION,
  MAX_PASSPORT_NAME_LENGTH,
  PASSPORT_IDENTITY_COLOR,
  PASSPORT_IDENTITY_TITLE,
  PASSPORT_SECTIONS,
  passportSymbolIds,
  validPassport,
  type Passport,
  type PassportItem,
  type PassportSectionId,
  type PassportSectionMeta,
} from '../../core/passport';
import { PassportConflictError, PassportRepository } from '../../core/services/passport-repository';
import { pickReadableTextColor } from '../boards/color-contrast';
import { SymbolPicker } from '../symbols/symbol-picker';
import { PassportData } from './passport-data';
import { saveErrorMessage } from '../../core/storage-errors';

const AUTOSAVE_DEBOUNCE_MS = 250;

type PickTarget = { kind: 'photo' } | { kind: 'item'; section: PassportSectionId; index: number };

/** The draft without the pictures that no longer exist in the library. */
function withoutSymbols(passport: Passport, gone: ReadonlySet<string>): Passport {
  const sections = { ...passport.sections };
  for (const { id } of PASSPORT_SECTIONS) {
    sections[id] = passport.sections[id].map((item) =>
      item.symbolId && gone.has(item.symbolId) ? { ...item, symbolId: null } : item,
    );
  }
  return {
    ...passport,
    photoId: passport.photoId && gone.has(passport.photoId) ? null : passport.photoId,
    sections,
  };
}

@Component({
  selector: 'app-passport-editor-page',
  imports: [RouterLink, SymbolPicker],
  providers: [PassportData],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './passport-editor-page.html',
  styleUrl: './passport-editor-page.scss',
  host: {
    '(window:beforeunload)': 'guardUnload($event)',
    '(window:pagehide)': 'saveTyped()',
    '(document:visibilitychange)': 'onVisibilityChange()',
    '[inert]': 'leaving()',
  },
})
export class PassportEditorPage {
  private readonly repo = inject(PassportRepository);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly picker = viewChild(SymbolPicker);
  protected readonly data = inject(PassportData);

  // Keep edits from landing after the guard has flushed but before a lazy route loads.
  // A cancelled navigation releases the editor automatically.
  private readonly leavingId = signal<number | undefined>(undefined);
  protected readonly leaving = computed(
    () =>
      this.leavingId() !== undefined && this.leavingId() === this.router.currentNavigation()?.id,
  );
  private generation = 0;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private saving?: Promise<void>;
  private pickTarget: PickTarget | null = null;

  protected readonly sections = PASSPORT_SECTIONS;
  protected readonly identityTitle = PASSPORT_IDENTITY_TITLE;
  protected readonly identityColor = PASSPORT_IDENTITY_COLOR;
  protected readonly maxNameLength = MAX_PASSPORT_NAME_LENGTH;
  protected readonly maxAgeLength = MAX_PASSPORT_AGE_LENGTH;
  protected readonly maxItems = MAX_PASSPORT_ITEMS_PER_SECTION;

  protected readonly status = signal<'saving' | 'saved' | 'failed' | 'conflict'>('saved');
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly announcement = signal('');
  /** The last removed item and its place, for «Повернути». */
  protected readonly removed = signal<{
    section: PassportSectionId;
    index: number;
    item: PassportItem;
  } | null>(null);
  protected readonly heading = computed(() => {
    const name = this.data.passport()?.name.trim();
    return name ? `Паспорт: ${name}` : 'Паспорт дитини';
  });

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = params.get('id');
      if (id) void this.load(id);
    });
    this.destroyRef.onDestroy(() => this.clearDebounce());
  }

  protected textColor(hex: string): string {
    return pickReadableTextColor(hex) ?? '#ffffff';
  }

  // --- identity ---------------------------------------------------------------------------

  protected onName(value: string): void {
    this.update((passport) => ({ ...passport, name: value }), true);
  }

  protected onAge(value: string): void {
    this.update((passport) => ({ ...passport, age: value }), true);
  }

  protected openPhotoPicker(): void {
    this.pickTarget = { kind: 'photo' };
    void this.picker()?.open('photos');
  }

  protected clearPhoto(): void {
    this.update((passport) => ({ ...passport, photoId: null }), false);
    this.announcement.set('Фото прибрано.');
    this.focus('#photo-button');
  }

  // --- items ------------------------------------------------------------------------------

  protected addItem(meta: PassportSectionMeta): void {
    const passport = this.data.passport();
    if (!passport || passport.sections[meta.id].length >= MAX_PASSPORT_ITEMS_PER_SECTION) return;
    const index = passport.sections[meta.id].length;
    this.changeItems(meta.id, (items) => [...items, { text: '', symbolId: null }], true);
    this.announcement.set(`Додано пункт ${index + 1} до розділу «${meta.title}».`);
    this.focus(`#item-${meta.id}-${index}`);
  }

  protected onItemText(section: PassportSectionId, index: number, text: string): void {
    this.changeItems(
      section,
      (items) => items.map((item, i) => (i === index ? { ...item, text } : item)),
      true,
    );
  }

  private readonly rowDeleteGuard = new RowDeleteGuard();

  /** A second delete within 350 ms is ignored: the next item would slide under the pointer. */
  protected removeItem(meta: PassportSectionMeta, index: number, event?: Event): void {
    if (event && !this.rowDeleteGuard.allow(event)) return;
    const item = this.data.passport()?.sections[meta.id][index];
    if (!item) return;
    this.changeItems(meta.id, (items) => items.filter((_, i) => i !== index), false);
    // An empty item is nothing to bring back; it must not take the place of a filled one either.
    const filled = !!item.text.trim() || !!item.symbolId;
    if (filled) this.removed.set({ section: meta.id, index, item });
    else {
      this.removed.update((last) =>
        last?.section === meta.id && index < last.index ? { ...last, index: last.index - 1 } : last,
      );
    }
    this.announcement.set(
      `Пункт ${index + 1} розділу «${meta.title}» видалено.${filled ? ' Його можна повернути.' : ''}`,
    );
    this.focus(`#add-${meta.id}`);
  }

  /** Puts the last removed item back. The second click of a double «Видалити» does not count. */
  protected restoreItem(meta: PassportSectionMeta, event: Event): void {
    const removed = this.removed();
    const items = this.data.passport()?.sections[meta.id];
    if (!items || removed?.section !== meta.id) return;
    if (items.length >= MAX_PASSPORT_ITEMS_PER_SECTION || !this.rowDeleteGuard.allow(event)) return;
    const index = Math.min(removed.index, items.length);
    this.removed.set(null);
    this.changeItems(
      meta.id,
      (all) => [...all.slice(0, index), removed.item, ...all.slice(index)],
      false,
    );
    this.announcement.set(`Пункт ${index + 1} розділу «${meta.title}» повернуто.`);
    this.focus(`#item-${meta.id}-${index}`);
  }

  protected moveItem(meta: PassportSectionMeta, index: number, delta: -1 | 1): void {
    const target = index + delta;
    const passport = this.data.passport();
    if (!passport || target < 0 || target >= passport.sections[meta.id].length) return;
    this.changeItems(
      meta.id,
      (items) => {
        const next = [...items];
        [next[index], next[target]] = [next[target], next[index]];
        return next;
      },
      false,
    );
    this.announcement.set(`Пункт переміщено на позицію ${target + 1}.`);
    // At the boundary the original direction is disabled. Focus the reverse action instead.
    const atEdge = target === 0 || target === passport.sections[meta.id].length - 1;
    const direction = atEdge ? -delta : delta;
    this.focus(`#move-${direction < 0 ? 'up' : 'down'}-${meta.id}-${target}`);
  }

  protected openItemPicker(section: PassportSectionId, index: number): void {
    this.pickTarget = { kind: 'item', section, index };
    void this.picker()?.open();
  }

  protected clearItemSymbol(section: PassportSectionId, index: number): void {
    this.changeItems(
      section,
      (items) => items.map((item, i) => (i === index ? { ...item, symbolId: null } : item)),
      false,
    );
    this.announcement.set('Картинку прибрано.');
    this.focus(`#picture-${section}-${index}`);
  }

  protected onPicked(record: SymbolRecord): void {
    const target = this.pickTarget;
    this.pickTarget = null;
    if (!target) return;
    this.data.remember(record);
    if (target.kind === 'photo') {
      this.update((passport) => ({ ...passport, photoId: record.id }), false);
      this.announcement.set(`Фото «${record.labelUk}» додано.`);
    } else {
      this.changeItems(
        target.section,
        (items) =>
          items.map((item, i) => (i === target.index ? { ...item, symbolId: record.id } : item)),
        false,
      );
      this.announcement.set(`Картинку «${record.labelUk}» додано.`);
    }
  }

  // --- saving -----------------------------------------------------------------------------

  protected retry(): void {
    this.flushNow();
  }

  protected reload(): void {
    const id = this.data.passport()?.id ?? this.route.snapshot.paramMap.get('id');
    if (id) void this.load(id);
  }

  private async savePending(): Promise<void> {
    if (this.debounceTimer !== null) this.flushNow();
    await this.saving;
  }

  async canLeave(): Promise<boolean> {
    this.leavingId.set(this.router.currentNavigation()?.id);
    await this.savePending();
    const status = this.status();
    return (
      status === 'saved' ||
      !this.data.passport() ||
      confirm('Зміни не збережено. Вийти без збереження?')
    );
  }

  protected onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') this.saveTyped();
  }

  /** A phone may drop a hidden page without a word: do not leave the last typing to the timer. */
  protected saveTyped(): void {
    if (this.debounceTimer !== null) this.flushNow();
  }

  protected guardUnload(event: BeforeUnloadEvent): void {
    if (this.debounceTimer !== null || this.status() !== 'saved') {
      event.preventDefault();
    }
  }

  protected async duplicate(): Promise<void> {
    const passport = this.data.passport();
    if (!passport) return;
    await this.savePending();
    if (this.status() !== 'saved' || this.destroyRef.destroyed) return;
    try {
      const copy = await this.repo.duplicate(passport.id);
      if (!this.destroyRef.destroyed && this.data.passport()?.id === passport.id) {
        await this.router.navigate(['/passports', copy.id]);
      }
    } catch {
      this.error.set('Не вдалося створити копію паспорта.');
    }
  }

  private changeItems(
    section: PassportSectionId,
    change: (items: PassportItem[]) => PassportItem[],
    debounced: boolean,
  ): void {
    this.update(
      (passport) => ({
        ...passport,
        sections: { ...passport.sections, [section]: change(passport.sections[section]) },
      }),
      debounced,
    );
  }

  private update(change: (passport: Passport) => Passport, debounced: boolean): void {
    const current = this.data.passport();
    if (!current) return;
    this.data.passport.set(change(current));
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
    const current = this.data.passport();
    if (!current) return;
    if (!validPassport(current)) {
      this.status.set('failed');
      return;
    }
    this.saving ??= this.flush();
  }

  /** Coalesces edits made while a write is in flight: only the new revision is carried over. */
  private async flush(): Promise<void> {
    const generation = this.generation;
    this.status.set('saving');
    try {
      for (;;) {
        const snapshot = this.data.passport();
        if (!snapshot || generation !== this.generation) return;
        if (!validPassport(snapshot)) {
          this.status.set('failed');
          return;
        }
        // This iteration consumes edits made during the previous write.
        this.clearDebounce();
        const saved = await this.repo.save(snapshot);
        if (generation !== this.generation) return;
        const settled = this.data.passport() === snapshot;
        const kept = new Set(passportSymbolIds(saved));
        const gone = new Set(passportSymbolIds(snapshot).filter((id) => !kept.has(id)));
        // Keep the draft (it may be mid-edit): adopt only the new revision.
        this.data.passport.update((latest) =>
          latest && latest.id === saved.id
            ? { ...withoutSymbols(latest, gone), updatedAt: saved.updatedAt }
            : latest,
        );
        if (gone.size) {
          this.notice.set(
            'Картинку не знайдено (її могли видалити), тому її прибрано з паспорта. Оберіть іншу.',
          );
        }
        if (settled) {
          this.status.set('saved');
          return;
        }
      }
    } catch (error) {
      if (generation !== this.generation) return;
      if (error instanceof PassportConflictError) {
        this.status.set('conflict');
      } else {
        this.status.set('failed');
        this.error.set(saveErrorMessage(error, 'Не вдалося зберегти паспорт. Спробуйте ще раз.'));
      }
    } finally {
      if (generation === this.generation) this.saving = undefined;
    }
  }

  private async load(id: string): Promise<void> {
    const generation = ++this.generation;
    this.clearDebounce();
    this.saving = undefined;
    this.error.set('');
    this.notice.set('');
    this.removed.set(null);
    await this.data.load(id);
    if (generation === this.generation) this.status.set('saved');
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
