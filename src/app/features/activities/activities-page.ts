import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { onDataCleared } from '../../core/data-cleared';
import { liveQuerySignal } from '../../core/live-query-signal';
import { AppSettings, SymbolRecord } from '../../core/models';
import { swallowClicksBriefly } from '../../core/removal-focus';
import { swallowTapBurst } from '../../core/repeated-tap';
import { RevealAlert } from '../../core/reveal-alert';
import { SettingsService } from '../../core/services/settings.service';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { WorksheetRepository } from '../../core/services/worksheet-repository';
import { saveErrorMessage } from '../../core/storage-errors';
import { findCardSetPreset, resolvePresetCards, WORD_CARD_SETS } from '../card-sets/card-sets.data';
import { PrintHint } from '../boards/print-hint/print-hint';
import { SaveProblem } from '../saving/save-problem';
import { ShareDialog } from '../share/share-dialog';
import { SymbolImage } from '../symbols/symbol-image';
import { SymbolPicker } from '../symbols/symbol-picker';
import { GAME_TOPICS } from '../games/game-topics';
import {
  ActivityConfig,
  Category,
  ColouringConfig,
  COLOURING_LABELS,
  ConnectConfig,
  COLOURING_PER_PAGE,
  configOf,
  contentOf,
  JUST_SAVED,
  Kind,
  loadConfig,
  mergeConfig,
  Options,
  type PictureList,
  picturesOf,
  pictureSource,
  SEQUENCING_LABEL_MAX,
  SEQUENCING_MAX_STEPS,
  SEQUENCING_MIN_STEPS,
  SequencingConfig,
  SortingConfig,
  STARTER,
  STORAGE_KEY,
  TRACING_CASES,
  TRACING_STYLES,
  TRACING_TEXT_MAX,
  TracingConfig,
  TYPES,
  vocabularyPicture,
  WORK_SIGNS,
  type WorkConfig,
  withPictures,
} from './activity-config';
import { ActivitySheets } from './activity-sheets';
import { nextConnectSeed, nextSequenceSeed, nextShuffleSeed } from './generator';
import { SavedWorksheets } from './saved-worksheets';
import { BUILTIN_SEQUENCES, findBuiltinSequence, isRightOrder } from './sequences';
import { clampRows, MAX_WORD_LENGTH, MAX_WORDS, rowChoices } from './tracing';
import { WorksheetSession } from './worksheet-session';
import { minimum, usablePictures, WORK_NOTES, worksheets } from './worksheets';

/** How many missing pictures the message names; the rest are counted. */
const NAMED_PICTURES = 6;

/** One column, as in the styles: the row of actions would fill the first screen of a phone. */
const NARROW_SCREEN = '(max-width: 800px)';

