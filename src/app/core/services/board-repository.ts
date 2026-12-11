import { inject, Injectable } from '@angular/core';
import { liveQuery } from 'dexie';
import type { Board, BoardItem, BoardType } from '../models';
import { APP_DB } from './app-db';
import { newId } from './record-utils';
import { SettingsService } from './settings.service';

const titles: Record<BoardType, string> = {
  firstThen: 'Спочатку / Потім',
  schedule: 'Візуальний розклад',
  token: 'Дошка жетонів',
  choice: 'Дошка вибору',
};

function emptyItem(): BoardItem {
  return { symbolId: null, done: false };
}

export function resizeTokens(board: Board, count: 3 | 5 | 10): Board {
  return {
    ...board,
    style: { ...board.style, tokenCount: count },
    items: Array.from({ length: count }, (_, i) =>
      board.items[i] ? { ...board.items[i] } : emptyItem(),
    ),
  };
}

@Injectable({ providedIn: 'root' })
export class BoardRepository {
  private readonly db = inject(APP_DB);
  private readonly settings = inject(SettingsService);
  readonly boards = liveQuery(() => this.list());

  async create(type: BoardType): Promise<Board> {
    const { fontFamily, letterCase, labelPosition } = await this.settings.load();
    const now = Date.now();
    let board: Board = {
      id: newId(),
      type,
      title: titles[type],
      items: [],
      style: {
        fontFamily,
        letterCase,
        labelPosition,
        symbolSize: 'M',
        boardColor: '#ffffff',
        highContrast: false,
      },
      createdAt: now,
      updatedAt: now,
    };
    switch (type) {
      case 'firstThen':
        board.items = [
          { ...emptyItem(), heading: 'Спочатку', color: '#dc2626' },
          { ...emptyItem(), heading: 'Потім', color: '#16a34a' },
        ];
        break;
      case 'schedule':
        board.items = Array.from({ length: 5 }, emptyItem);
        board.style.orientation = 'vertical';
        board.style.showDoneColumn = true;
        break;
      case 'token':
        board = resizeTokens(board, 5);
        board.style.tokenShape = 'star';
        board.reward = emptyItem();
        break;
      case 'choice':
        board.items = Array.from({ length: 3 }, emptyItem);
        board.header = 'Я хочу...';
        break;
    }
    await this.db.boards.add(board);
    return board;
  }

  async get(id: string): Promise<Board | undefined> {
    return this.db.boards.get(id);
  }

  async list(): Promise<Board[]> {
    return this.db.boards.orderBy('updatedAt').reverse().toArray();
  }

  async save(board: Board): Promise<Board> {
    const title = board.title.trim();
    if (!title) throw new Error('Введіть назву дошки.');
    const saved = { ...board, title, updatedAt: Math.max(Date.now(), board.updatedAt + 1) };
    await this.db.boards.put(saved);
    return saved;
  }

  async duplicate(id: string): Promise<Board> {
    const board = await this.requireBoard(id);
    const now = Date.now();
    const copy = {
      ...board,
      id: newId(),
      title: board.title.trimEnd().replace(/(?:\s+\(копія\))+$/, '') + ' (копія)',
      createdAt: now,
      updatedAt: now,
    };
    await this.db.boards.add(copy);
    return copy;
  }

  async rename(id: string, title: string): Promise<Board> {
    return this.db.transaction('rw', this.db.boards, async () => {
      const board = await this.requireBoard(id);
      return this.save({ ...board, title });
    });
  }

  async delete(id: string): Promise<void> {
    await this.db.boards.delete(id);
  }

  private async requireBoard(id: string): Promise<Board> {
    const board = await this.get(id);
    if (!board) throw new Error('Дошку не знайдено.');
    return board;
  }
}
