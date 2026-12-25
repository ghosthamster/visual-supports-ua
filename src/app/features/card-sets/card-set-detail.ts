import { ChangeDetectionStrategy, Component, computed, DOCUMENT, effect, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import { ARASAAC_ATTRIBUTION, LabelPosition, LetterCase } from '../../core/models';
import { VocabularyEntry } from '../../data/vocabulary-uk';
import { swallowClicksBriefly } from '../../core/removal-focus';
import { PrintHint } from '../boards/print-hint/print-hint';
import { isChangedSet, loadCardSet, saveCardSet } from './card-set-changes';
import { CardSetWordSearch } from './card-set-word-search';
import { CardSetsPrintPages } from './card-sets-print-pages';
import {
  CARD_FONT_OPTIONS,
  CardFont,
  CardSetItem,
  CardSize,
  createCardItemFromEntry,
  findCardSetPreset,
  FITZGERALD_KEY,
  formatCardCountUk,
  formatCardLabel,
  formatSheetCountUk,
  getFitzgeraldSpecForGroup,
  loadCardSetsPrintSettings,
  resolveCardFontStack,
  resolvePresetCards,
  saveCardSetsPrintSettings,
} from './card-sets.data';
import { CARD_SIZE_LIST, CARD_SIZE_SPECS, paginateCards } from './card-sets.print';

@Component({
  selector: 'app-card-set-detail',
  imports: [CardSetsPrintPages, CardSetWordSearch, HideBrokenPicture, PrintHint, RouterLink],
  templateUrl: './card-set-detail.html',
  styleUrl: './card-set-detail.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CardSetDetail {
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);

  private readonly routeSetId = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('id'))),
    { initialValue: this.route.snapshot.paramMap.get('id') },
  );

  protected readonly preset = computed(() => findCardSetPreset(this.routeSetId()));

  protected readonly cards = signal<CardSetItem[]>([]);

  // Print settings and the changed cards of each set are remembered between visits.
  private readonly storage = this.resolveStorage();
  private readonly savedSettings = loadCardSetsPrintSettings(this.storage);

  protected readonly size = signal<CardSize>(this.savedSettings.size);
  protected readonly labelPosition = signal<LabelPosition>(this.savedSettings.labelPosition);
  protected readonly letterCase = signal<LetterCase>(this.savedSettings.letterCase);
  protected readonly font = signal<CardFont>(this.savedSettings.font);
  protected readonly coloredBorder = signal<boolean>(this.savedSettings.coloredBorder);
  protected readonly keyring = signal<boolean>(this.savedSettings.keyring);

  protected readonly changed = computed(() => isChangedSet(this.cards()));
  /** The teacher's cards from before «Повернути початковий набір», until the next change. */
  protected readonly replaced = signal<CardSetItem[] | null>(null);

  protected readonly statusMessage = signal<string>('');
  /** Why the last change will not be there on the next visit. */
  protected readonly saveError = signal('');

  protected readonly sizes = CARD_SIZE_LIST;
  protected readonly fonts = CARD_FONT_OPTIONS;
  protected readonly fitzgeraldKey = FITZGERALD_KEY;
  protected readonly attribution = ARASAAC_ATTRIBUTION;

  protected readonly labelPositions: readonly { value: LabelPosition; labelUk: string }[] = [
    { value: 'above', labelUk: 'Над символом' },
    { value: 'below', labelUk: 'Під символом' },
    { value: 'none', labelUk: 'Без підпису' },
  ];

  protected readonly letterCases: readonly { value: LetterCase; labelUk: string }[] = [
    { value: 'upper', labelUk: 'ВЕЛИКІ' },
    { value: 'lower', labelUk: 'малі' },
    { value: 'asTyped', labelUk: 'Як у словнику' },
  ];

  protected readonly enabledCards = computed(() => this.cards().filter((card) => card.enabled));
  protected readonly enabledCount = computed(() => this.enabledCards().length);
  protected readonly totalCount = computed(() => this.cards().length);

  protected readonly printPages = computed(() => paginateCards(this.enabledCards(), this.size()));
  protected readonly sheetCount = computed(() => this.printPages().length);
  protected readonly sizeSpec = computed(() => CARD_SIZE_SPECS[this.size()]);
  protected readonly fontStack = computed(() => resolveCardFontStack(this.font()));

  protected readonly summaryText = computed(() => {
    const enabled = this.enabledCount();
    const total = this.totalCount();
    const spec = this.sizeSpec();
    return `Обрано ${enabled} із ${total} (${formatSheetCountUk(this.sheetCount())}, ${spec.shortLabelUk})`;
  });

  private readonly sheets = viewChild(CardSetsPrintPages);
  /** Why the sheet would have empty places. Printing stays possible: the teacher decides. */
  protected readonly missingText = computed(() => {
    const failed = this.sheets()?.failed();
    const missing = this.enabledCards().filter(({ imageUrl }) => failed?.has(imageUrl)).length;
    return missing ? this.missingNote(missing) : '';
  });
  protected readonly missingAdvice = 'Щоб картки були з малюнками, відкрийте набір з інтернетом.';
  protected readonly missingRoom = computed(() => this.missingNote(this.totalCount()));

  constructor() {
    effect(() => {
      const currentPreset = this.preset();
      this.cards.set(currentPreset ? loadCardSet(currentPreset, this.storage) : []);
      this.replaced.set(null);
      this.statusMessage.set('');
      this.saveError.set('');
    });

    effect(() => {
      saveCardSetsPrintSettings(
        {
          size: this.size(),
          font: this.font(),
          letterCase: this.letterCase(),
          labelPosition: this.labelPosition(),
          coloredBorder: this.coloredBorder(),
          keyring: this.keyring(),
        },
        this.storage,
      );
    });
  }

  private missingNote(missing: number): string {
    return `Малюнки цього набору ще не завантажені: ${missing} із ${this.enabledCount()}.`;
  }

  private resolveStorage(): Storage | null {
    try {
      return this.document.defaultView?.localStorage ?? null;
    } catch {
      // Accessing localStorage can throw when site data is blocked.
      return null;
    }
  }

  private change(update: (cards: CardSetItem[]) => CardSetItem[]): void {
    const preset = this.preset();
    if (!preset) return;
    this.replaced.set(null);
    this.cards.update(update);
    this.saveError.set(saveCardSet(preset, this.cards(), this.storage));
  }

  /** One button does both, so a wrong tap on it is taken back in the same place. */
  protected resetOrRestore(): void {
    const preset = this.preset();
    if (!preset) return;
    const before = this.replaced();
    if (before) {
      this.change(() => before);
      this.statusMessage.set('Ваші зміни повернуто.');
    } else {
      const own = this.cards();
      this.change(() => resolvePresetCards(preset));
      this.replaced.set(own);
      this.statusMessage.set('Початковий набір повернуто.');
    }
    // The second click of a double click would undo the first.
    swallowClicksBriefly();
  }

  protected toggleCard(cardId: string): void {
    this.change((list) =>
      list.map((card) => (card.id === cardId ? { ...card, enabled: !card.enabled } : card)),
    );
  }

  protected setAllEnabled(enabled: boolean): void {
    this.change((list) => list.map((card) => ({ ...card, enabled })));
    this.statusMessage.set(
      enabled
        ? `Обрано всі картки (${formatCardCountUk(this.cards().length)}).`
        : 'Знято вибір з усіх карток.',
    );
  }

  protected removeCustomCard(cardId: string): void {
    const removed = this.cards().find((card) => card.id === cardId);
    this.change((list) => list.filter((card) => card.id !== cardId));
    if (removed) {
      this.statusMessage.set(`Картку «${removed.label}» прибрано з набору.`);
    }
  }

  protected addWord(entry: VocabularyEntry): void {
    const existing = this.cards().find((card) => card.word === entry.uk);
    if (existing) {
      if (!existing.enabled) {
        this.change((list) =>
          list.map((card) => (card.id === existing.id ? { ...card, enabled: true } : card)),
        );
        this.statusMessage.set(`Картку «${entry.uk}» знову увімкнено для друку.`);
      } else {
        this.statusMessage.set(`Картка «${entry.uk}» вже є в наборі.`);
      }
      return;
    }

    const item = createCardItemFromEntry(entry, true);
    if (!item) {
      return;
    }
    this.change((list) => [...list, item]);
    this.statusMessage.set(`Додано картку «${entry.uk}».`);
  }

  protected setSize(size: CardSize): void {
    this.size.set(size);
  }

  protected setLabelPosition(position: LabelPosition): void {
    this.labelPosition.set(position);
  }

  protected setLetterCase(letterCase: LetterCase): void {
    this.letterCase.set(letterCase);
  }

  protected setFont(font: CardFont): void {
    this.font.set(font);
  }

  protected toggleColoredBorder(): void {
    this.coloredBorder.update((value) => !value);
  }

  protected toggleKeyring(): void {
    this.keyring.update((value) => !value);
  }

  protected triggerPrint(): void {
    if (this.enabledCount() === 0) {
      return;
    }
    this.document.defaultView?.print();
  }

  protected formatLabel(label: string): string {
    return formatCardLabel(label, this.letterCase());
  }

  protected borderColorFor(card: CardSetItem): string | null {
    return this.coloredBorder() ? getFitzgeraldSpecForGroup(card.fitzgeraldGroup).color : null;
  }

  protected fitzgeraldLabelFor(card: CardSetItem): string {
    return getFitzgeraldSpecForGroup(card.fitzgeraldGroup).labelUk;
  }

  protected cardAriaLabel(card: CardSetItem): string {
    const state = card.enabled ? 'увімкнено для друку' : 'вимкнено з друку';
    const action = card.enabled ? 'натисніть, щоб прибрати з друку' : 'натисніть, щоб додати до друку';
    return `${card.label}, ${state}, ${action}`;
  }
}