@Component({
  selector: 'app-activities-page',
  imports: [
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    ActivitySheets,
    PrintHint,
    RevealAlert,
    SavedWorksheets,
    SaveProblem,
    ShareDialog,
    SymbolImage,
    SymbolPicker,
  ],
  templateUrl: './activities-page.html',
  styleUrl: './activities-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActivitiesPage {
  private readonly document = inject(DOCUMENT);
  private readonly library = inject(SymbolLibraryService);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  private readonly repo = inject(WorksheetRepository);
  /** An opened saved worksheet; without it the page works on the draft in the browser storage. */
  protected readonly session = inject(WorksheetSession, { optional: true });
  private readonly savedQuery = this.session ? undefined : liveQuerySignal(this.repo.worksheets);
  protected readonly savedSheets = computed(() => this.savedQuery?.value());
  protected readonly savedFailed = computed(() => !!this.savedQuery?.failed());
  /** The list stands above the rest, so the page waits for it: nothing may move under a finger. */
  protected readonly listReady = computed(
    () => !this.savedQuery || !!this.savedSheets() || this.savedFailed(),
  );
  /** «Завдання збережено»: read first after the page of the new worksheet has opened. */
  private readonly savedNote = viewChild<ElementRef<HTMLElement>>('savedNote');
  protected readonly justSaved = !!this.session?.justSaved;
  private readonly narrow = signal(false);
  /** On a narrow screen the choice of the worksheet comes before what can be done with it. */
  protected readonly kindsFirst = computed(() => this.narrow() && !this.session);
  private readonly actionRow = viewChild<ElementRef<HTMLElement>>('actionRow');
  protected readonly saving = signal(false);
  protected readonly saveError = signal('');
  private readonly sheets = viewChild(ActivitySheets);
  private readonly previewTitle = viewChild<ElementRef<HTMLElement>>('previewTitle');
  protected readonly printHint = computed(() =>
    this.config().kind === 'connect' && this.sheets()?.wordTooLong()
      ? 'Підпис не вміщується в рядку. Скоротіть його в бібліотеці або виберіть інший малюнок.'
      : '',
  );
  protected readonly loadingPictures = computed(() => this.sheets()?.loading() ?? false);
  protected readonly missing = computed(() => this.sheets()?.missing() ?? []);
  protected readonly canPrint = computed(
    () =>
      this.result().pages.length > 0 &&
      !this.printHint() &&
      !this.loadingPictures() &&
      !this.missing().length,
  );
  /** The words alone still make a worksheet, so the teacher may print without some pictures. */
  protected readonly worksWithoutPictures = computed(() => {
    const { kind } = this.config();
    if (kind !== 'trace' && !(this.wordsCanStandIn() && this.options().labels)) return false;
    return this.missing().every(({ labelUk }) => labelUk.trim());
  });
  private readonly wordsCanStandIn = computed(() =>
    ['sort', 'lotto', 'sequence', 'work'].includes(this.config().kind),
  );
  protected readonly missingText = computed(() => {
    const names = this.missing().map(({ labelUk }) => '«' + (labelUk || 'без підпису') + '»');
    const more = names.length - NAMED_PICTURES;
    const list = names.slice(0, NAMED_PICTURES).join(', ') + (more > 0 ? ' та ще ' + more : '');
    return (names.length === 1 ? 'Не завантажився малюнок ' : 'Не завантажилися малюнки: ') + list;
  });
  protected readonly missingAdvice = computed(() => {
    const { kind, sequencing } = this.config();
    const again = 'Перевірте інтернет і спробуйте ще раз';
    const swap =
      kind === 'sequence' && sequencing.source === 'preset'
        ? 'замініть малюнок: для цього натисніть «Редагувати як власну»'
        : 'виберіть інші малюнки';
    if (this.worksWithoutPictures()) {
      return `${again} або ${swap}. Можна й надрукувати без них: слова на аркуші залишаться.`;
    }
    const words =
      this.wordsCanStandIn() && !this.options().labels
        ? ' Якщо ввімкнути «Підписи під малюнками», завдання можна надрукувати зі словами.'
        : '';
    return `Без малюнків це завдання не виконати. ${again} або ${swap}.${words}`;
  });
  /** Topic pictures swapped out because they did not load. Forgotten when the page is left. */
  private readonly swapped = signal<ReadonlySet<string>>(new Set());
  private readonly swappedNext = computed(
    () => new Set([...this.swapped(), ...this.missing().map(({ id }) => id)]),
  );
  /** False when the topics have no other pictures left: the same ones would come back. */
  protected readonly canSwap = computed(() => {
    if (!this.sortsTopics() || !this.missing().length) return false;
    const next = this.swappedNext();
    const { pages } = worksheets(this.config(), this.symbols(), this.settings()?.letterCase, next);
    const shown = pages.flatMap((page) =>
      page.kind === 'sort' ? [...page.cards, ...page.categories.map(({ image }) => image)] : [],
    );
    return !shown.some((picture) => picture && next.has(picture.id));
  });
  private readonly picker = viewChild.required(SymbolPicker);
  /** The heading of the pictures or steps, and the button that brings them back. */
  private readonly listTitle = viewChild<ElementRef<HTMLElement>>('listTitle');
  private readonly restoreButton = viewChild<ElementRef<HTMLElement>>('restoreButton');
  private readonly storage = this.getStorage();
  private pickTarget: 'pictures' | 'sequence' | 'then' | number = 'pictures';

  protected readonly types = TYPES;
  protected readonly colouringPerPage = COLOURING_PER_PAGE;
  protected readonly colouringLabels = COLOURING_LABELS;
  protected readonly tracingCases = TRACING_CASES;
  protected readonly tracingStyles = TRACING_STYLES;
  protected readonly tracingTextMax = TRACING_TEXT_MAX;
  protected readonly maxWords = MAX_WORDS;
  protected readonly maxWordLength = MAX_WORD_LENGTH;
  protected readonly topics = GAME_TOPICS;
  protected readonly sequences = BUILTIN_SEQUENCES;
  protected readonly minSequenceSteps = SEQUENCING_MIN_STEPS;
  protected readonly maxSequenceSteps = SEQUENCING_MAX_STEPS;
  protected readonly sequenceLabelMax = SEQUENCING_LABEL_MAX;
  protected readonly presets = WORD_CARD_SETS;
  protected readonly workSigns = WORK_SIGNS;
  protected readonly workNotes = WORK_NOTES;
  protected readonly symbols = signal(new Map<string, SymbolRecord>());
  protected readonly config = signal(
    this.session ? configOf(this.session.loaded()!) : loadConfig(this.storage),
  );
  /** The settings as last loaded or stored: only what differs from them is this tab's change. */
  private saved = this.config();
  /** Pictures the library could not read now. They stay in the lists, but are not shown. */
  private unread: ReadonlySet<string> = new Set();
  protected readonly settings = signal<AppSettings | undefined>(undefined);
  protected readonly ready = signal(false);
  protected readonly notice = signal('');
  /**
   * Brings back what «Очистити», «Застосувати» or «Редагувати як власну» took away, until the list is
   * changed or left.
   */
  protected readonly undo = signal<(() => void) | null>(null);
  /** The lists of pictures that `undo` brings back. */
  private undoLists?: { undo: () => void; lists: PictureList[] };
  protected readonly pictures = computed(() =>
    picturesOf(this.config()).filter((key) => this.symbols().has(key)),
  );
  /** An empty list can take the pictures of this worksheet. */
  protected readonly source = computed(() => {
    if (this.session) return undefined;
    const kind = pictureSource(this.config());
    return picturesOf(this.config()).length ? undefined : TYPES.find(({ id }) => id === kind);
  });
  protected readonly type = computed(() => TYPES.find((t) => t.id === this.config().kind)!);
  protected readonly options = computed(() => this.config().options[this.config().kind]);
  /** How many of the chosen pictures this worksheet can use (photos have no line art). */
  protected readonly available = computed(() =>
    this.sortsTopics() ? this.type().max : usablePictures(this.config(), this.symbols()).length,
  );
  /** Sorting by ready topics brings its own columns and pictures. */
  protected readonly sortsTopics = computed(
    () => this.config().kind === 'sort' && this.config().sorting.source === 'topics',
  );
  protected readonly rowChoices = computed(() => rowChoices(this.config().tracing.size));
  protected readonly counts = computed(() => {
    const config = this.config();
    const min = config.kind === 'same' ? 1 : minimum(config);
    const max = Math.min(this.type().max, this.available());
    return Array.from({ length: Math.max(0, max - min + 1) }, (_, index) => min + index);
  });
  /** What the page shows, for «Поділитися». */
  protected readonly content = computed(() => contentOf(this.config()));
  protected readonly count = computed(() => Math.min(this.available(), this.options().count));
  protected readonly presetSteps = computed(() => {
    const preset = findBuiltinSequence(this.config().sequencing.presetId);
    if (!preset) return [];
    return preset.steps.flatMap((step) => {
      const symbol = vocabularyPicture('word:' + step.word);
      return symbol
        ? [{ key: 'word:' + step.word, symbol, label: step.label, group: step.group }]
        : [];
    });
  });
  protected readonly sequenceStepCount = computed(() => {
    const seq = this.config().sequencing;
    return seq.source === 'preset' ? this.presetSteps().length : seq.customSteps.length;
  });
  protected readonly result = computed(() =>
    worksheets(this.config(), this.symbols(), this.settings()?.letterCase, this.swapped()),
  );

  constructor() {
    const view = this.document.defaultView;
    const media = view?.matchMedia?.(NARROW_SCREEN);
    const paper = view?.matchMedia?.('print');
    if (media) {
      const resize = () => {
        // A sheet of paper is narrow too: «Друкувати» must stay where it is, and keep the focus.
        if (paper?.matches) return;
        // The row is drawn anew at its other place: a turned tablet must not lose the focus.
        const row = () => [...(this.actionRow()?.nativeElement.children ?? [])] as HTMLElement[];
        const focused = row().indexOf(this.document.activeElement as HTMLElement);
        this.narrow.set(media.matches);
        if (focused < 0) return;
        afterNextRender(() => row()[focused]?.focus({ preventScroll: true }), {
          injector: this.injector,
        });
      };
      resize();
      media.addEventListener('change', resize);
      // The device may have been turned while the print preview was open.
      paper?.addEventListener('change', resize);
      inject(DestroyRef).onDestroy(() => {
        media.removeEventListener('change', resize);
        paper?.removeEventListener('change', resize);
      });
    }
    inject(SettingsService)
      .load()
      .then((settings) => this.settings.set(settings))
      .catch(() => undefined);
    void this.restore();
    // Data erased in another tab must not come back from here.
    inject(DestroyRef).onDestroy(onDataCleared(() => this.undo.set(null)));
    effect(() => {
      if (!this.ready()) return;
      const config = this.config();
      if (this.session) {
        this.session.change(contentOf(config));
        return;
      }
      try {
        // Read again: another tab may have changed another worksheet.
        const merged = mergeConfig(loadConfig(this.storage), this.saved, config);
        this.storage?.setItem(STORAGE_KEY, JSON.stringify(merged));
        this.saved = config;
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
    const { pictures, lists, categories, sequencing, work } = this.config();
    const keys = new Set([
      ...pictures,
      ...picturesOf(this.config(), 'work'),
      ...lists.flatMap((list) => list.pictures),
      ...categories.map((c) => c.image).filter((key) => key !== null),
      ...sequencing.customSteps.map((step) => step.key),
      ...(work.then ? [work.then] : []),
    ]);
    const records = new Map<string, SymbolRecord>();
    const unread = new Set<string>();
    await Promise.all(
      [...keys].map(async (key) => {
        try {
          const record = vocabularyPicture(key) ?? (await this.library.get(key));
          if (record) records.set(key, record);
        } catch {
          unread.add(key);
        }
      }),
    );
    this.unread = unread;
    if (unread.size)
      this.notice.set(
        'Не вдалося прочитати деякі малюнки з бібліотеки. Вони залишилися в завданні: ' +
          'оновіть сторінку, щоб спробувати ще раз.',
      );
    else if (records.size < keys.size)
      this.notice.set('Деяких малюнків уже немає в бібліотеці. Перевірте завдання.');
    this.symbols.set(records);
    this.update({
      pictures: this.distinct(pictures),
      lists: lists.map((list) => ({ ...list, pictures: this.distinct(list.pictures) })),
      categories: categories.map((c) =>
        c.image && !this.isKept(c.image) ? { ...c, image: null } : c,
      ),
      sequencing: {
        ...sequencing,
        customSteps: sequencing.customSteps.filter((step) => this.isKept(step.key)),
      },
      work: work.then && !this.isKept(work.then) ? { ...work, then: null } : work,
    });
    this.ready.set(true);
    if (!this.session || !this.justSaved) return;
    this.session.justSaved = false;
    this.focusAfterRender(() => this.savedNote());
  }

  /** «Зберегти завдання»: the draft stays as it is, and the new worksheet opens. */
  protected async save(event: Event) {
    if (this.saving()) return;
    // On the page that opens, «Перемішати ще раз» may lie under the finger of a double tap.
    swallowTapBurst(this.document, event);
    this.saving.set(true);
    this.saveError.set('');
    try {
      const { id } = await this.repo.create(contentOf(this.config()));
      await this.router.navigate(['/activities', id], { info: JUST_SAVED });
    } catch (error) {
      this.saveError.set(saveErrorMessage(error, 'Не вдалося зберегти завдання.'));
    } finally {
      this.saving.set(false);
    }
  }

  /** The button beside a message that something is not saved. */
  protected async solve() {
    const { session } = this;
    if (session?.status() === 'failed') return session.flush();
    const id = await session?.saveAsNew();
    if (id) await this.router.navigate(['/activities', id], { replaceUrl: true });
  }

  /** False only for a picture that is certainly gone. */
  private isKept(key: string) {
    return this.symbols().has(key) || this.unread.has(key);
  }

  private distinct(keys: string[]) {
    const seen = new Set<string>();
    return keys.filter((key) => {
      const id = this.symbols().get(key)?.id ?? key;
      if (!this.isKept(key) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }

  protected update(changes: Partial<ActivityConfig>) {
    // A message about the pictures of one worksheet says nothing about another.
    if (changes.kind || changes.sorting) {
      this.notice.set('');
      this.undo.set(null);
    }
    this.config.update((config) => ({ ...config, ...changes }));
    const current = this.config();
    if (current.kind !== 'same' && this.options().count < minimum(current)) {
      this.configure({ count: minimum(current) });
    }
  }

  private setPictures(pictures: string[]) {
    this.undo.set(null);
    this.update({ lists: withPictures(this.config(), pictures) });
  }

  protected clearPictures() {
    const { lists } = this.config();
    this.setPictures([]);
    this.offerUndo('Малюнки прибрано.', this.undoPictures(lists));
  }

  private undoPictures(lists: PictureList[]) {
    const undo = () => {
      this.update({ lists });
      this.notice.set('Малюнки повернуто.');
    };
    this.undoLists = { undo, lists };
    return undo;
  }

  protected takePictures(source: { id: Kind; title: string }) {
    this.setPictures(picturesOf(this.config(), source.id));
    this.notice.set('Додано малюнки з «' + source.title + '».');
    this.focusList();
  }

  /** The pressed button goes away with what it was for, so the focus moves to the way back. */
  private offerUndo(text: string, undo: () => void) {
    this.notice.set(text);
    this.undo.set(undo);
    this.focusAfterRender(() => this.restoreButton());
  }

  protected takeBack() {
    this.undo()?.();
    this.undo.set(null);
    this.focusList();
  }

  /** The pressed button goes away: go on from the list. The fields above it may come back first. */
  private focusList() {
    this.focusAfterRender(() => this.listTitle());
  }

  private focusAfterRender(target: () => ElementRef<HTMLElement> | undefined) {
    // The next button may have moved under the finger of a double tap.
    swallowClicksBriefly();
    afterNextRender(() => target()?.nativeElement.focus(), { injector: this.injector });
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

  protected sorting(changes: Partial<SortingConfig>) {
    this.update({ sorting: { ...this.config().sorting, ...changes } });
  }

  protected chooseTopic(index: number, id: string) {
    const topics = [...this.config().sorting.topics];
    // The unused third topic may be the chosen one: it takes the old topic, so all stay different.
    const other = topics.indexOf(id);
    if (other >= 0) topics[other] = topics[index];
    topics[index] = id;
    this.sorting({ topics });
  }

  protected connect(changes: Partial<ConnectConfig>) {
    this.update({ connect: { ...this.config().connect, ...changes } });
  }

  protected work(changes: Partial<WorkConfig>) {
    this.update({ work: { ...this.config().work, ...changes } });
  }

  protected sequence(changes: Partial<SequencingConfig>) {
    if (changes.customSteps || changes.source) this.undo.set(null);
    const prev = this.config().sequencing;
    const next = { ...prev, ...changes };
    this.update({ sequencing: next });
    const title = this.config().options.sequence.title.trim();
    const isAutoTitle =
      !title || title === 'Послідовність' || BUILTIN_SEQUENCES.some((seq) => seq.title === title);
    if (isAutoTitle) {
      if (
        next.source === 'preset' &&
        (changes.presetId !== undefined || changes.source === 'preset')
      ) {
        const preset = findBuiltinSequence(next.presetId);
        if (preset) this.configure({ title: preset.title });
      } else if (changes.source === 'custom') {
        this.configure({ title: 'Послідовність' });
      }
    }
  }

  protected customizePreset() {
    const steps = this.presetSteps();
    const copy = steps.map(({ key, label }) => ({ key, label }));
    const own = this.config().sequencing.customSteps;
    const records = new Map(this.symbols());
    for (const step of steps) {
      records.set(step.key, step.symbol);
    }
    this.symbols.set(records);
    this.update({
      sequencing: {
        ...this.config().sequencing,
        source: 'custom',
        customSteps: copy,
      },
    });
    const copied = 'Кроки скопійовано у власну послідовність.';
    if (own.length && JSON.stringify(own) !== JSON.stringify(copy)) {
      this.offerUndo(copied + ' Ваші попередні кроки замінено.', () => {
        // As when the teacher chooses their own sequence, so the title fits the steps.
        this.sequence({ source: 'custom', customSteps: own });
        this.notice.set('Ваші попередні кроки повернуто.');
      });
      return;
    }
    this.notice.set(copied);
    this.focusList();
  }

  protected moveSequenceStep(index: number, delta: -1 | 1) {
    const steps = [...this.config().sequencing.customSteps];
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    [steps[index], steps[target]] = [steps[target], steps[index]];
    this.sequence({ customSteps: steps });
  }

  protected renameSequenceStep(index: number, label: string) {
    const steps = this.config().sequencing.customSteps.map((step, i) =>
      i === index ? { ...step, label } : step,
    );
    this.sequence({ customSteps: steps });
  }

  protected removeSequenceStep(index: number) {
    const steps = this.config().sequencing.customSteps;
    const removed = steps[index];
    this.sequence({ customSteps: steps.filter((_, i) => i !== index) });
    if (removed) {
      const label = removed.label || this.symbols().get(removed.key)?.labelUk || '';
      this.notice.set('Крок «' + label + '» вилучено з послідовності.');
      this.focusNext('.sequence-step-row .step-actions button:last-child', index);
    }
  }

  protected clearSequenceSteps() {
    const { customSteps } = this.config().sequencing;
    this.sequence({ customSteps: [] });
    this.offerUndo('Кроки прибрано.', () => {
      this.sequence({ customSteps });
      this.notice.set('Кроки повернуто.');
    });
  }

  protected stepCountUk(count: number) {
    if (count === 1) return '1 крок';
    if (count >= 2 && count <= 4) return count + ' кроки';
    return count + ' кроків';
  }

  protected changeCategory(index: number, changes: Partial<Category>) {
    this.update({
      categories: this.config().categories.map((c, i) => (i === index ? { ...c, ...changes } : c)),
    });
  }

  protected usePreset(id: string) {
    const signs = WORK_SIGNS.find((set) => set.id === id);
    const preset = findCardSetPreset(id);
    const keys =
      signs?.keys ??
      (preset ? resolvePresetCards(preset).map((item) => 'word:' + item.label) : STARTER);
    const records = new Map(this.symbols());
    for (const key of keys) {
      const record = vocabularyPicture(key);
      if (record) records.set(key, record);
    }
    this.symbols.set(records);
    // Trying one set after another, or after «Очистити», still leads back to the teacher's pictures.
    const lists =
      this.undoLists && this.undoLists.undo === this.undo()
        ? this.undoLists.lists
        : this.config().lists;
    const before = picturesOf({ ...this.config(), lists });
    const next = this.distinct(keys);
    this.setPictures(next);
    // The focus stays on «Застосувати»: the teacher may try another set.
    if (before.length && JSON.stringify(before) !== JSON.stringify(next))
      this.undo.set(this.undoPictures(lists));
    this.notice.set(
      'Малюнки замінено. Набір «' + (signs?.title ?? preset?.titleUk ?? 'Їжа та іграшки') + '».',
    );
  }

  protected pick(target: 'pictures' | 'sequence' | 'then' | number = 'pictures') {
    this.pickTarget = target;
    this.picker().open();
  }

  protected picked(record: SymbolRecord) {
    this.symbols.update((records) => new Map(records).set(record.id, record));
    if (typeof this.pickTarget === 'number') {
      this.changeCategory(this.pickTarget, { image: record.id });
      return;
    }
    if (this.pickTarget === 'then') {
      this.work({ then: record.id });
      return;
    }
    if (this.pickTarget === 'sequence') {
      const steps = this.config().sequencing.customSteps;
      if (steps.length >= SEQUENCING_MAX_STEPS) return;
      this.sequence({
        customSteps: [
          ...steps,
          { key: record.id, label: record.labelUk.slice(0, SEQUENCING_LABEL_MAX) },
        ],
      });
      this.notice.set('Додано крок «' + record.labelUk + '».');
      return;
    }
    this.setPictures(this.distinct([record.id, ...picturesOf(this.config())]));
    this.notice.set('«' + record.labelUk + '» на початку списку.');
  }

  protected remove(key: string) {
    const index = this.pictures().indexOf(key);
    this.setPictures(picturesOf(this.config()).filter((item) => item !== key));
    this.notice.set('Малюнок «' + this.symbols().get(key)?.labelUk + '» вилучено із завдання.');
    this.focusNext('.thumb', index);
  }

  /** A removed entry takes its button away: on to the next one, else the last, else the heading. */
  private focusNext(buttons: string, index: number) {
    afterNextRender(
      () => {
        const left = this.document.querySelectorAll<HTMLElement>('app-activities-page ' + buttons);
        (left[index] ?? left[left.length - 1] ?? this.listTitle()?.nativeElement)?.focus();
      },
      { injector: this.injector },
    );
  }

  protected shuffle() {
    const { kind } = this.config();
    const { seed, count } = this.options();
    if (kind === 'sequence') {
      const steps = this.config().sequencing.source === 'preset' ? this.presetSteps() : undefined;
      this.configure({
        seed: nextSequenceSeed(
          this.sequenceStepCount(),
          seed,
          steps && ((order) => isRightOrder(steps, order)),
        ),
      });
      return;
    }
    if (kind === 'connect') {
      // The same order of the same pictures would look like nothing happened.
      this.configure({ seed: nextConnectSeed(this.count(), seed) });
      return;
    }
    this.configure({
      seed:
        (kind === 'sort' && !this.sortsTopics()) || kind === 'pairs'
          ? nextShuffleSeed(this.pictures().slice(0, count), seed)
          : (seed + 1) >>> 0,
    });
  }

  protected print(withoutPictures = false) {
    const allowed = withoutPictures ? this.worksWithoutPictures() : this.canPrint();
    if (allowed) this.document.defaultView?.print();
  }

  protected retryPictures() {
    this.sheets()?.retry();
    this.focusPreview();
  }

  protected swapPictures() {
    this.swapped.set(this.swappedNext());
    this.focusPreview();
  }

  /** The button that was pressed goes away with its message. */
  private focusPreview() {
    this.previewTitle()?.nativeElement.focus();
  }
}
