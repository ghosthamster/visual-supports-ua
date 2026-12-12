import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Board } from '../../core/models';
import { BoardShareService } from '../../core/services/board-share.service';
import { setupTestDb } from '../../core/services/test-db';
import {
  buildSharePayload,
  encodeLinkParam,
  type SharedSymbol,
} from '../../core/share/board-share';
import { ImportPage } from './import-page';

const wash: SharedSymbol = {
  id: 'arasaac:2248',
  source: 'arasaac',
  sourceId: '2248',
  labelUk: 'мити руки',
  keywords: [],
};

const board: Board = {
  id: 'x',
  type: 'firstThen',
  title: 'Ранок у класі',
  items: [
    { symbolId: wash.id, done: false, heading: 'Спочатку' },
    { symbolId: null, done: false, heading: 'Потім', label: 'гра' },
  ],
  style: {
    symbolSize: 'M',
    labelPosition: 'below',
    letterCase: 'upper',
    fontFamily: 'Nunito',
    boardColor: '#ffffff',
    highContrast: false,
  },
  createdAt: 1,
  updatedAt: 1,
};

describe('ImportPage', () => {
  const params = new BehaviorSubject(convertToParamMap({}));
  let fixture: ComponentFixture<ImportPage>;
  let root: HTMLElement;
  let service: BoardShareService;
  let navigate: ReturnType<typeof vi.spyOn>;

  async function open(b?: string) {
    params.next(convertToParamMap(b === undefined ? {} : { b }));
    fixture = TestBed.createComponent(ImportPage);
    root = fixture.nativeElement;
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('#received-title, [role="alert"], .pick')).not.toBeNull();
    });
  }

  beforeEach(() => {
    const db = setupTestDb();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: params } },
      ],
    });
    service = TestBed.inject(BoardShareService);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    return () => void db.delete();
  });
  afterEach(() => vi.restoreAllMocks());

  const link = async () =>
    encodeLinkParam(buildSharePayload(board, [wash], { includePhotos: false }).payload);

  it('previews a received board read-only and offers to save it', async () => {
    await open(await link());
    expect(root.querySelector('h1')?.textContent).toBe('Отримана дошка');
    expect(root.querySelector('#received-title')?.textContent).toBe('«Ранок у класі»');
    const preview = root.querySelector('.preview')!;
    // Not reachable by keyboard, mouse or screen reader: the real picture is a text summary.
    expect(preview.hasAttribute('inert')).toBe(true);
    expect(root.querySelector('.sr-only')?.textContent).toContain('мити руки, гра');
    const img = preview.querySelector('img')!;
    expect(img.getAttribute('crossorigin')).toBe('anonymous');
    expect(img.getAttribute('src')).toContain('static.arasaac.org/pictograms/2248/');
    expect(root.textContent).toContain('ARASAAC');
    expect(root.textContent).toContain('Зберегти собі');
    expect(await service['db'].boards.count()).toBe(0);
  });

  it('saves a copy and opens the editor', async () => {
    await open(await link());
    root.querySelector<HTMLButtonElement>('button.primary')!.click();
    await fixture.whenStable();
    await vi.waitFor(() => expect(navigate).toHaveBeenCalled());
    const saved = await service['db'].boards.toArray();
    expect(saved).toHaveLength(1);
    expect(saved[0].id).not.toBe('x');
    expect(navigate).toHaveBeenCalledWith(['/board', saved[0].id, 'edit']);
  });

  it('shows a friendly error for an unreadable link and offers nothing to save', async () => {
    await open('zне-посилання');
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Не вдалося відкрити');
    expect(root.querySelector('button.primary')?.textContent).toContain('Вибрати файл');
    expect(root.textContent).not.toContain('Зберегти собі');
  });

  it('shows a board that the library handed over', async () => {
    service.handOver(buildSharePayload(board, [wash], { includePhotos: false }).payload);
    await open();
    expect(root.querySelector('#received-title')?.textContent).toBe('«Ранок у класі»');
  });

  it('offers a file picker when opened without a link', async () => {
    await open();
    expect(root.querySelector('h2')?.textContent).toBe('Відкрити файл із дошкою');
    const input = root.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.accept).toContain('.json');
  });

  it('reads a chosen file, and rejects one that is not a board', async () => {
    await open();
    const input = root.querySelector<HTMLInputElement>('input[type="file"]')!;
    const choose = async (file: File) => {
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change'));
      await fixture.whenStable();
    };
    await choose(new File(['nope'], 'x.json'));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Це не файл');
    });

    const file = await service.buildFile(board, false);
    // jsdom's File does not take the test environment's Blob as a part.
    await choose(new File([await file.blob.text()], file.fileName));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('#received-title')?.textContent).toBe('«Ранок у класі»');
    });
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows how many photos came with the file', async () => {
    const photo: SharedSymbol = {
      id: 'photo:p1',
      source: 'photo',
      sourceId: '',
      labelUk: 'Мама',
      keywords: [],
      imageBase64: 'data:image/jpeg;base64,/9j/4AAQ',
    };
    const withPhoto: Board = {
      ...board,
      items: [{ symbolId: photo.id, done: false }, board.items[1]],
    };
    service.handOver(buildSharePayload(withPhoto, [photo], { includePhotos: true }).payload);
    await open();
    expect(root.textContent).toContain('є фото (1)');
    expect(root.querySelector('.preview img')?.getAttribute('src')).toBe(photo.imageBase64);
  });
});
