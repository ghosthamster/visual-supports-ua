import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { liveQuerySignal } from '../../core/live-query-signal';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { grid, type TalkBoard } from '../../core/talk-board';
import { KidHomeStore } from '../kid-home/kid-home-store';
import { KidSession } from '../kid-home/kid-session';
import { TalkShow } from './talk-show';

const hasWords = (board: TalkBoard) => board.cells.slice(0, grid(board.size).count).some(Boolean);

/**
 * The show mode of a communication board, with the way to the teacher's other boards. It all happens
 * in this one view: no navigation, so one Back or exit leaves from any board, the sentence stays, and
 * nothing is stored.
 */
@Component({
  selector: 'app-talk-boards-show',
  imports: [TalkShow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-talk-show
      [board]="shown()"
      [images]="allImages()"
      [boards]="boards()"
      [openBoard]="openBoard"
      (soundChange)="changeSound($event)"
      (exit)="exit.emit()"
    />
  `,
})
export class TalkBoardsShow {
  /** The board the show was opened with. */
  readonly board = input.required<TalkBoard>();
  readonly images = input.required<Map<string, string>>();
  readonly exit = output<void>();
  /** For the board the show was opened with; on another one the choice lasts as long as the show. */
  readonly soundChange = output<boolean>();

  private readonly repo = inject(TalkBoardRepository);
  private readonly library = inject(SymbolLibraryService);
  private readonly kidSession = inject(KidSession);
  private readonly kidHome = inject(KidHomeStore);
  private readonly stored = liveQuerySignal(this.repo.boards).value;

  private readonly visited = signal<TalkBoard | undefined>(undefined);
  /** The pictures of all boards visited: words of the sentence keep theirs. */
  private readonly pictures = signal<ReadonlyMap<string, string>>(new Map());
  private readonly held: string[] = [];
  private destroyed = false;
  /** Sound switched off (or on) during the show counts for every board: it must not come back. */
  private readonly sound = signal<boolean | undefined>(undefined);

  protected readonly shown = computed(() => {
    const board = this.visited() ?? this.board();
    const sound = this.sound() ?? board.sound;
    return sound === board.sound ? board : { ...board, sound };
  });
  protected readonly allImages = computed(() => new Map([...this.pictures(), ...this.images()]));

  /**
   * In a child session only the boards on the child screen, in its order; else all, oldest first, so
   * that an edit moves none. The first board is always there: it is the way back.
   */
  protected readonly boards = computed(() => {
    const first = this.board();
    const stored = this.stored() ?? [];
    const allowed = this.kidSession.active()
      ? this.kidHome
          .tiles()
          .flatMap((tile) =>
            tile.kind === 'talk' ? stored.filter(({ id }) => id === tile.talkBoardId) : [],
          )
      : [...stored].sort((a, b) => a.createdAt - b.createdAt);
    const boards = allowed
      .map((board) => (board.id === first.id ? first : board))
      .filter((board) => board === first || hasWords(board));
    return boards.includes(first) ? boards : [first, ...boards];
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      for (const id of this.held) this.library.releaseObjectUrl(id);
    });
  }

  protected changeSound(sound: boolean): void {
    this.sound.set(sound);
    if (!this.visited()) this.soundChange.emit(sound);
  }

  /** False when the board could not be opened: the one on the screen stays. */
  protected readonly openBoard = async (id: string, signal: AbortSignal): Promise<boolean> => {
    if (id === this.board().id) {
      this.visited.set(undefined);
      return true;
    }
    const board = this.boards().find((candidate) => candidate.id === id);
    if (!board) return false;
    try {
      const records = await this.repo.pictures(board);
      if (this.destroyed || signal.aborted) return false;
      const pictures = new Map(this.pictures());
      for (const record of records.values()) {
        if (pictures.has(record.id)) continue;
        pictures.set(record.id, this.library.acquireObjectUrl(record));
        if (record.imageBlob) this.held.push(record.id);
      }
      this.pictures.set(pictures);
      this.visited.set(board);
      return true;
    } catch {
      return false;
    }
  };
}
