import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ARASAAC_ATTRIBUTION, type Board } from '../../core/models';
import { ArasaacClient, type ImageOptions } from '../../core/services/arasaac-client';
import { BoardShareService } from '../../core/services/board-share.service';
import {
  decodeLinkParam,
  parseArasaacId,
  shareErrorMessage,
  type SharePayload,
} from '../../core/share/board-share';
import { BoardView } from '../boards';
import { templates } from '../library/templates';

/** `/import`: shows a received board read-only and saves it as a new board on request. */
@Component({
  selector: 'app-import-page',
  imports: [BoardView, RouterLink],
  templateUrl: './import-page.html',
  styleUrls: ['../library/controls.scss', './import-page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:dragover)': 'onDragOver($event)',
    '(document:dragleave)': 'dragging.set(false)',
    '(document:drop)': 'onDrop($event)',
  },
})
export class ImportPage {
  private readonly service = inject(BoardShareService);
  private readonly client = inject(ArasaacClient);
  private readonly router = inject(Router);

  protected readonly attribution = ARASAAC_ATTRIBUTION;
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly dragging = signal(false);
  protected readonly error = signal('');
  protected readonly saveError = signal('');
  protected readonly payload = signal<SharePayload | null>(null);

  /** The received board as the board components expect it. It is never stored as is. */
  protected readonly preview = computed<Board | null>(() => {
    const payload = this.payload();
    if (!payload) return null;
    return { ...payload.board, id: 'import-preview', createdAt: 0, updatedAt: 0 };
  });
  protected readonly typeName = computed(
    () => templates.find((entry) => entry.type === this.payload()?.board.type)?.title ?? '',
  );
  protected readonly images = computed<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const symbol of this.payload()?.symbols ?? []) {
      if (symbol.source === 'photo') {
        if (symbol.imageBase64) out[symbol.id] = symbol.imageBase64;
        continue;
      }
      const parsed = parseArasaacId(symbol.id);
      if (!parsed) continue;
      const options: ImageOptions = {
        ...(parsed.skin ? { skin: parsed.skin as ImageOptions['skin'] } : {}),
        ...(parsed.hair ? { hair: parsed.hair as ImageOptions['hair'] } : {}),
      };
      out[symbol.id] = this.client.imageUrl(parsed.arasaacId, options);
    }
    return out;
  });
  protected readonly labels = computed<Record<string, string>>(() =>
    Object.fromEntries((this.payload()?.symbols ?? []).map((s) => [s.id, s.labelUk])),
  );
  protected readonly photoCount = computed(
    () => this.payload()?.symbols.filter((symbol) => symbol.source === 'photo').length ?? 0,
  );
  /** Text version of the preview, for people who cannot see the pictures. */
  protected readonly summary = computed(() => {
    const board = this.payload()?.board;
    if (!board) return '';
    const names = board.items.map(
      (item) =>
        item.label?.trim() ||
        (item.symbolId ? this.labels()[item.symbolId] : '') ||
        'порожня картка',
    );
    return names.join(', ');
  });

  constructor() {
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((params) => void this.loadFromLink(params.get('b')));
  }

  private async loadFromLink(param: string | null): Promise<void> {
    this.saveError.set('');
    const handed = this.service.takeHandedOver();
    if (handed) {
      this.show(handed);
      return;
    }
    if (param === null) return;
    this.loading.set(true);
    this.error.set('');
    try {
      this.show(await decodeLinkParam(param));
    } catch (error) {
      this.payload.set(null);
      this.error.set(shareErrorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  private show(payload: SharePayload): void {
    this.error.set('');
    this.payload.set(payload);
  }

  protected async openFile(file: File | undefined): Promise<void> {
    if (!file) return;
    this.loading.set(true);
    this.error.set('');
    this.saveError.set('');
    try {
      this.show(await this.service.readFile(file));
    } catch (error) {
      this.payload.set(null);
      this.error.set(shareErrorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  protected onDragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.dragging.set(true);
  }

  protected onDrop(event: DragEvent): void {
    this.dragging.set(false);
    if (!event.dataTransfer?.files.length) return;
    // A file dropped outside the page would make the browser open it and leave the app.
    event.preventDefault();
    void this.openFile(event.dataTransfer.files[0]);
  }

  protected async save(): Promise<void> {
    const payload = this.payload();
    if (!payload || this.saving()) return;
    this.saving.set(true);
    this.saveError.set('');
    try {
      const board = await this.service.importBoard(payload);
      await this.router.navigate(['/board', board.id, 'edit']);
    } catch {
      this.saveError.set(
        'Не вдалося зберегти дошку. Перевірте, чи є місце в браузері, і спробуйте ще раз.',
      );
    } finally {
      this.saving.set(false);
    }
  }
}
