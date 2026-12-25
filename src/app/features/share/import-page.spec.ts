import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Board } from '../../core/models';
import { BoardShareService } from '../../core/services/board-share.service';
import { setupTestDb } from '../../core/services/test-db';
import {
  buildSharePayload,
  buildStorySharePayload,
  buildWorksheetSharePayload,
  encodeLinkParam,
  type SharedSymbol,
} from '../../core/share/board-share';
import { JUST_SAVED } from '../../core/worksheet';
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
  const fragment = new BehaviorSubject<string | null>(null);
  let fixture: ComponentFixture<ImportPage>;
  let root: HTMLElement;
  let service: BoardShareService;
  let navigate: ReturnType<typeof vi.spyOn>;

  /** Opens the page with `b` in the fragment (new links) or, with `legacy`, in the query. */
  async function open(b?: string, legacy = false) {
    params.next(convertToParamMap(b === undefined || !legacy ? {} : { b }));
    fragment.next(b === undefined || legacy ? null : `b=${b}`);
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
        { provide: ActivatedRoute, useValue: { queryParamMap: params, fragment } },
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

  it('still opens older links that carry the board in the query', async () => {
    await open(await link(), true);
    expect(root.querySelector('#received-title')?.textContent).toBe('«Ранок у класі»');
  });

  it('previews a received story as pages and saves it to the stories', async () => {
    const { payload } = buildStorySharePayload(
      {
        id: 'x',
        title: 'Я мию руки',
        pages: [{ symbolIds: [wash.id], text: 'Я мию руки з милом.' }],
        style: { fontSize: 'L', letterCase: 'asTyped' },
        createdAt: 1,
        updatedAt: 1,
      },
      [wash],
      { includePhotos: false },
    );
    await open(await encodeLinkParam(payload));
    expect(root.querySelector('h1')?.textContent).toBe('Отримана історія');
    expect(root.querySelector('.story-page')?.textContent).toContain('Я мию руки з милом.');
    expect(root.querySelector('.story-page img')?.getAttribute('alt')).toBe('мити руки');
    root.querySelector<HTMLButtonElement>('button.primary')!.click();
    await vi.waitFor(() => expect(navigate).toHaveBeenCalled());
    const saved = await service['db'].stories.toArray();
    expect(saved).toHaveLength(1);
    expect(navigate).toHaveBeenCalledWith(['/stories', saved[0].id, 'edit']);
    expect(await service['db'].boards.count()).toBe(0);
  });

  it('previews a received worksheet as its sheets and opens the saved one', async () => {
    const payload = buildWorksheetSharePayload(
      {
        title: 'Пари: їжа',
        kind: 'pairs',
        pictures: ['word:яблуко', 'word:банан', wash.id],
        settings: { count: 3, labels: true, seed: 1, words: false },
      },
      [wash],
      { includePhotos: false },
    ).payload;
    await open(await encodeLinkParam(payload));
    expect(root.querySelector('h1')!.textContent).toBe('Отримане завдання');
    expect(root.textContent).toContain('Знайди пару');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelectorAll('.pair')).toHaveLength(3);
    });
    const save = vi.spyOn(service, 'importWorksheet');
    Array.from(root.querySelectorAll('button'))
      .find((button) => button.textContent.trim() === 'Зберегти собі')!
      .click();
    await vi.waitFor(() => expect(navigate).toHaveBeenCalled());
    const { id } = await save.mock.results[0].value;
    expect(navigate).toHaveBeenCalledWith(['/activities', id], { info: JUST_SAVED });
  });

  it('counts a word and the same picture of the library once, as the opened worksheet does', async () => {
    const apple: SharedSymbol = {
      ...wash,
      id: 'arasaac:2462',
      sourceId: '2462',
      labelUk: 'яблуко',
    };
    const payload = buildWorksheetSharePayload(
      {
        title: 'Пари',
        kind: 'pairs',
        pictures: ['word:яблуко', apple.id, 'word:банан', wash.id],
        settings: { count: 4, labels: true, seed: 1, words: false },
      },
      [apple, wash],
      { includePhotos: false },
    ).payload;
    await open(await encodeLinkParam(payload));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelectorAll('.pair')).toHaveLength(3);
    });
  });

  it('says so when this version cannot show the whole worksheet', async () => {
    const payload = buildWorksheetSharePayload(
      {
        title: 'Із новішої версії',
        kind: 'pairs',
        pictures: ['word:яблуко', 'word:банан', 'word:груша', 'word:немає такого слова'],
        settings: { count: 3, labels: true, seed: 1, words: false },
      },
      [],
      { includePhotos: false },
    ).payload;
    await open(await encodeLinkParam(payload));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('може відрізнятися від надісланого');
    });
  });

  it.each([
    ['word:перерва', false],
    ['word:немає такого слова', true],
  ])('previews «Моя робота» with «Потім» %s', async (then, incomplete) => {
    const payload = buildWorksheetSharePayload(
      {
        title: 'Моя робота',
        kind: 'work',
        pictures: ['word:коло', 'word:квадрат'],
        settings: { count: 2, labels: true, seed: 1, work: { then, direction: 'down' } },
      },
      [],
      { includePhotos: false },
    ).payload;
    await open(await encodeLinkParam(payload));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent!.includes('може відрізнятися від надісланого')).toBe(incomplete);
      expect(root.querySelectorAll('.work-card')).toHaveLength(incomplete ? 0 : 2);
      expect(root.textContent).toContain(incomplete ? 'Виберіть малюнок «Потім»' : 'перерва');
    });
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
    expect(root.querySelector('h2')?.textContent).toBe('Відкрити надісланий файл');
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

  it('reads a token board as a count and a reward, not as empty slots', async () => {
    const tokens: Board = {
      ...board,
      type: 'token',
      items: Array.from({ length: 5 }, () => ({ symbolId: null, done: false })),
      reward: { symbolId: wash.id, done: false },
      style: { ...board.style, tokenCount: 5 },
    };
    service.handOver(buildSharePayload(tokens, [wash], { includePhotos: false }).payload);
    await open();
    const text = root.querySelector('.sr-only')?.textContent ?? '';
    expect(text).toContain('жетонів: 5');
    expect(text).toContain('нагорода: мити руки');
    expect(text).not.toContain('порожня картка');

    const labelled: Board = { ...tokens, reward: { symbolId: null, done: false, label: 'м’яч' } };
    service.handOver(buildSharePayload(labelled, [], { includePhotos: false }).payload);
    fixture.destroy();
    await open();
    expect(root.querySelector('.sr-only')?.textContent).toContain('нагорода: м’яч');
  });

  it('clears the old preview and error when the link goes away', async () => {
    await open(await link());
    expect(root.querySelector('#received-title')).not.toBeNull();
    fragment.next(null);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('#received-title')).toBeNull();
    expect(root.querySelector('.pick')).not.toBeNull();

    fixture.destroy();
    await open('zне-посилання', true);
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
    params.next(convertToParamMap({}));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(root.querySelector('.pick')).not.toBeNull();
  });

  it('keeps the drop hint while the pointer crosses child elements', async () => {
    await open();
    const fire = (type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { files: [], types: ['Files'] } });
      document.dispatchEvent(event);
    };
    const hint = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
      return root.querySelector('.drop') !== null;
    };
    fire('dragenter');
    fire('dragover');
    expect(await hint()).toBe(true);
    // Into a child element: the browser fires enter (child) before leave (parent).
    fire('dragenter');
    fire('dragleave');
    fire('dragover');
    expect(await hint()).toBe(true);
    // Out of the page for good.
    fire('dragleave');
    expect(await hint()).toBe(false);
  });

  it('says the photo is damaged, not that the disk is full', async () => {
    const photo: SharedSymbol = {
      id: 'photo:p1',
      source: 'photo',
      sourceId: '',
      labelUk: 'Мама',
      keywords: [],
      imageBase64: 'data:image/jpeg;base64,A',
    };
    const payload = buildSharePayload(
      { ...board, items: [{ symbolId: photo.id, done: false }, board.items[1]] },
      [photo],
      { includePhotos: true },
    ).payload;
    service.handOver(payload);
    await open();
    root.querySelector<HTMLButtonElement>('button.primary')!.click();
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Одне з фото');
    });
    expect(root.textContent).not.toContain('місце в браузері');
    expect(navigate).not.toHaveBeenCalled();
  });
});
