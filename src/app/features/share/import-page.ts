import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { combineLatest, distinctUntilChanged, map } from 'rxjs';
import { ARASAAC_ATTRIBUTION, type Board, type SymbolRecord } from '../../core/models';
import { ArasaacClient, type ImageOptions } from '../../core/services/arasaac-client';
import { BoardShareService } from '../../core/services/board-share.service';
import {
  decodeLinkParam,
  isKeyringShare,
  isScaleShare,
  isStoryShare,
  isTalkShare,
  isWorksheetShare,
  linkParamOf,
  parseArasaacId,
  ShareError,
  shareErrorMessage,
  type ReceivedShare,
} from '../../core/share/board-share';
import { JUST_SAVED, kindTitle } from '../../core/worksheet';
import { DAY_NAMES, weekColumns } from '../../core/week';
import { BoardView } from '../boards';
import { WorksheetPreview } from '../activities/worksheet-preview';
import { templates } from '../library/templates';
import { saveErrorMessage } from '../../core/storage-errors';

/** `/import`: shows a received item read-only and saves it as a new one on request. */
@Component({
  selector: 'app-import-page',
  imports: [BoardView, NgTemplateOutlet, RouterLink, WorksheetPreview],
  templateUrl: './import-page.html',
  styleUrls: ['../library/controls.scss', './import-page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:dragenter)': 'onDragEnter($event)',
    '(document:dragover)': 'onDragOver($event)',
    '(document:dragleave)': 'onDragLeave()',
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
  protected readonly payload = signal<ReceivedShare | null>(null);
  private dragDepth = 0;
  /** Bumped on every navigation, so a slow link that was left does not show up afterwards. */
  private loadId = 0;

  /** The received board as the board components expect it. It is never stored as is. */
  protected readonly preview = computed<Board | null>(() => {
    const payload = this.payload();
    if (!payload || !('board' in payload)) return null;
    return { ...payload.board, id: 'import-preview', createdAt: 0, updatedAt: 0 };
  });
  protected readonly story = computed(() => {
    const payload = this.payload();
    return payload && isStoryShare(payload) ? payload.story : null;
  });
  protected readonly talkBoard = computed(() => {
    const payload = this.payload();
    return payload && isTalkShare(payload) ? payload.talkBoard : null;
  });
  protected readonly scale = computed(() => {
    const payload = this.payload();
    return payload && isScaleShare(payload) ? payload.scale : null;
  });
  protected readonly keyring = computed(() => {
    const payload = this.payload();
    return payload && isKeyringShare(payload) ? payload.keyring : null;
  });
  protected readonly worksheet = computed(() => {
    const payload = this.payload();
    return payload && isWorksheetShare(payload) ? payload.worksheet : null;
  });
  protected readonly kindTitle = kindTitle;
  /** The section the received item belongs to: where «Не зберігати» leads. */
  protected readonly section = computed(() => {
    if (this.story()) return '/stories';
    if (this.scale()) return '/scales';
    if (this.keyring()) return '/keyrings';
    if (this.worksheet()) return '/activities';
    return this.talkBoard() ? '/talk' : '/';
  });
  protected readonly heading = computed(() => {
    if (this.story()) return 'Отримана історія';
    if (this.scale()) return 'Отримана шкала';
    if (this.keyring()) return 'Отриманий набір карток';
    if (this.worksheet()) return 'Отримане завдання';
    return this.payload() ? 'Отримана дошка' : 'Відкрити надіслане';
  });
  protected readonly typeName = computed(
    () => templates.find((entry) => entry.type === this.preview()?.type)?.title ?? '',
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
  /** The received pictures as the worksheet expects them. They are never stored as is. */
  protected readonly records = computed(() =>
    (this.payload()?.symbols ?? []).map(({ id, source, sourceId, labelUk }): SymbolRecord => ({
      id,
      source,
      sourceId,
      labelUk,
      keywords: [],
      attribution: '',
      imageUrl: this.images()[id],
    })),
  );
  protected readonly photoCount = computed(
    () => this.payload()?.symbols.filter((symbol) => symbol.source === 'photo').length ?? 0,
  );
  /** Text version of the preview, for people who cannot see the pictures. */
  protected readonly summary = computed(() => {
    const board = this.preview();
    if (!board) return '';
    if (board.type === 'token') {
      const count = board.style.tokenCount ?? board.items.length;
      const reward = board.reward;
      const rewardName =
        reward?.label?.trim() || (reward?.symbolId ? this.labels()[reward.symbolId] : '') || '';
      return `жетонів: ${count}${rewardName ? `, нагорода: ${rewardName}` : ', без нагороди'}`;
    }
    const names = board.items.map(
      (item) =>
        item.label?.trim() ||
        (item.symbolId ? this.labels()[item.symbolId] : '') ||
        'порожня картка',
    );
    if (board.type === 'week') {
      return weekColumns(board)
        .map(({ index, note, items, start }) =>
          [DAY_NAMES[index], note, ...names.slice(start, start + items.length)]
            .filter(Boolean)
            .join(', '),
        )
        .join('. ');
    }
    return names.join(', ');
  });

  constructor() {
    const route = inject(ActivatedRoute);
    // Links carry the board in the query (?b=…) and, after a later release, in the fragment (#b=…).
    combineLatest([route.queryParamMap, route.fragment])
      .pipe(
        map(([params, fragment]) => linkParamOf(params.get('b'), fragment)),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((param) => void this.loadFromLink(param));
  }

  private async loadFromLink(param: string | null): Promise<void> {
    const id = ++this.loadId;
    this.saveError.set('');
    const handed = this.service.takeHandedOver();
    if (handed) {
      this.loading.set(false);
      this.show(handed);
      return;
    }
    if (param === null) {
      // Plain /import: forget what the previous link showed.
      this.loading.set(false);
      this.payload.set(null);
      this.error.set('');
      return;
    }
    this.loading.set(true);
    this.error.set('');
    this.payload.set(null);
    try {
      const decoded = await decodeLinkParam(param);
      if (id === this.loadId) this.show(decoded);
    } catch (error) {
      if (id !== this.loadId) return;
      this.payload.set(null);
      this.error.set(shareErrorMessage(error));
    } finally {
      if (id === this.loadId) this.loading.set(false);
    }
  }

  private show(payload: ReceivedShare): void {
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

  protected onDragEnter(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    this.dragDepth++;
    this.dragging.set(true);
  }

  protected onDragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this.dragging.set(true);
  }

  /** Moving over child elements fires leave/enter pairs: hide only when the last leave arrives. */
  protected onDragLeave(): void {
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (this.dragDepth === 0) this.dragging.set(false);
  }

  protected onDrop(event: DragEvent): void {
    this.dragDepth = 0;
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
      if (isStoryShare(payload)) {
        const story = await this.service.importStory(payload);
        await this.router.navigate(['/stories', story.id, 'edit']);
      } else if (isTalkShare(payload)) {
        const board = await this.service.importTalkBoard(payload);
        await this.router.navigate(['/talk', board.id]);
      } else if (isScaleShare(payload)) {
        const scale = await this.service.importScale(payload);
        await this.router.navigate(['/scales', scale.id]);
      } else if (isKeyringShare(payload)) {
        const set = await this.service.importKeyring(payload);
        await this.router.navigate(['/keyrings', set.id]);
      } else if (isWorksheetShare(payload)) {
        const sheet = await this.service.importWorksheet(payload);
        await this.router.navigate(['/activities', sheet.id], { info: JUST_SAVED });
      } else {
        const board = await this.service.importBoard(payload);
        await this.router.navigate(['/board', board.id, 'edit']);
      }
    } catch (error) {
      this.saveError.set(
        error instanceof ShareError
          ? error.message
          : saveErrorMessage(
              error,
              'Не вдалося зберегти. Перевірте, чи є місце в браузері, і спробуйте ще раз.',
            ),
      );
    } finally {
      this.saving.set(false);
    }
  }
}
