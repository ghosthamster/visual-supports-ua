import { RowDeleteGuard } from '../../core/removal-focus';
import { NgTemplateOutlet } from '@angular/common';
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
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  KEYRING_FONTS,
  KEYRING_HOLE_CORNERS,
  KEYRING_SIDES,
  KEYRING_SIZES,
  type KeyringCard,
  type KeyringFont,
  type KeyringHoleCorner,
  type KeyringSet,
  type KeyringSides,
  type KeyringSize,
  MAX_KEYRING_CARDS,
  MAX_KEYRING_LABEL_LENGTH,
  MAX_KEYRING_TITLE_LENGTH,
  storableKeyringSet,
  type StoredKeyringTexts,
} from '../../core/keyring';
import type { LabelPosition, LetterCase, SymbolRecord } from '../../core/models';
import { KeyringRepository } from '../../core/services/keyring-repository';
import { newId } from '../../core/services/record-utils';
import { SymbolPicker } from '../symbols/symbol-picker';
import { symbolImageUrls } from './keyring-images';
import {
  KEYRING_SIZE_LABEL,
  keyringGrid,
  keyringLabelTooLong,
  keyringPageCount,
} from './keyring-layout';
import { saveErrorMessage } from '../../core/storage-errors';
import { SaveProblem } from '../saving/save-problem';
import { ShareDialog } from '../share/share-dialog';

const AUTOSAVE_DEBOUNCE_MS = 250;

export const HOLE_CORNER_LABEL: Readonly<Record<KeyringHoleCorner, string>> = {
  tl: 'Вгорі ліворуч',
  tr: 'Вгорі праворуч',
  bl: 'Внизу ліворуч',
  br: 'Внизу праворуч',
  none: 'Без отвору',
};

export const KEYRING_SIDES_LABEL: Readonly<Record<KeyringSides, string>> = {
  single: 'Однобічний друк',
  duplex: 'Двобічний друк',
  fold: 'Скласти навпіл, підпис на звороті',
};

