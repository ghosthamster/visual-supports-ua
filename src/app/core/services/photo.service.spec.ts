import { TestBed } from '@angular/core/testing';
import { setupTestDb } from './test-db';
import type { AppDb } from '../db';
import { PHOTO_CROP, PhotoService } from './photo.service';

describe('PhotoService', () => {
  let db: AppDb;
  beforeEach(() => {
    db = setupTestDb();
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await db.delete();
  });

  it('stores the processed photo locally without the original name or network traffic', async () => {
    const file = new File(['original'], 'private.jpg');
    const jpeg = await new Response('processed', {
      headers: { 'Content-Type': 'image/jpeg' },
    }).blob();
    const crop = vi.fn().mockResolvedValue(jpeg);
    TestBed.overrideProvider(PHOTO_CROP, { useValue: crop });
    const photo = await TestBed.inject(PhotoService).add(file, '  дім  ');
    expect(crop).toHaveBeenCalledWith(file);
    expect(photo.id).toMatch(/^photo:[0-9a-f-]{36}$/);
    const saved = await db.symbols.get(photo.id);
    expect(saved).toMatchObject({ source: 'photo', sourceId: '', labelUk: 'дім', attribution: '' });
    expect(await saved?.imageBlob?.text()).toBe('processed');
    expect(saved?.imageBlob?.type).toBe('image/jpeg');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects a blank label before processing the photo', async () => {
    const crop = vi.fn();
    TestBed.overrideProvider(PHOTO_CROP, { useValue: crop });
    await expect(TestBed.inject(PhotoService).add(new File([], 'a.jpg'), '  ')).rejects.toThrow(
      'Введіть підпис.',
    );
    expect(crop).not.toHaveBeenCalled();
  });

  it('reports unreadable photos without adding a record', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decode')));
    await expect(TestBed.inject(PhotoService).add(new File([], 'bad.jpg'), 'фото')).rejects.toThrow(
      'Не вдалося відкрити фото',
    );
    expect(await db.symbols.count()).toBe(0);
  });

  it.each([
    [1200, 800, 200, 0],
    [800, 1200, 0, 200],
  ])('centre crops %i × %i and closes the bitmap', async (width, height, x, y) => {
    const close = vi.fn();
    const bitmap = { width, height, close };
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: vi.fn(),
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    const jpeg = new Blob(['photo'], { type: 'image/jpeg' });
    const output = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((callback) => callback(jpeg));
    const file = new File([], 'test.jpg');
    const blob = await TestBed.inject(PHOTO_CROP)(file);
    expect(createImageBitmap).toHaveBeenCalledWith(file, { imageOrientation: 'from-image' });
    expect(blob).toBe(jpeg);
    expect(drawImage).toHaveBeenCalledWith(bitmap, x, y, 800, 800, 0, 0, 600, 600);
    expect(output).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.9);
    expect(close).toHaveBeenCalledOnce();
  });
});
