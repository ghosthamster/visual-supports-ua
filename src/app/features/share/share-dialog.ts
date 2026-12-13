import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { Board } from '../../core/models';
import { BoardShareService, type ShareLink } from '../../core/services/board-share.service';
import { ShareError } from '../../core/share/board-share';

let nextId = 0;

/** «Поділитися»: a file and a link for one board. Open it with `open()`. */
@Component({
  selector: 'app-share-dialog',
  templateUrl: './share-dialog.html',
  styleUrls: ['../library/controls.scss', './share-dialog.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShareDialog {
  private readonly service = inject(BoardShareService);
  readonly board = input.required<Board>();

  protected readonly id = `share-${nextId++}`;
  protected readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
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
  protected readonly canShare = typeof navigator !== 'undefined' && !!navigator.share;
  protected readonly photos = computed(() => this.service.countPhotos(this.board()));

  open(): void {
    this.session++;
    this.busy.set(false);
    this.withPhotos.set(false);
    this.link.set(null);
    this.linkFailed.set(false);
    this.status.set('');
    this.error.set('');
    this.isOpen.set(true);
    this.dialog().nativeElement.showModal();
    void this.prepareLink(this.session);
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  private async prepareLink(session: number): Promise<void> {
    const board = this.board();
    try {
      const link = await this.service.buildLink(board);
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
      const file = await this.service.buildFile(this.board(), this.withPhotos());
      const url = URL.createObjectURL(file.blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = file.fileName;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      if (session !== this.session) return;
      this.status.set(
        `Файл «${file.fileName}» збережено. Надішліть його колезі: у «Мої дошки» його можна перетягнути на сторінку.`,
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
      if (session === this.session) this.status.set('Посилання скопійовано.');
    } catch {
      if (session !== this.session) return;
      // No clipboard access (an insecure page, or a denied permission): let them copy by hand.
      const field = this.linkField()?.nativeElement;
      field?.focus();
      field?.select();
      this.status.set('Не вдалося скопіювати автоматично. Посилання виділено: натисніть Ctrl+C.');
    }
  }

  protected async shareNatively(): Promise<void> {
    const session = this.session;
    const link = this.link();
    const board = this.board();
    this.error.set('');
    try {
      if (link && !link.tooLong) {
        await navigator.share({
          title: board.title,
          text: `Дошка «${board.title}»`,
          url: link.url,
        });
        return;
      }
      const file = await this.service.buildFile(board, this.withPhotos());
      if (session !== this.session) return;
      const shared = new File([file.blob], file.fileName, { type: 'application/json' });
      if (navigator.canShare?.({ files: [shared] })) {
        await navigator.share({ title: board.title, files: [shared] });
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
    // ShareError messages are written for the person receiving a board; the sender needs their own.
    if (error.code !== 'too-large') return fallback;
    return this.withPhotos() && this.photos() > 0
      ? 'Дошка з фото завелика для файлу. Спробуйте поділитися без фото: зніміть позначку «Додати мої фото».'
      : 'Дошка завелика для файлу. Приберіть частину карток і спробуйте ще раз.';
  }

  protected closed(): void {
    // `close` is a queued task: after a quick reopen it belongs to the previous session.
    if (this.dialog().nativeElement.open) return;
    this.session++;
    this.isOpen.set(false);
  }
}
