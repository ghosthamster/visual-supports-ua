/** Largest photo the picker accepts. Phone cameras stay well below this. */
export const MAX_PHOTO_BYTES = 20 * 1024 * 1024;

export const NOT_AN_IMAGE = 'Виберіть файл із зображенням.';
export const PHOTO_TOO_BIG = 'Фото завелике (понад 20 МБ). Оберіть менше фото.';
export const PHOTO_UNSUPPORTED = 'Цей формат не підтримується. Оберіть фото JPEG або PNG.';
export const HEIC_HINT = 'Фото з iPhone (HEIC) — збережіть як JPEG.';

/**
 * Only used to confirm the file opens, so a small decode is enough. Asking for a smaller bitmap
 * keeps memory low for large photos; browsers that ignore the options simply decode in full.
 */
const CHECK_DECODE = {
  resizeWidth: 256,
  resizeQuality: 'high',
  imageOrientation: 'from-image',
} as const satisfies ImageBitmapOptions;

function isHeic(file: File): boolean {
  return /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

function decodeWithImageElement(file: File): Promise<boolean> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    const done = (ok: boolean) => {
      URL.revokeObjectURL(url);
      resolve(ok);
    };
    image.onload = () => done(true);
    image.onerror = () => done(false);
    image.src = url;
  });
}

async function canDecode(file: File): Promise<boolean> {
  if (typeof createImageBitmap !== 'function') return decodeWithImageElement(file);
  try {
    const bitmap = await createImageBitmap(file, CHECK_DECODE);
    bitmap.close?.();
    return true;
  } catch {
    return false;
  }
}

/** Returns a Ukrainian message when the file cannot be used as a symbol photo, else null. */
export async function checkPhoto(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/') && !isHeic(file)) return NOT_AN_IMAGE;
  if (file.size > MAX_PHOTO_BYTES) return PHOTO_TOO_BIG;
  if (await canDecode(file)) return null;
  return isHeic(file) ? `${PHOTO_UNSUPPORTED} ${HEIC_HINT}` : PHOTO_UNSUPPORTED;
}
