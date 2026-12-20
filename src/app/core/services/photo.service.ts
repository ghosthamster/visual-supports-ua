import { inject, Injectable, InjectionToken } from '@angular/core';
import type { SymbolRecord } from '../models';
import { withStorageAdvice } from '../storage-errors';
import { APP_DB } from './app-db';
import { newId, requiredLabel } from './record-utils';

async function cropPhoto(file: File): Promise<Blob> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Не вдалося відкрити фото. Виберіть інше зображення.');
  }
  try {
    const side = Math.min(image.width, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 600;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Не вдалося обробити фото.');
    context.fillStyle = 'white';
    context.fillRect(0, 0, 600, 600);
    context.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      600,
      600,
    );
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Не вдалося зберегти фото.'))),
        'image/jpeg',
        0.9,
      );
    });
  } finally {
    image.close();
  }
}

export const PHOTO_CROP = new InjectionToken<typeof cropPhoto>('PHOTO_CROP', {
  factory: () => cropPhoto,
});

@Injectable({ providedIn: 'root' })
export class PhotoService {
  private readonly db = inject(APP_DB);
  private readonly crop = inject(PHOTO_CROP);

  async add(file: File, labelUk: string): Promise<SymbolRecord> {
    const label = requiredLabel(labelUk);
    const imageBlob = await this.crop(file);
    const photo: SymbolRecord = {
      id: 'photo:' + newId(),
      source: 'photo',
      sourceId: '',
      labelUk: label,
      keywords: [label],
      imageVersion: newId(),
      imageBlob,
      attribution: '',
      lastUsedAt: Date.now(),
    };
    await withStorageAdvice(() => this.db.symbols.add(photo));
    return photo;
  }
}
