import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { Board, Story } from '../../core/models';
import { hasPlanChange } from '../../core/plan-change';
import { boardRecordingIds } from '../../core/recording';
import {
  BoardShareService,
  type Shareable,
  type ShareLink,
} from '../../core/services/board-share.service';
import type { KeyringSet } from '../../core/keyring';
import type { Scale } from '../../core/scale';
import type { TalkBoard } from '../../core/talk-board';
import type { WorksheetContent } from '../../core/worksheet';
import { ShareError } from '../../core/share/board-share';

let nextId = 0;

/** How long the copy button says that the link was copied. */
const COPIED_MS = 4000;

/** The words that differ between the kinds of things to share. */
const BOARD_WORDS = {
  title: 'Поділитися дошкою',
  name: 'Дошка',
  tooLarge: 'завелика',
  link: 'Посилання на дошку',
  whole: 'усю дошку',
  photos: 'Фото на дошці',
  file: 'Невеликий файл із дошкою.',
  noPhotosInFile: 'Фото в нього не потраплять: ці картки стануть порожніми, а підписи збережуться.',
  noPhotosInLink: (count: number) =>
    `Фото у посилання не додаються: картки з фото (${count}) стануть порожніми, а підписи збережуться.`,
  lostPhotos: (count: number) => `на їхніх місцях (${count}) будуть лише підписи.`,
  saved: 'у «Мої дошки» його можна перетягнути на сторінку.',
  open: 'Колега відкриє його на сторінці «Мої дошки».',
  shorten: 'Приберіть частину карток і спробуйте ще раз.',
};
const STORY_WORDS: typeof BOARD_WORDS = {
  title: 'Поділитися історією',
  name: 'Історія',
  tooLarge: 'завелика',
  link: 'Посилання на історію',
  whole: 'усю історію',
  photos: 'Фото в історії',
  file: 'Невеликий файл з історією.',
  noPhotosInFile: 'Фото в нього не потраплять: на цих сторінках залишиться текст.',
  noPhotosInLink: (count: number) =>
    `Фото у посилання не додаються (${count}): на цих сторінках залишиться текст.`,
  lostPhotos: BOARD_WORDS.lostPhotos,
  saved: 'на сторінці «Соціальні історії» є кнопка «Відкрити надіслану».',
  open: 'Колега відкриє його кнопкою «Відкрити надіслану» на сторінці «Соціальні історії».',
  shorten: 'Скоротіть текст або приберіть частину сторінок і спробуйте ще раз.',
};

const TALK_WORDS: typeof BOARD_WORDS = {
  ...BOARD_WORDS,
  noPhotosInFile: 'Фото в нього не потраплять: у цих клітинках залишаться слова.',
  noPhotosInLink: (count: number) =>
    `Фото у посилання не додаються (${count}): у цих клітинках залишаться слова.`,
  saved: 'на сторінці «Дошки спілкування» є кнопка «Відкрити надіслану».',
  open: 'Колега відкриє його кнопкою «Відкрити надіслану» на сторінці «Дошки спілкування».',
  shorten: 'Скоротіть підписи й спробуйте ще раз.',
};

const SCALE_WORDS: typeof BOARD_WORDS = {
  title: 'Поділитися шкалою',
  name: 'Шкала',
  tooLarge: 'завелика',
  link: 'Посилання на шкалу',
  whole: 'усю шкалу',
  photos: 'Фото на шкалі',
  file: 'Невеликий файл зі шкалою.',
  noPhotosInFile: 'Фото в нього не потраплять: на цих рівнях залишаться слова.',
  noPhotosInLink: (count: number) =>
    `Фото у посилання не додаються (${count}): на цих рівнях залишаться слова.`,
  lostPhotos: BOARD_WORDS.lostPhotos,
  saved: 'на сторінці «Шкали» є кнопка «Відкрити надіслану».',
  open: 'Колега відкриє його кнопкою «Відкрити надіслану» на сторінці «Шкали».',
  shorten: 'Скоротіть підписи й спробуйте ще раз.',
};

const KEYRING_WORDS: typeof BOARD_WORDS = {
  title: 'Поділитися картками',
  name: 'Набір карток',
  tooLarge: 'завеликий',
  link: 'Посилання на набір',
  whole: 'увесь набір',
  photos: 'Фото на картках',
  file: 'Невеликий файл із набором карток.',
  noPhotosInFile: 'Фото в нього не потраплять: на цих картках залишаться слова.',
  noPhotosInLink: (count: number) =>
    `Фото у посилання не додаються (${count}): на цих картках залишаться слова.`,
  lostPhotos: BOARD_WORDS.lostPhotos,
  saved: 'на сторінці «Картки на брелок» є кнопка «Відкрити надісланий».',
  open: 'Колега відкриє його кнопкою «Відкрити надісланий» на сторінці «Картки на брелок».',
  shorten: 'Приберіть частину карток і спробуйте ще раз.',
};

