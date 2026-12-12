import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppSettings, SymbolRecord } from '../../core/models';
import { SettingsService } from '../../core/services/settings.service';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import {
  CARD_SETS_PRESETS,
  findCardSetPreset,
  resolvePresetCards,
} from '../card-sets/card-sets.data';
import { SymbolImage } from '../symbols/symbol-image';
import { SymbolPicker } from '../symbols/symbol-picker';
import {
  ActivityConfig,
  Category,
  ColouringConfig,
  COLOURING_LABELS,
  COLOURING_PER_PAGE,
  loadConfig,
  Options,
  STARTER,
  STORAGE_KEY,
  TRACING_CASES,
  TRACING_STYLES,
  TRACING_TEXT_MAX,
  TracingConfig,
  TYPES,
  vocabularyPicture,
} from './activity-config';
import { ActivitySheets } from './activity-sheets';
import { nextShuffleSeed } from './generator';
import { clampRows, MAX_WORD_LENGTH, MAX_WORDS, rowChoices } from './tracing';
import { minimum, usablePictures, worksheets } from './worksheets';

@Component({
  selector: 'app-activities-page',
  imports: [FormsModule, SymbolImage, SymbolPicker, ActivitySheets],
  templateUrl: './activities-page.html',
  styleUrl: './activities-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActivitiesPage {
  private readonly document = inject(DOCUMENT);
  private readonly library = inject(SymbolLibraryService);
  private readonly picker = viewChild.required(SymbolPicker);
  private readonly storage = this.getStorage();
  private pickingCategory?: number;

  protected readonly types = TYPES;
  protected readonly colouringPerPage = COLOURING_PER_PAGE;
  protected readonly colouringLabels = COLOURING_LABELS;
  protected readonly tracingCases = TRACING_CASES;
  protected readonly tracingStyles = TRACING_STYLES;
  protected readonly tracingTextMax = TRACING_TEXT_MAX;
  protected readonly maxWords = MAX_WORDS;
  protected readonly maxWordLength = MAX_WORD_LENGTH;
  protected readonly presets = CARD_SETS_PRESETS;
  protected readonly symbols = signal(new Map<string, SymbolRecord>());
  protected readonly config = signal(loadConfig(this.storage));
  protected readonly settings = signal<AppSettings | undefined>(undefined);
  protected readonly ready = signal(false);
  protected readonly notice = signal('');
  protected readonly type = computed(() => TYPES.find((t) => t.id === this.config().kind)!);
  protected readonly options = computed(() => this.config().options[this.config().kind]);
  /** How many of the chosen pictures this worksheet can use (photos have no line art). */
  protected readonly available = computed(
    () => usablePictures(this.config(), this.symbols()).length,
  );
  protected readonly rowChoices = computed(() => rowChoices(this.config().tracing.size));
  protected readonly counts = computed(() => {
    const config = this.config();
    const min = config.kind === 'same' ? 1 : minimum(config);
    const max = Math.min(this.type().max, this.available());
    return Array.from({ length: Math.max(0, max - min + 1) }, (_, index) => min + index);
  });
  protected readonly count = computed(() => Math.min(this.available(), this.options().count));
  protected readonly result = computed(() =>
    worksheets(this.config(), this.symbols(), this.settings()?.letterCase),
  );

  constructor() {
    inject(SettingsService)
      .load()
      .then((settings) => this.settings.set(settings))
      .catch(() => undefined);
    void this.restore();
    effect(() => {
      if (!this.ready()) return;
      try {
        this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.config()));
      } catch {
        this.notice.set('Не вдалося запам’ятати налаштування на цьому пристрої.');
      }
    });
  }

  private getStorage() {
    try {
      return this.document.defaultView?.localStorage ?? null;
    } catch {
      return null;
    }
  }

  private async restore() {
    const { pictures, categories } = this.config();
    const keys = new Set([
      ...pictures,
      ...categories.map((c) => c.image).filter((key) => key !== null),
    ]);
    const records = new Map<string, SymbolRecord>();
    await Promise.all(
      [...keys].map(async (key) => {
        const record =
          vocabularyPicture(key) ?? (await this.library.get(key).catch(() => undefined));
        if (record) records.set(key, record);
      }),
    );
    if (records.size < keys.size)
      this.notice.set('Деяких малюнків уже немає в бібліотеці. Перевірте завдання.');
    this.symbols.set(records);
    this.update({
      pictures: this.distinct(pictures),
      categories: categories.map((c) =>
        c.image && !records.has(c.image) ? { ...c, image: null } : c,
      ),
    });
    this.ready.set(true);
  }

  private distinct(keys: string[]) {
    const seen = new Set<string>();
    return keys.filter((key) => {
      const record = this.symbols().get(key);
      if (!record || seen.has(record.id)) return false;
      seen.add(record.id);
      return true;
    });
  }

  protected update(changes: Partial<ActivityConfig>) {
    this.config.update((config) => ({ ...config, ...changes }));
    const current = this.config();
    if (current.kind !== 'same' && this.options().count < minimum(current)) {
      this.configure({ count: minimum(current) });
    }
  }

  protected configure(changes: Partial<Options>) {
    this.config.update((config) => ({
      ...config,
      options: { ...config.options, [config.kind]: { ...config.options[config.kind], ...changes } },
    }));
  }

  protected colour(changes: Partial<ColouringConfig>) {
    this.update({ colouring: { ...this.config().colouring, ...changes } });
  }

  protected trace(changes: Partial<TracingConfig>) {
    const tracing = { ...this.config().tracing, ...changes };
    // Bigger letters leave room for fewer ruled lines.
    tracing.rows = clampRows(tracing.rows, tracing.size);
    this.update({ tracing });
  }

  protected changeCategory(index: number, changes: Partial<Category>) {
    this.update({
      categories: this.config().categories.map((c, i) => (i === index ? { ...c, ...changes } : c)),
    });
  }

  protected usePreset(id: string) {
    const preset = findCardSetPreset(id);
    const keys = preset ? resolvePresetCards(preset).map((item) => 'word:' + item.label) : STARTER;
    const records = new Map(this.symbols());
    for (const key of keys) {
      const record = vocabularyPicture(key);
      if (record) records.set(key, record);
    }
    this.symbols.set(records);
    this.update({ pictures: this.distinct(keys) });
    this.notice.set('Малюнки замінено. Набір «' + (preset?.titleUk ?? 'Їжа та іграшки') + '».');
  }

  protected pick(index?: number) {
    this.pickingCategory = index;
    this.picker().open();
  }

  protected picked(record: SymbolRecord) {
    this.symbols.update((records) => new Map(records).set(record.id, record));
    if (this.pickingCategory !== undefined) {
      this.changeCategory(this.pickingCategory, { image: record.id });
      return;
    }
    const pictures = this.distinct([record.id, ...this.config().pictures]);
    this.update({ pictures });
    this.notice.set('«' + record.labelUk + '» на початку списку.');
  }

  protected remove(key: string) {
    const old = this.config().pictures;
    this.update({ pictures: old.filter((item) => item !== key) });
    this.notice.set('Малюнок «' + this.symbols().get(key)?.labelUk + '» вилучено із завдання.');
  }

  protected shuffle() {
    const { kind, pictures } = this.config();
    const { seed, count } = this.options();
    this.configure({
      seed:
        kind === 'sort' || kind === 'pairs'
          ? nextShuffleSeed(pictures.slice(0, count), seed)
          : (seed + 1) >>> 0,
    });
  }

  protected print() {
    if (this.result().pages.length) this.document.defaultView?.print();
  }
}
