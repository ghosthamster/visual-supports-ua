import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import type { SymbolRecord } from '../../core/models';
import { swallowClicksBriefly } from '../../core/removal-focus';
import { RemovalStatus } from '../../core/services/removal-status';
import { forEachOwner, type SymbolUsage } from '../../core/services/symbol-owners';
import {
  type PictureReplacement,
  SymbolInUseError,
  SymbolLibraryService,
} from '../../core/services/symbol-library.service';
import { saveErrorMessage } from '../../core/storage-errors';
import { SymbolImage } from './symbol-image';
import { usageLines, usageText } from './symbol-usage-text';

interface Request {
  readonly from: SymbolRecord;
  /** Without one there is nothing to replace: the dialog only says so. */
  readonly to?: SymbolRecord;
  /** The teacher picked the picture that is to be replaced. */
  readonly same?: boolean;
}

const NO_USAGE: SymbolUsage = forEachOwner(() => []);

/** What the offer says after it was taken, when not every item has the old picture again. */
function undoText({
  restored,
  skipped,
  gone,
}: Awaited<ReturnType<PictureReplacement['undo']>>): true | string {
  if (gone) return 'Стару картинку вже видалено, тому повернути її не можна.';
  if (!skipped) return true;
  return restored
    ? `Картинку повернуто, крім матеріалів, які ви потім змінили або видалили: ${skipped}.`
    : 'Картинку не повернуто: ці матеріали вже змінено або видалено.';
}

/**
 * «Замінити скрізь»: shows where a picture is used, asks once, replaces it in every item and offers
 * the way back through {@link RemovalStatus}. The page picks the new picture between {@link start}
 * and {@link confirm}.
 */
@Component({
  selector: 'app-replace-picture',
  imports: [SymbolImage],
  templateUrl: './replace-picture.html',
  styleUrl: './replace-picture.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReplacePicture {
  private readonly library = inject(SymbolLibraryService);
  private readonly removalStatus = inject(RemovalStatus);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly request = signal<Request | null>(null);
  private readonly usage = signal<SymbolUsage>(NO_USAGE);
  private readonly titles = signal<Record<keyof SymbolUsage, string[]>>(forEachOwner(() => []));
  protected readonly lines = computed(() => usageLines(this.titles()));
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  /** The uses changed while the dialog was open. */
  protected readonly changed = signal(false);
  /** The new picture has only its web address so far. */
  protected readonly notStored = signal(false);
  /** The pictures of the replacement on offer to undo. */
  private offered: readonly string[] = [];

  /** False when the picture is used nowhere; the dialog then says so. */
  async start(from: SymbolRecord): Promise<boolean> {
    await this.readUsage(from.id);
    if (this.lines().length) return true;
    this.show({ from });
    return false;
  }

  async confirm(from: SymbolRecord, to: SymbolRecord): Promise<void> {
    if (from.id === to.id) {
      this.show({ from, same: true });
      return;
    }
    await this.readUsage(from.id);
    const request: Request = this.lines().length ? { from, to } : { from };
    this.show(request);
    if (to.imageBlob || !to.imageUrl) return;
    const stored = await this.library.ensureImage(to.id);
    if (this.request() === request) this.notStored.set(!stored);
  }

  /** A deleted picture ends the offer that needs it. */
  forget(id: string): void {
    if (!this.offered.includes(id)) return;
    this.offered = [];
    this.removalStatus.clear();
  }

  private async readUsage(id: string): Promise<void> {
    const { usage, titles } = await this.library.describeUsage(id);
    this.usage.set(usage);
    this.titles.set(titles);
  }

  private show(request: Request): void {
    this.error.set('');
    this.changed.set(false);
    this.notStored.set(false);
    this.request.set(request);
    // Open only once the content exists: the browser then focuses what has `autofocus`.
    afterNextRender(
      () => {
        // A double tap on «Замінити скрізь» can ask twice; older browsers throw for an open dialog.
        const dialog = this.dialog().nativeElement;
        if (!dialog.open) dialog.showModal();
        // «Далі» in the picker was here a moment ago: its double tap must not confirm this.
        swallowClicksBriefly();
      },
      { injector: this.injector },
    );
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected onClosed(): void {
    if (!this.dialog().nativeElement.open) this.request.set(null);
  }

  protected async replace(): Promise<void> {
    const { from, to } = this.request() ?? {};
    if (!from || !to || this.busy()) return;
    const owner = this.removalStatus.owner();
    this.busy.set(true);
    this.error.set('');
    this.changed.set(false);
    try {
      const usage = this.usage();
      const { undo } = await this.library.replaceEverywhere(from.id, to.id, usage);
      this.close();
      swallowClicksBriefly();
      this.offered = [from.id, to.id];
      this.removalStatus.announce(
        `Картинку «${from.labelUk}» замінено ${usageText(usage)?.places}.`,
        owner,
        async () => undoText(await undo()),
      );
    } catch (error) {
      if (error instanceof SymbolInUseError) await this.refresh(from.id);
      else {
        this.error.set(saveErrorMessage(error, 'Не вдалося замінити картинку. Нічого не змінено.'));
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** Another tab changed the uses: show them as they are now and ask again. */
  private async refresh(id: string): Promise<void> {
    try {
      await this.readUsage(id);
      if (this.lines().length) this.changed.set(true);
      else this.request.update((request) => request && { from: request.from });
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося замінити картинку. Нічого не змінено.'));
    }
  }
}