const WORKSHEET_WORDS: typeof BOARD_WORDS = {
  title: 'Поділитися завданням',
  name: 'Завдання',
  tooLarge: 'завелике',
  link: 'Посилання на завдання',
  whole: 'усе завдання',
  photos: 'Фото в завданні',
  file: 'Невеликий файл із завданням.',
  noPhotosInFile: 'Фото в нього не потраплять: цих малюнків і кроків із ними в завданні не буде.',
  noPhotosInLink: (count: number) =>
    `Фото у посилання не додаються (${count}): цих малюнків і кроків із ними в завданні не буде.`,
  lostPhotos: (count: number) => `цих малюнків (${count}) і кроків із ними в завданні не буде.`,
  saved: 'на сторінці «Завдання» є кнопка «Відкрити надіслане».',
  open: 'Колега відкриє його кнопкою «Відкрити надіслане» на сторінці «Завдання».',
  shorten: 'Приберіть частину малюнків і спробуйте ще раз.',
};

/** «Поділитися»: a file and a link for one item. Open it with `open()`. */
@Component({
  selector: 'app-share-dialog',
  templateUrl: './share-dialog.html',
  styleUrls: ['../library/controls.scss', './share-dialog.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShareDialog {
  private readonly service = inject(BoardShareService);
  private readonly injector = inject(Injector);
  /** Give one of the six. */
  readonly board = input<Board>();
  readonly story = input<Story>();
  readonly talkBoard = input<TalkBoard>();
  readonly scale = input<Scale>();
  readonly keyring = input<KeyringSet>();
  readonly worksheet = input<WorksheetContent>();
  private readonly item = computed<Shareable>(() => {
    const item =
      this.story() ??
      this.talkBoard() ??
      this.scale() ??
      this.keyring() ??
      this.worksheet() ??
      this.board();
    if (!item) throw new Error('ShareDialog needs something to share.');
    return item;
  });
  protected readonly planChanged = computed(() => hasPlanChange(this.board()?.items ?? []));
  /** Boards without recordings say nothing about them: most teachers never record any. */
  protected readonly boardVoices = computed(() => {
    const board = this.board();
    return !!board && boardRecordingIds(board).length > 0;
  });
  protected readonly title = computed(() => this.item().title);
  protected readonly words = computed(() => {
    if (this.story()) return STORY_WORDS;
    if (this.scale()) return SCALE_WORDS;
    if (this.keyring()) return KEYRING_WORDS;
    if (this.worksheet()) return WORKSHEET_WORDS;
    return this.talkBoard() ? TALK_WORDS : BOARD_WORDS;
  });

  protected readonly id = `share-${nextId++}`;
  protected readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly copyProblem = viewChild<ElementRef<HTMLElement>>('copyProblem');
  private readonly linkField = viewChild<ElementRef<HTMLInputElement>>('linkField');

  // Link building, downloads and clipboard writes can finish after another open.
  private session = 0;
  protected readonly isOpen = signal(false);
  protected readonly withPhotos = signal(false);
  protected readonly link = signal<ShareLink | null>(null);
  protected readonly linkFailed = signal(false);
  protected readonly status = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  /** The copy button itself says «Скопійовано»: on a phone the status line is below the fold. */
  protected readonly copied = signal(false);
  /** Said beside the button, for the same reason. */
  protected readonly copyFailed = signal(false);
  private copiedTimer?: ReturnType<typeof setTimeout>;
  protected readonly canShare = typeof navigator !== 'undefined' && !!navigator.share;
  protected readonly photos = signal(0);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.copiedTimer));
  }

  open(): void {
    this.session++;
    this.showCopied(false);
    this.busy.set(false);
    this.withPhotos.set(false);
    this.photos.set(0);
    this.link.set(null);
    this.linkFailed.set(false);
    this.status.set('');
    this.error.set('');
    this.isOpen.set(true);
    this.dialog().nativeElement.showModal();
    // The tap on «Поділитися» can also be what ends an edit in a text field: the changed item
    // arrives with the next render, and the link must carry it.
    const session = this.session;
    afterNextRender(
      () => {
        void this.lookForPhotos(session);
        void this.prepareLink(session);
      },
      { injector: this.injector },
    );
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  private async lookForPhotos(session: number): Promise<void> {
    try {
      const photos = await this.service.countPhotos(this.item());
      if (session === this.session) this.photos.set(photos);
    } catch {
      // The photos cannot be read now, so they cannot be offered either.
    }
  }

  private async prepareLink(session: number): Promise<void> {
    try {
      const link = await this.service.buildLink(this.item());
      if (session === this.session) this.link.set(link);
    } catch {
      if (session === this.session) this.linkFailed.set(true);
    }
  }

  protected async download(): Promise<void> {
    if (this.busy()) return;
    const session = this.session;
    this.busy.set(true);
    this.error.set('');
    this.status.set('');
    try {
      const file = await this.service.buildFile(this.item(), this.withPhotos());
      const url = URL.createObjectURL(file.blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = file.fileName;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      if (session !== this.session) return;
      this.status.set(
        `Файл «${file.fileName}» збережено. Надішліть його колезі: ${this.words().saved}` +
          // They were asked for, but the browser has lost or never had the picture itself.
          (this.withPhotos() && file.photoSlots
            ? ` Деякі фото не вдалося додати до файлу: ${this.words().lostPhotos(file.photoSlots)}`
            : ''),
      );
    } catch (error) {
      if (session !== this.session) return;
      this.error.set(this.failure(error, 'Не вдалося створити файл. Спробуйте ще раз.'));
    } finally {
      if (session === this.session) this.busy.set(false);
    }
  }

  protected async copy(): Promise<void> {
    const session = this.session;
    const link = this.link();
    if (!link || link.tooLong) return;
    this.error.set('');
    try {
      await navigator.clipboard.writeText(link.url);
      if (session !== this.session) return;
      this.showCopied(true);
      this.status.set('Посилання скопійовано.');
    } catch {
      if (session !== this.session) return;
      this.showCopied(false);
      // No clipboard access (an insecure page, or a denied permission): let them copy by hand.
      const field = this.linkField()?.nativeElement;
      field?.focus();
      field?.select();
      this.status.set('');
      this.copyFailed.set(true);
      afterNextRender(
        () => this.copyProblem()?.nativeElement.scrollIntoView?.({ block: 'nearest' }),
        { injector: this.injector },
      );
    }
  }

  private showCopied(copied: boolean): void {
    clearTimeout(this.copiedTimer);
    this.copied.set(copied);
    this.copyFailed.set(false);
    if (copied) this.copiedTimer = setTimeout(() => this.copied.set(false), COPIED_MS);
  }

  protected async shareNatively(): Promise<void> {
    const session = this.session;
    const link = this.link();
    const item = this.item();
    this.error.set('');
    try {
      if (link && !link.tooLong) {
        await navigator.share({
          title: item.title,
          text: `${this.words().name} «${item.title}»`,
          url: link.url,
        });
        return;
      }
      const file = await this.service.buildFile(item, this.withPhotos());
      if (session !== this.session) return;
      const shared = new File([file.blob], file.fileName, { type: 'application/json' });
      if (navigator.canShare?.({ files: [shared] })) {
        await navigator.share({ title: item.title, files: [shared] });
      } else {
        this.error.set(
          'На цьому пристрої надіслати файл не вдалося. Завантажте файл і надішліть його.',
        );
      }
    } catch (error) {
      if (session !== this.session) return;
      // Closing the system share sheet is not an error.
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        this.error.set(
          this.failure(
            error,
            'Не вдалося поділитися. Спробуйте скопіювати посилання або завантажити файл.',
          ),
        );
      }
    }
  }

  /** A ShareError says what is wrong; a photo-heavy file that is too large also gets a way out. */
  private failure(error: unknown, fallback: string): string {
    if (!(error instanceof ShareError)) return fallback;
    if (error.code === 'text-too-long') return error.message;
    // ShareError messages are written for the person receiving a board; the sender needs their own.
    if (error.code !== 'too-large') return fallback;
    const { name, tooLarge, shorten } = this.words();
    return this.withPhotos() && this.photos() > 0
      ? `${name} з фото ${tooLarge} для файлу. Спробуйте поділитися без фото: зніміть позначку «Додати мої фото».`
      : `${name} ${tooLarge} для файлу. ${shorten}`;
  }

  protected closed(): void {
    // `close` is a queued task: after a quick reopen it belongs to the previous session.
    if (this.dialog().nativeElement.open) return;
    this.session++;
    this.isOpen.set(false);
  }
}
