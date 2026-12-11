import { DOCUMENT } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ARASAAC_ATTRIBUTION, Board, BoardType } from '../../../core/models';
import { BoardPrintPages } from '../board-print-pages/board-print-pages';
import { BoardStyleControls } from '../board-style-controls/board-style-controls';
import { BoardMode } from '../board-ui.types';
import { BoardView } from '../board-view/board-view';
import { ShowBoard } from '../show-board/show-board';
import {
  createDemoBoards,
  DEMO_SYMBOL_IMAGES,
  DEMO_SYMBOL_LABELS,
  DEMO_SYMBOLS,
  DEMO_TOKEN_SYMBOL_OPTIONS,
} from './demo-data';

type DemoTab = BoardType | 'all';

interface PickerTarget {
  boardId: string;
  itemIndex: number | 'reward';
}

@Component({
  selector: 'app-boards-demo',
  imports: [BoardView, BoardStyleControls, BoardPrintPages, ShowBoard],
  templateUrl: './boards-demo.html',
  styleUrl: './boards-demo.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BoardsDemo implements AfterViewInit {
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pickerDialogRef = viewChild<ElementRef<HTMLDialogElement>>('pickerDialog');
  private readonly pickerCloseBtnRef = viewChild<ElementRef<HTMLButtonElement>>('pickerCloseBtn');
  private pickerOpener: HTMLElement | null = null;

  ngAfterViewInit(): void {
    const dialog = this.pickerDialogRef()?.nativeElement;
    if (!dialog) {
      return;
    }
    const handleBackdropClick = (event: MouseEvent): void => {
      if (event.target === dialog) {
        this.closePicker();
      }
    };
    dialog.addEventListener('click', handleBackdropClick);
    this.destroyRef.onDestroy(() => dialog.removeEventListener('click', handleBackdropClick));
  }

  protected readonly symbolImages = DEMO_SYMBOL_IMAGES;
  protected readonly symbolLabels = DEMO_SYMBOL_LABELS;
  protected readonly demoSymbols = DEMO_SYMBOLS;
  protected readonly tokenSymbolOptions = DEMO_TOKEN_SYMBOL_OPTIONS;
  protected readonly attribution = ARASAAC_ATTRIBUTION;

  protected readonly tabs: readonly { id: DemoTab; labelUk: string }[] = [
    { id: 'firstThen', labelUk: 'Спочатку → Потім' },
    { id: 'schedule', labelUk: 'Розклад' },
    { id: 'token', labelUk: 'Жетонна дошка' },
    { id: 'choice', labelUk: 'Дошка вибору' },
    { id: 'all', labelUk: 'Усі 4 дошки' },
  ];

  protected readonly modes: readonly { id: BoardMode; labelUk: string }[] = [
    { id: 'edit', labelUk: 'Редагування' },
    { id: 'show', labelUk: 'Показ' },
    { id: 'print', labelUk: 'Друк (A4)' },
  ];

  protected readonly boards = signal<Board[]>(createDemoBoards());
  protected readonly activeTab = signal<DemoTab>('firstThen');
  protected readonly mode = signal<BoardMode>('edit');
  protected readonly pickerTarget = signal<PickerTarget | null>(null);

  protected readonly activeBoard = computed<Board>(() => {
    const tab = this.activeTab();
    const list = this.boards();
    if (tab === 'all') {
      return list[0];
    }
    return list.find((b) => b.type === tab) ?? list[0];
  });

  protected readonly activeBoardHasDone = computed(() =>
    this.activeBoard().items.some((item) => item.done),
  );

  protected readonly printableBoards = computed<readonly Board[]>(() =>
    this.activeTab() === 'all' ? this.boards() : [this.activeBoard()],
  );

  protected selectTab(tab: DemoTab): void {
    this.activeTab.set(tab);
    if (tab === 'all' && this.mode() === 'show') {
      this.mode.set('edit');
    }
  }

  protected selectMode(nextMode: BoardMode): void {
    if (nextMode === 'show' && this.activeTab() === 'all') {
      this.activeTab.set('firstThen');
    }
    this.mode.set(nextMode);
  }

  protected onBoardChange(updated: Board): void {
    this.boards.update((list) => list.map((b) => (b.id === updated.id ? updated : b)));
  }

  protected onToggleDone(boardId: string, index: number): void {
    this.boards.update((list) =>
      list.map((board) => {
        if (board.id !== boardId) {
          return board;
        }
        const items = board.items.map((item, i) => {
          if (i !== index) {
            return item;
          }
          // Empty slots on non-token boards cannot be marked done.
          if (board.type !== 'token' && !item.symbolId) {
            return item;
          }
          return { ...item, done: !item.done };
        });
        return { ...board, items, updatedAt: Date.now() };
      }),
    );
  }

  protected onResetDone(boardId: string): void {
    this.boards.update((list) =>
      list.map((board) =>
        board.id === boardId
          ? {
              ...board,
              items: board.items.map((item) => ({ ...item, done: false })),
              updatedAt: Date.now(),
            }
          : board,
      ),
    );
  }

  protected onSelectChoice(boardId: string, index: number | null): void {
    this.boards.update((list) =>
      list.map((board) =>
        board.id === boardId
          ? {
              ...board,
              items: board.items.map((item, i) => ({
                ...item,
                done: index !== null && i === index && Boolean(item.symbolId),
              })),
              updatedAt: Date.now(),
            }
          : board,
      ),
    );
  }

  protected openPicker(boardId: string, itemIndex: number | 'reward'): void {
    const active = this.document.activeElement;
    this.pickerOpener = active instanceof HTMLElement ? active : null;
    this.pickerTarget.set({ boardId, itemIndex });

    const dialog = this.pickerDialogRef()?.nativeElement;
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }
    this.pickerCloseBtnRef()?.nativeElement.focus();
  }

  protected closePicker(): void {
    this.pickerTarget.set(null);
    const dialog = this.pickerDialogRef()?.nativeElement;
    if (dialog) {
      if (dialog.open && typeof dialog.close === 'function') {
        dialog.close();
      } else if (dialog.hasAttribute('open')) {
        dialog.removeAttribute('open');
      }
    }
    const opener = this.pickerOpener;
    this.pickerOpener = null;
    if (opener?.isConnected) {
      opener.focus();
    }
  }

  protected onPickerCancel(event: Event): void {
    event.preventDefault();
    this.closePicker();
  }

  protected assignSymbol(symbolId: string | null): void {
    const target = this.pickerTarget();
    if (!target) {
      return;
    }
    this.boards.update((list) =>
      list.map((board) => {
        if (board.id !== target.boardId) {
          return board;
        }
        if (target.itemIndex === 'reward') {
          return {
            ...board,
            reward: {
              ...(board.reward ?? { done: false }),
              symbolId,
              done: false,
            },
            updatedAt: Date.now(),
          };
        }
        const items = board.items.map((item, i) =>
          i === target.itemIndex ? { ...item, symbolId, done: false } : item,
        );
        return { ...board, items, updatedAt: Date.now() };
      }),
    );
    this.closePicker();
  }

  protected triggerPrint(): void {
    window.print();
  }

  protected exitShowMode(): void {
    this.mode.set('edit');
  }
}