@Component({
  selector: 'app-keyring-editor-page',
  imports: [NgTemplateOutlet, RouterLink, SaveProblem, ShareDialog, SymbolPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './keyring-editor-page.html',
  styleUrl: './keyring-editor-page.scss',
  host: {
    '(window:beforeunload)': 'guardUnload($event)',
    '(window:pagehide)': 'saveTyped()',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
})
export class KeyringEditorPage {
  private readonly repo = inject(KeyringRepository);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly picker = viewChild(SymbolPicker);

  private generation = 0;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private saving?: Promise<void>;

  protected readonly maxTitleLength = MAX_KEYRING_TITLE_LENGTH;
  protected readonly maxLabelLength = MAX_KEYRING_LABEL_LENGTH;
  protected readonly maxCards = MAX_KEYRING_CARDS;
  protected readonly sizes = KEYRING_SIZES.map((value) => ({
    value,
    label: KEYRING_SIZE_LABEL[value],
  }));
  protected readonly holeCorners = KEYRING_HOLE_CORNERS.map((value) => ({
    value,
    label: HOLE_CORNER_LABEL[value],
  }));
  protected readonly sidesOptions = KEYRING_SIDES.map((value) => ({
    value,
    label: KEYRING_SIDES_LABEL[value],
  }));
  protected readonly fonts = KEYRING_FONTS;

  protected readonly set = signal<KeyringSet | undefined>(undefined);
  protected readonly loading = signal(true);
  protected readonly records = signal<ReadonlyMap<string, SymbolRecord>>(new Map());
  protected readonly images = symbolImageUrls(this.records);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly status = signal<'saving' | 'saved' | 'failed'>('saved');
  /** Index of the card whose picture is being replaced; null while adding a new card. */
  private pickingIndex: number | null = null;
  protected readonly announcement = signal('');
  /** The last removed card and its place, for «Повернути». */
  protected readonly removed = signal<{ index: number; card: KeyringCard } | null>(null);

  private readonly stored = signal<StoredKeyringTexts>({ title: '', labels: new Map() });

  /** The first empty field that is held back, while everything else is saved. */
  protected readonly validationMessage = computed(() => {
    const current = this.set();
    if (!current) return '';
    if (!current.title.trim()) return 'Введіть назву набору.';
    const empty = current.cards.findIndex((card) => !card.label.trim());
    return empty >= 0 ? `Введіть підпис для картки ${empty + 1}.` : '';
  });

  protected readonly summary = computed(() => {
    const current = this.set();
    if (!current) return '';
    const grid = keyringGrid(current.size, current.sides);
    const pages = keyringPageCount(current.cards.length, current.size, current.sides);
    const perPage = `${grid.perPage} на аркуші A4`;
    return pages ? `${perPage}, усього друкованих сторінок: ${pages}.` : `${perPage}.`;
  });

  /** Ids of the cards whose label prints too small or with a broken word. */
  protected readonly tooLong = computed<ReadonlySet<string>>(() => {
    const current = this.set();
    const cards = current?.cards.filter((card) => keyringLabelTooLong(card, current)) ?? [];
    return new Set(cards.map(({ id }) => id));
  });
  protected readonly longLabelNote = computed(
    () =>
      'Підпис задовгий для картки цього розміру: скоротіть його' +
      (this.set()?.size === 'L' ? '.' : ' або оберіть більшу картку.'),
  );

  /** What the storage holds instead of the empty title. */
  protected readonly titleNote = computed(() => {
    const title = this.set()?.title;
    return title === undefined || title.trim()
      ? ''
      : `Порожню назву не збережено. Поки що лишається «${this.stored().title}».`;
  });

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = params.get('id');
      if (id) void this.load(id);
    });
    this.destroyRef.onDestroy(() => this.clearDebounce());
  }

  protected onTitleInput(value: string): void {
    this.update({ title: value }, true);
  }

  protected onTitleCommit(input: HTMLInputElement): void {
    const trimmed = input.value.trim();
    if (!trimmed) return;
    input.value = trimmed;
    if (trimmed !== this.set()?.title) this.update({ title: trimmed }, false);
    else this.flushNow();
  }

  protected onSize(value: string): void {
    if ((KEYRING_SIZES as readonly string[]).includes(value)) {
      this.update({ size: value as KeyringSize }, false);
    }
  }

  protected onLabelPosition(value: string): void {
    if (['above', 'below', 'none'].includes(value)) {
      this.update({ labelPosition: value as LabelPosition }, false);
    }
  }

  protected onLetterCase(value: string): void {
    if (['upper', 'lower', 'asTyped'].includes(value)) {
      this.update({ letterCase: value as LetterCase }, false);
    }
  }

  protected onFont(value: string): void {
    if ((KEYRING_FONTS as readonly string[]).includes(value)) {
      this.update({ fontFamily: value as KeyringFont }, false);
    }
  }

  protected onHoleCorner(value: string): void {
    if ((KEYRING_HOLE_CORNERS as readonly string[]).includes(value)) {
      this.update({ holeCorner: value as KeyringHoleCorner }, false);
    }
  }

  protected onSides(value: string): void {
    if ((KEYRING_SIDES as readonly string[]).includes(value)) {
      this.update({ sides: value as KeyringSides }, false);
    }
  }

  protected onRounded(checked: boolean): void {
    this.update({ rounded: checked }, false);
  }

  protected onCardLabel(index: number, value: string): void {
    this.updateCard(index, { label: value }, true);
  }

  protected onCardBlur(index: number, input: HTMLInputElement): void {
    // Trim only once editing of this field is over, never while the user is typing.
    const trimmed = input.value.trim();
    if (trimmed !== input.value) {
      input.value = trimmed;
      this.updateCard(index, { label: trimmed }, false);
    } else if (this.debounceTimer !== null) {
      this.flushNow();
    }
  }

  protected addCard(): void {
    this.pickingIndex = null;
    void this.picker()?.open();
  }

  protected changePicture(index: number): void {
    this.pickingIndex = index;
    void this.picker()?.open();
  }

  protected onPicked(symbol: SymbolRecord): void {
    const current = this.set();
    const index = this.pickingIndex;
    this.pickingIndex = null;
    if (!current) return;
    this.records.update((records) => new Map(records).set(symbol.id, symbol));
    if (index === null) {
      if (current.cards.length >= MAX_KEYRING_CARDS) return;
      const card: KeyringCard = {
        id: newId(),
        symbolId: symbol.id,
        label: symbol.labelUk.trim().slice(0, MAX_KEYRING_LABEL_LENGTH),
      };
      this.update({ cards: [...current.cards, card] }, false);
      this.announcement.set(`Додано картку «${card.label}».`);
      this.focus(`#card-label-${current.cards.length}`);
    } else {
      this.updateCard(index, { symbolId: symbol.id }, false);
    }
  }

  protected clearPicture(index: number): void {
    this.updateCard(index, { symbolId: null }, false);
    this.focus(`#card-picture-${index}`);
  }

  protected move(index: number, delta: -1 | 1): void {
    const current = this.set();
    const target = index + delta;
    if (!current || target < 0 || target >= current.cards.length) return;
    const cards = [...current.cards];
    [cards[index], cards[target]] = [cards[target], cards[index]];
    this.update({ cards }, false);
    this.announcement.set(`Картку «${cards[target].label}» переміщено на місце ${target + 1}.`);
    // At either end the button just used becomes disabled.
    const direction = target === 0 || target === cards.length - 1 ? -delta : delta;
    this.focus(`#move-${direction < 0 ? 'up' : 'down'}-${target}`);
  }

  private readonly rowDeleteGuard = new RowDeleteGuard();

  /** A second delete within 350 ms is ignored: the next card would slide under the pointer. */
  protected remove(index: number, event?: Event): void {
    if (event && !this.rowDeleteGuard.allow(event)) return;
    const current = this.set();
    const card = current?.cards[index];
    if (!current || !card) return;
    this.update({ cards: current.cards.filter((_, i) => i !== index) }, false);
    this.removed.set({ index, card });
    this.announcement.set(`Картку «${card.label}» прибрано. Її можна повернути.`);
    const next = Math.min(index, current.cards.length - 2);
    this.focus(next < 0 ? '#add-card' : `#card-label-${next}`);
  }

  /** Puts the last removed card back. The second click of a double «Видалити» does not count. */
  protected restore(event: Event): void {
    const current = this.set();
    const removed = this.removed();
    if (!current || !removed || current.cards.length >= MAX_KEYRING_CARDS) return;
    if (!this.rowDeleteGuard.allow(event)) return;
    const index = Math.min(removed.index, current.cards.length);
    this.removed.set(null);
    const { cards } = current;
    this.update({ cards: [...cards.slice(0, index), removed.card, ...cards.slice(index)] }, false);
    this.announcement.set(`Картку «${removed.card.label}» повернуто.`);
    this.focus(`#card-label-${index}`);
  }

  /** What happens to a card with an empty label: said beside its field. */
  protected labelNote(card: KeyringCard): string {
    if (card.label.trim()) return '';
    const label = this.stored().labels.get(card.id);
    return label
      ? `Порожній підпис не збережено. Поки що лишається «${label}».`
      : 'Без підпису картку не збережено. Введіть підпис.';
  }

  protected goToEmptyField(): void {
    this.host.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }

  protected retrySave(): void {
    this.flushNow();
  }

  async canLeave(): Promise<boolean> {
    if (this.debounceTimer !== null) this.flushNow();
    await this.saving;
    if (this.status() !== 'saved') return confirm('Зміни не збережено. Вийти без збереження?');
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
    if (this.debounceTimer !== null || this.status() !== 'saved' || this.validationMessage()) {
      event.preventDefault();
    }
  }

  private async load(id: string): Promise<void> {
    const gen = ++this.generation;
    this.clearDebounce();
    this.saving = undefined;
    this.status.set('saved');
    this.loading.set(true);
    this.error.set('');
    this.notice.set('');
    this.set.set(undefined);
    this.stored.set({ title: '', labels: new Map() });
    this.removed.set(null);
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
      this.rememberTexts(found);
      this.set.set(found);
    } catch {
      if (gen === this.generation) this.error.set('Не вдалося відкрити набір.');
    } finally {
      if (gen === this.generation) this.loading.set(false);
    }
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }

  private updateCard(index: number, patch: Partial<KeyringCard>, debounced: boolean): void {
    const current = this.set();
    if (!current || index < 0 || index >= current.cards.length) return;
    const cards = current.cards.map((card, i) => (i === index ? { ...card, ...patch } : card));
    this.update({ cards }, debounced);
  }

  private update(change: Partial<KeyringSet>, debounced: boolean): void {
    const current = this.set();
    if (!current) return;
    const longBefore = this.tooLong();
    this.set.set({ ...current, ...change });
    this.announceLongLabels(longBefore);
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

  /** The note beside a card is not read out when it appears: a new size can change many at once. */
  private announceLongLabels(before: ReadonlySet<string>): void {
    const numbers = (this.set()?.cards ?? []).flatMap(({ id }, i) =>
      this.tooLong().has(id) && !before.has(id) ? [i + 1] : [],
    );
    if (!numbers.length) return;
    this.announcement.set(
      (numbers.length > 1 ? 'Картки ' : 'Картка ') +
        `${numbers.join(', ')}: задовгий підпис для цього розміру.`,
    );
  }

  private flushNow(): void {
    this.clearDebounce();
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (!this.set()) return;
    this.saving ??= this.flush();
  }

  // Coalesce edits made while a write is in flight, carrying forward only the new revision.
  private async flush(): Promise<void> {
    const gen = this.generation;
    this.status.set('saving');
    this.error.set('');
    try {
      while (true) {
        const snapshot = this.set();
        if (!snapshot || gen !== this.generation) return;
        const sent = storableKeyringSet(snapshot, this.stored());
        const saved = await this.repo.save(sent);
        if (gen !== this.generation) return;
        this.rememberTexts(saved);
        const settled = this.set() === snapshot;
        // Keep the user's draft untouched (it may be mid-edit); adopt only the new revision,
        // plus pictures the repository found missing.
        const dropped = new Set(
          sent.cards.flatMap((card, i) =>
            card.symbolId && !saved.cards[i]?.symbolId ? [card.symbolId] : [],
          ),
        );
        this.set.update((latest) => {
          if (!latest || latest.id !== saved.id) return latest;
          const cards = dropped.size
            ? latest.cards.map((card) =>
                card.symbolId && dropped.has(card.symbolId) ? { ...card, symbolId: null } : card,
              )
            : latest.cards;
          return { ...latest, cards, updatedAt: saved.updatedAt };
        });
        if (dropped.size) {
          this.notice.set(
            'Піктограму не знайдено (її могли видалити), тому картка лишилася лише з підписом. Оберіть іншу.',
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
      this.error.set(saveErrorMessage(error, 'Не вдалося зберегти набір.'));
    } finally {
      if (gen === this.generation) this.saving = undefined;
    }
  }

  private rememberTexts(saved: KeyringSet): void {
    this.stored.update(({ labels }) => ({
      title: saved.title,
      labels: new Map([...labels, ...saved.cards.map((card) => [card.id, card.label] as const)]),
    }));
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }
}
